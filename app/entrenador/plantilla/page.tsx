"use client";

import { Crest } from "@/components/crest";
import { useCallback, useEffect, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { DrillEditor } from "@/components/drill-editor";
import { fitSheet, PlanSheet, PositionBoard, baixes, shortName, SQUAD_BG, SQUAD_FG, type Roster } from "@/components/plan-sheet";
import { CoachShell, Footer, OwnerOnly } from "@/components/ui";
import { escapulada } from "@/lib/fonts";
import {
  CONTENTS, fetchPlans, newTask, PLAN_COLS, uid, POSITION_NAMES, POSITIONS, TASK_TYPES,
  type Guest, type Plan, type PlayerStatus, type Squad, type Team, SQUAD_NAMES, type Position, type Task,
} from "@/lib/plan";
import { ABSENCE_REASONS, type AbsenceReason } from "@/lib/attendance";
import { deliverPdf, planPdf } from "@/lib/plan-pdf";
import { buildSnapshot } from "@/lib/published-training";
import { safeName } from "@/lib/share-file";
import { activeOn, fetchInjuries } from "@/lib/rehab";
import { fetchAll, supabase } from "@/lib/supabase";
import { fmtDate, todayMadrid, type Profile } from "@/lib/wellness";
import { fmtShort, startOfWeek } from "@/lib/dates";
import { Loading } from "@/components/loading";
import { LibraryPicker, SaveToLibrary } from "@/components/task-library";
import { taskMinutes } from "@/lib/task-library";
import { Ticked } from "@/components/feel";
import { deleteWithUndo } from "@/lib/undo";

export default function PlansPage() {
  return (
    <>
      <CoachShell>{() => <OwnerOnly><Plans /></OwnerOnly>}</CoachShell>
      <Footer />
    </>
  );
}

function useQueryId(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setId(new URLSearchParams(window.location.search).get("id"));
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const go = (next: string | null) => {
    window.history.pushState(null, "", next ? `?id=${next}` : window.location.pathname);
    setId(next);
    window.scrollTo({ top: 0 });
  };
  return [id, go];
}

function Plans() {
  const [id, go] = useQueryId();
  return id ? <PlanEditor key={id} id={id} onBack={() => go(null)} onOpen={go} /> : <PlanList onOpen={go} />;
}

// ---------------------------------------------------------------------------
// Llista i creació
// ---------------------------------------------------------------------------

async function fetchRoster(): Promise<Roster> {
  const sb = supabase();
  const [players, pos, nicks] = await Promise.all([
    fetchAll<Profile>((f, t) => sb.from("profiles").select("id, role, display_name").eq("role", "player").order("display_name").order("id").range(f, t)),
    fetchAll<{ profile_id: string; position: Position }>((f, t) => sb.from("player_positions").select("profile_id, position").order("profile_id").range(f, t)),
    fetchAll<{ profile_id: string; nickname: string }>((f, t) => sb.from("player_nicknames").select("profile_id, nickname").order("profile_id").range(f, t)),
  ]);
  return { players, positions: new Map(pos.map((p) => [p.profile_id, p.position])), nicks: new Map(nicks.map((n) => [n.profile_id, n.nickname])) };
}

/** Disponibles automàticament: totes menys les lesionades aquell dia. */
async function autoStatuses(date: string, players: Profile[]): Promise<Record<string, PlayerStatus>> {
  const injuries = await fetchInjuries();
  return Object.fromEntries(players.map((p) => [p.id, injuries.some((i) => i.player_id === p.id && activeOn(i, date)) ? "les" : "disp"]));
}

function shortTeam(name: string) {
  return name.replace(/,?\s+(C\.E\.|U\.E\.|C\.F\.|A\.D\.|C\.D\.|U\.D\.|F\.C\.)\s*/g, " ").replace(/\s+[A-Z]$/, "").replace(/\s+/g, " ").trim();
}

/** Omple sola la capçalera: sessió del calendari, proper partit (rival, jornada, MD-n) i número de sessió. */
async function prefill(date: string): Promise<Partial<Plan>> {
  const sb = supabase();
  const [ses, next, count] = await Promise.all([
    sb.from("sessions").select("id, start_time, duration_min").eq("session_date", date).eq("kind", "Entrenament").eq("cancelled", false).order("start_time").order("id").range(0, 0),
    sb.from("fcf_matches").select("jornada, kickoff, home, away, is_home").eq("closed", false).gte("kickoff", `${date}T00:00:00`).order("kickoff").order("acta_id").range(0, 0),
    sb.from("sessions").select("id", { count: "exact", head: true }).eq("kind", "Entrenament").eq("cancelled", false).lte("session_date", date),
  ]);
  const s = (ses.data ?? [])[0] as { id: string; start_time: string | null; duration_min: number | null } | undefined;
  const m = (next.data ?? [])[0] as { jornada: number; kickoff: string; home: string; away: string; is_home: boolean } | undefined;
  const md = m?.kickoff ? Math.round((Date.parse(`${m.kickoff.slice(0, 10)}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 864e5) : null;
  return {
    session_id: s?.id ?? null,
    start_time: s?.start_time ?? null,
    duration_min: s?.duration_min ?? 90,
    rival: m ? shortTeam(m.is_home ? m.away : m.home) : null,
    jornada: m ? `J${m.jornada}` : null,
    microcycle: md != null && md >= 0 && md <= 7 ? `MD-${md}` : null,
    session_no: count.count ? String(count.count) : null,
  };
}

function PlanList({ onOpen }: { onOpen: (id: string) => void }) {
  const [plans, setPlans] = useState<Awaited<ReturnType<typeof fetchPlans>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(todayMadrid());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchPlans().then(setPlans, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const [pre, roster] = await Promise.all([prefill(date), fetchRoster()]);
      const players = await autoStatuses(date, roster.players);
      const { data, error: e } = await supabase()
        .from("training_plans")
        .insert({ plan_date: date, ...pre, players, tasks: [newTask(), newTask(), newTask(), newTask()] })
        .select("id")
        .maybeSingle();
      if (e || !data) throw new Error(e?.message ?? "No s’ha pogut crear.");
      onOpen(data.id as string);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row between">
        <h1 style={{ margin: 0 }}>Plantilles</h1>
        <span className="chip">Només tu</span>
      </div>
      <p className="muted" style={{ marginTop: 4 }}>Les teves sessions d’entrenament. Ningú més les veu (ni la resta del staff).</p>
      <section className="card">
        <h2>Nova sessió</h2>
        <div className="row" style={{ flexWrap: "nowrap", gap: 8, alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}>
            <label className="field" htmlFor="pdate">Dia</label>
            <input id="pdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <button className="btn" disabled={busy || !date} onClick={create}>{busy ? "Creant…" : "Crear"}</button>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          S’omple sol: hora i durada del calendari, rival i jornada del proper partit, i les jugadores disponibles (les lesionades surten marcades).
        </p>
      </section>
      {error && <p className="msg error">{error}</p>}
      {!plans && !error && <Loading />}
      {plans && plans.length > 0 && <Microcycles plans={plans} onOpen={onOpen} />}
    </>
  );
}

type PlanRow = Awaited<ReturnType<typeof fetchPlans>>[number];

/** Les sessions agrupades per microcicle: totes les que preparen el mateix partit (jornada i rival).
 *  Si una sessió no té partit (pretemporada, aturada…), s'agrupa per setmana. El més recent, a dalt i obert. */
function Microcycles({ plans, onOpen }: { plans: PlanRow[]; onOpen: (id: string) => void }) {
  const groups: { key: string; jornada: string | null; rival: string | null; week: string | null; items: PlanRow[] }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const p of plans) {
    const week = startOfWeek(p.plan_date);
    const key = p.jornada || p.rival ? `m:${p.jornada ?? ""}|${p.rival ?? ""}` : `w:${week}`;
    let g = byKey.get(key);
    if (!g) { g = { key, jornada: p.jornada, rival: p.rival, week: p.jornada || p.rival ? null : week, items: [] }; byKey.set(key, g); groups.push(g); }
    g.items.push(p);
  }
  return (
    <section className="card">
      <h2>Les meves plantilles</h2>
      <div className="mc-list">
        {groups.map((g, gi) => {
          const items = [...g.items].sort((a, b) => a.plan_date.localeCompare(b.plan_date) || (a.start_time ?? "").localeCompare(b.start_time ?? ""));
          const first = items[0].plan_date, last = items[items.length - 1].plan_date;
          return (
            <details key={g.key} className="mc" open={gi === 0}>
              <summary>
                <span className="mc-title">
                  {g.week ? <b>Setmana del {fmtShort(g.week)}</b> : (
                    <b>
                      Microcicle{g.jornada ? ` ${g.jornada}` : ""}
                      {g.rival && <span className="team-inline">&nbsp;· vs <Crest name={g.rival} size={16} />{g.rival}</span>}
                    </b>
                  )}
                  <small className="muted">{first === last ? fmtShort(first) : `${fmtShort(first)} – ${fmtShort(last)}`} · {items.length} {items.length === 1 ? "sessió" : "sessions"}</small>
                </span>
              </summary>
              <ul className="list">
                {items.map((p) => (
                  <li key={p.id} className="row between">
                    <span>
                      {p.microcycle && <span className="mc-day">{p.microcycle}</span>}
                      <b>{fmtDate(p.plan_date)}</b>
                      <span className="muted small">{p.session_no ? ` · Sessió ${p.session_no}` : ""}</span>
                    </span>
                    <button className="btn small" onClick={() => onOpen(p.id)}>Obrir</button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

function PlanEditor({ id, onBack, onOpen }: { id: string; onBack: () => void; onOpen: (id: string) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [editPos, setEditPos] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const ios = useIsIOS();
  const [published, setPublished] = useState(false); // penjat a l'app de les jugadores
  const [pubBusy, setPubBusy] = useState(false);
  useEffect(() => {
    supabase().from("published_trainings").select("plan_id").eq("plan_id", id).maybeSingle().then(({ data }) => setPublished(!!data));
  }, [id]);
  const [pdf, setPdf] = useState<File | null>(null);
  const [libOpen, setLibOpen] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase().from("training_plans").select(PLAN_COLS).eq("id", id).maybeSingle(),
      fetchRoster(),
    ]).then(
      async ([p, r]) => {
        if (p.error) return setError(p.error.message);
        if (!p.data) return setError("No s’ha trobat la plantilla (o no és teva).");
        const loaded: Plan = { ...(p.data as Plan), guests: (p.data as Plan).guests ?? [], reasons: (p.data as Plan).reasons ?? {} };
        // Les lesions es miren al moment: qui ha rebut l'alta queda disponible i qui s'ha lesionat surt com a lesionada.
        const auto = await autoStatuses(loaded.plan_date, r.players);
        const players = { ...loaded.players };
        const freed: string[] = [];
        for (const [pid, st] of Object.entries(auto)) {
          if (st === "les") players[pid] = "les";
          else if (players[pid] === "les") {
            players[pid] = "disp";
            freed.push(pid);
          }
        }
        const changed = Object.keys(players).some((k) => players[k] !== loaded.players[k]);
        setPlan({ ...loaded, players });
        setRoster(r);
        if (changed) {
          setDirty(true);
          const names = freed.map((pid) => r.players.find((x) => x.id === pid)).filter((x) => !!x).map((x) => shortName(r, x));
          setStatus({ ok: true, text: `${names.length ? `${names.join(", ")} ja ${names.length > 1 ? "tenen" : "té"} l’alta i ${names.length > 1 ? "són" : "és"} disponible${names.length > 1 ? "s" : ""}. ` : "Lesionades actualitzades. "}Recorda desar.` });
        }
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [id]);

  // Avisa si es tanca la pàgina amb canvis sense desar.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const upd = useCallback((patch: Partial<Plan>) => {
    setPlan((p) => p && { ...p, ...patch });
    setDirty(true);
    setStatus(null);
  }, []);
  const updTask = (i: number, patch: Partial<Task>) => plan && upd({ tasks: plan.tasks.map((t, j) => (j === i ? { ...t, ...patch } : t)) });

  /** Desa; només diu "Desat" quan el servidor ho confirma. */
  async function save(): Promise<boolean> {
    if (!plan) return false;
    setSaving(true);
    setStatus(null);
    const { id: _id, updated_at: _u, ...row } = plan;
    void _id; void _u;
    const { data, error: e } = await supabase().from("training_plans").update(row).eq("id", plan.id).select("updated_at").maybeSingle();
    setSaving(false);
    if (e || !data) {
      setStatus({ ok: false, text: `No s’ha pogut desar: ${e?.message ?? "torna-ho a provar"}` });
      return false;
    }
    setDirty(false);
    setStatus({ ok: true, text: published ? "Desat ✓ (a l’app encara surt la versió penjada: toca «Actualitzar a l’app»)" : "Desat ✓" });
    return true;
  }

  /** Penja (o actualitza) el full a l'app de les jugadores, sense lesions, baixes ni motius. */
  async function publish() {
    if (!plan || !roster) return;
    if (dirty && !(await save())) return;
    setPubBusy(true);
    const snap = buildSnapshot(plan, roster, shortName);
    const { data, error: e } = await supabase()
      .from("published_trainings")
      .upsert({ plan_id: plan.id, plan_date: plan.plan_date, data: snap, updated_at: new Date().toISOString(), ...(published ? {} : { published_at: new Date().toISOString() }) })
      .select("published_at")
      .maybeSingle();
    setPubBusy(false);
    if (e || !data) return setStatus({ ok: false, text: `No s’ha pogut penjar: ${e?.message ?? "torna-ho a provar"}` });
    const wasPublished = published;
    setPublished(true);
    setStatus({ ok: true, text: "Penjat a l’app ✓ Les jugadores ja el poden veure (sense lesionades, baixes ni motius)." });
    // Avís al mòbil de les jugadores (i de la resta del staff)
    try {
      const { data: s } = await supabase().auth.getSession();
      const res = await fetch("/api/push/training", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}` },
        body: JSON.stringify({ plan_id: plan.id, changed: wasPublished }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Error ${res.status}`);
      setStatus({ ok: true, text: `Penjat a l’app ✓ Avís enviat a ${j.sent} ${j.sent === 1 ? "mòbil" : "mòbils"} de jugadores${j.staff ? ` i a ${j.staff} de l’staff` : ""}. (Sense lesionades, baixes ni motius.)` });
    } catch (err) {
      setStatus({ ok: true, text: `Penjat a l’app ✓ Però l’avís al mòbil no s’ha pogut enviar: ${err instanceof Error ? err.message : err}` });
    }
  }
  async function unpublish() {
    if (!plan || !window.confirm("Treure l’entreno de l’app? Les jugadores ja no el veuran.")) return;
    setPubBusy(true);
    const { error: e } = await supabase().from("published_trainings").delete().eq("plan_id", plan.id);
    setPubBusy(false);
    if (e) return setStatus({ ok: false, text: `No s’ha pogut treure: ${e.message}` });
    setPublished(false);
    setStatus({ ok: true, text: "Tret de l’app." });
  }

  /** PDF d'una sola pàgina fet al dispositiu (no depèn del navegador). */
  async function makePdf() {
    const el = document.querySelector<HTMLElement>(".plan-sheet");
    if (!el || !plan) return;
    setPdfBusy(true);
    setPdf(null);
    try {
      const file = await planPdf(el, `${safeName(`Sessio ${plan.plan_date}${plan.session_no ? ` (${plan.session_no})` : ""}`)}.pdf`);
      // Ordinador: es descarrega directament. Mòbil: un botó per compartir (cal un toc nou).
      if (navigator.canShare?.({ files: [file] })) setPdf(file);
      else await deliverPdf(file);
    } catch (e) {
      setStatus({ ok: false, text: `No s’ha pogut fer el PDF: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setPdfBusy(false);
    }
  }

  async function refreshPlayers() {
    if (!plan || !roster) return;
    const auto = await autoStatuses(plan.plan_date, roster.players);
    // Les que ja havies marcat com a "a part" o "baixa" es queden; la resta s'actualitza.
    const next = Object.fromEntries(
      Object.entries(auto).map(([pid, s]) => [pid, s === "les" ? "les" : plan.players[pid] === "baixa" || plan.players[pid] === "part" ? plan.players[pid] : s]),
    ) as Record<string, PlayerStatus>;
    upd({ players: next });
  }

  async function setPosition(pid: string, pos: Position | "") {
    const sb = supabase();
    const { error: e } = pos
      ? await sb.from("player_positions").upsert({ profile_id: pid, position: pos, updated_at: new Date().toISOString() }).select("profile_id").single()
      : await sb.from("player_positions").delete().eq("profile_id", pid);
    if (e) return setStatus({ ok: false, text: `No s’ha pogut desar la posició: ${e.message}` });
    setRoster((r) => {
      if (!r) return r;
      const m = new Map(r.positions);
      if (pos) m.set(pid, pos);
      else m.delete(pid);
      return { ...r, positions: m };
    });
  }

  /** Desa el sobrenom (buit = el treu). Només el canvia a la pantalla quan el servidor ho confirma. */
  async function setNickname(pid: string, raw: string) {
    const nick = raw.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
    if ((roster?.nicks.get(pid) ?? "") === nick) return;
    const sb = supabase();
    const { error: e } = nick
      ? await sb.from("player_nicknames").upsert({ profile_id: pid, nickname: nick, updated_at: new Date().toISOString() }).select("profile_id").single()
      : await sb.from("player_nicknames").delete().eq("profile_id", pid);
    if (e) return setStatus({ ok: false, text: `No s’ha pogut desar el sobrenom: ${e.message}` });
    setRoster((r) => {
      if (!r) return r;
      const m = new Map(r.nicks);
      if (nick) m.set(pid, nick);
      else m.delete(pid);
      return { ...r, nicks: m };
    });
    setStatus({ ok: true, text: nick ? `Sobrenom desat: ${nick}` : "Sobrenom tret" });
  }

  async function duplicate() {
    if (!plan) return;
    if (dirty && !window.confirm("Hi ha canvis sense desar. Duplicar igualment (sense aquests canvis)?")) return;
    const { id: _i, updated_at: _u, ...row } = plan;
    void _i; void _u;
    const { data, error: e } = await supabase().from("training_plans").insert({ ...row, session_id: null }).select("id").maybeSingle();
    if (e || !data) return setStatus({ ok: false, text: `No s’ha pogut duplicar: ${e?.message ?? ""}` });
    onOpen(data.id as string);
  }

  async function remove() {
    if (!plan || !window.confirm("Esborrar aquesta plantilla?")) return;
    const { data, error: e } = await supabase().from("training_plans").delete().eq("id", plan.id).select("id");
    if (e || !data?.length) return setStatus({ ok: false, text: `No s’ha pogut esborrar: ${e?.message ?? ""}` });
    setDirty(false);
    onBack();
  }

  if (error) return (<><p className="msg error">{error}</p><button className="btn small secondary" onClick={onBack}>← Tornar</button></>);
  if (!plan || !roster) return <Loading />;

  const statusOf = (pid: string): PlayerStatus => plan.players[pid] ?? "disp";
  const slots = taskSlots(plan);
  const available = roster.players.filter((p) => statusOf(p.id) === "disp").length + plan.guests.filter((g) => g.status === "disp").length;
  // Jugadores que es poden posar als equips: les disponibles (de l'app i afegides a mà).
  const pool: PoolPlayer[] = [
    ...roster.players.filter((p) => statusOf(p.id) === "disp").map((p) => ({ id: p.id, name: shortName(roster, p), pos: (roster.positions.get(p.id) ?? "") as Position | "" })),
    ...plan.guests.filter((g) => g.status === "disp").map((g) => ({ id: g.id, name: g.name, pos: g.pos })),
  ];
  const updGuest = (gid: string, patch: Partial<Guest>) => upd({ guests: plan.guests.map((g) => (g.id === gid ? { ...g, ...patch } : g)) });

  return (
    <div className={`plan ${escapulada.variable}`}>
      <div className="row between no-print">
        <button className="btn small secondary" onClick={() => (!dirty || window.confirm("Hi ha canvis sense desar. Sortir igualment?")) && onBack()}>← Plantilles</button>
        <span className="row" style={{ gap: 6 }}>
          <button className="btn small secondary" onClick={duplicate}>Duplicar</button>
          <button className="btn small secondary" onClick={remove}>Esborrar</button>
        </span>
      </div>

      <div className="plan-savebar no-print">
        <span className={status && !status.ok ? "err" : ""}>{status ? <Ticked text={status.text} /> : dirty ? "Canvis sense desar" : "Tot desat"}</span>
        <span className="row" style={{ gap: 6 }}>
          <button className="btn small" disabled={saving || !dirty} onClick={save}>{saving ? "Desant…" : "Desar"}</button>
          <button className="btn small secondary" disabled={pubBusy || saving} onClick={publish} title="Que les jugadores el vegin a l’app (sense lesions ni baixes)">
            {pubBusy ? "Penjant…" : published ? "📲 Actualitzar a l’app" : "📲 Penjar a l’app"}
          </button>
          {published && <button className="btn small secondary" disabled={pubBusy} onClick={unpublish} title="Treure de l’app">✕ App</button>}
          <button className="btn small secondary" disabled={pdfBusy} onClick={makePdf} title="PDF d’una pàgina, per imprimir o enviar">
            {pdfBusy ? "Fent el PDF…" : "📄 PDF"}
          </button>
          <button className="btn small secondary" disabled={pdfBusy} onClick={() => {
            if (ios) return makePdf(); // a l'iPad/iPhone, millor el PDF (sempre una pàgina)
            const el = document.querySelector<HTMLElement>(".plan-sheet");
            if (el) fitSheet(el); // per si el navegador no avisa abans d'imprimir
            window.print();
          }} title="Imprimir">🖨</button>
        </span>
      </div>
      {pdf && (
        <div className="plan-pdf-ready no-print" role="status">
          <span>PDF a punt ({pdf.name})</span>
          <button className="btn small" onClick={() => deliverPdf(pdf).then(() => setPdf(null))}>📤 Obrir / compartir / imprimir</button>
          <button className="btn small secondary" onClick={() => setPdf(null)} aria-label="Tancar">✕</button>
        </div>
      )}

      {/* ---------- Edició (pantalla) ---------- */}
      <div className="no-print">
        <section className="card">
          <h2 className="esc">Sessió</h2>
          <div className="plan-grid">
            <Field label="Dia"><input type="date" value={plan.plan_date} onChange={(e) => upd({ plan_date: e.target.value })} /></Field>
            <Field label="Hora"><input type="time" value={plan.start_time?.slice(0, 5) ?? ""} onChange={(e) => upd({ start_time: e.target.value || null })} /></Field>
            <Field label="Sessió"><input type="text" maxLength={20} value={plan.session_no ?? ""} onChange={(e) => upd({ session_no: e.target.value || null })} /></Field>
            <Field label="Jornada"><input type="text" maxLength={40} placeholder="Ex.: J5 / Pretemporada" value={plan.jornada ?? ""} onChange={(e) => upd({ jornada: e.target.value || null })} /></Field>
            <Field label="Rival"><input type="text" maxLength={80} value={plan.rival ?? ""} onChange={(e) => upd({ rival: e.target.value || null })} /></Field>
            <Field label="Temps (min)"><input type="text" inputMode="numeric" value={plan.duration_min ?? ""} onChange={(e) => upd({ duration_min: Number(e.target.value.replace(/\D/g, "")) || null })} /></Field>
            <Field label="Microcicle"><input type="text" maxLength={40} placeholder="Ex.: MD-3" value={plan.microcycle ?? ""} onChange={(e) => upd({ microcycle: e.target.value || null })} /></Field>
            <Field label="Mesocicle"><input type="text" maxLength={40} value={plan.mesocycle ?? ""} onChange={(e) => upd({ mesocycle: e.target.value || null })} /></Field>
          </div>
          <label className="field" style={{ marginTop: 10 }}>Continguts de la sessió</label>
          <div className="weekdays wrap" role="group" aria-label="Continguts">
            {CONTENTS.map((c) => (
              <button key={c} type="button" aria-pressed={plan.contents.includes(c)}
                onClick={() => upd({ contents: plan.contents.includes(c) ? plan.contents.filter((x) => x !== c) : [...plan.contents, c] })}>
                {c}
              </button>
            ))}
          </div>
          <Field label="Observacions"><textarea maxLength={600} placeholder="Ex.: Entreno 1:30h Nou Sardenya" value={plan.observations ?? ""} onChange={(e) => upd({ observations: e.target.value || null })} /></Field>
          <Field label="Puntuació (general)"><textarea maxLength={600} value={plan.score_notes ?? ""} onChange={(e) => upd({ score_notes: e.target.value || null })} /></Field>
        </section>

        <section className="card">
          <div className="row between">
            <h2 className="esc" style={{ margin: 0 }}>Jugadores <span className="muted small">{available} disponibles</span></h2>
            <span className="row" style={{ gap: 6 }}>
              <button className="btn small secondary" onClick={refreshPlayers}>↻ Actualitzar</button>
              <button className="btn small secondary" onClick={() => setEditPos((v) => !v)}>{editPos ? "Fet" : "Posicions i sobrenoms"}</button>
            </span>
          </div>
          <p className="muted small">Toca una jugadora per canviar-ne l’estat: disponible → a part → baixa. Les lesionades surten soles. Les que afegeixes a mà surten amb vora de punts (les treus a «Posicions i sobrenoms», on també pots posar el sobrenom que sortirà a l’entreno).</p>
          {editPos ? (
            <ul className="pos-edit">
              {roster.players.map((p) => (
                <li key={p.id}>
                  <span>{p.display_name}</span>
                  <input
                    key={roster.nicks.get(p.id) ?? ""}
                    type="text"
                    className="nick-input"
                    maxLength={20}
                    placeholder="Sobrenom"
                    defaultValue={roster.nicks.get(p.id) ?? ""}
                    aria-label={`Sobrenom de ${p.display_name}`}
                    onBlur={(e) => setNickname(p.id, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                  <select value={roster.positions.get(p.id) ?? ""} onChange={(e) => setPosition(p.id, e.target.value as Position | "")} aria-label={`Posició de ${p.display_name}`}>
                    <option value="">—</option>
                    {POSITIONS.map((x) => <option key={x} value={x}>{x} · {POSITION_NAMES[x]}</option>)}
                  </select>
                </li>
              ))}
              {plan.guests.map((g) => (
                <li key={g.id}>
                  <span>{g.name} <i className="muted small">(afegida)</i></span>
                  <select value={g.pos} onChange={(e) => updGuest(g.id, { pos: e.target.value as Position | "" })} aria-label={`Posició de ${g.name}`}>
                    <option value="">—</option>
                    {POSITIONS.map((x) => <option key={x} value={x}>{x} · {POSITION_NAMES[x]}</option>)}
                  </select>
                  <button type="button" className="an-ic" aria-label={`Treure ${g.name}`} onClick={() => upd({ guests: plan.guests.filter((x) => x.id !== g.id) })}>🗑</button>
                </li>
              ))}
            </ul>
          ) : (
            <PositionBoard plan={plan} roster={roster} onToggle={(pid) => {
              const g = plan.guests.find((x) => x.id === pid);
              const reasons = { ...plan.reasons };
              delete reasons[pid]; // en sortir de «baixa» es treu el motiu
              if (g) {
                const st = g.status === "disp" ? "part" : g.status === "part" ? "baixa" : "disp";
                return upd({ guests: plan.guests.map((x) => (x.id === pid ? { ...x, status: st } : x)), reasons });
              }
              const cur = statusOf(pid);
              if (cur === "les") return;
              const next: PlayerStatus = cur === "disp" ? "part" : cur === "part" ? "baixa" : "disp";
              upd({ players: { ...plan.players, [pid]: next }, reasons });
            }} />
          )}
          {!editPos && <AbsenceReasons plan={plan} roster={roster} onChange={(reasons) => upd({ reasons })} />}
          <AddGuest onAdd={(g) => upd({ guests: [...plan.guests, g] })} full={plan.guests.length >= 40} />
        </section>

        <TimeBar plan={plan} />
        {plan.tasks.map((t, i) => (
          <TaskEditor
            key={t.id}
            pool={pool}
            n={i + 1}
            t={t}
            prev={i > 0 ? plan.tasks[i - 1] : null}
            slot={slots[i] ?? null}
            planContents={plan.contents}
            last={i === plan.tasks.length - 1}
            onChange={(patch) => updTask(i, patch)}
            onMove={(d) => {
              const arr = [...plan.tasks];
              const [x] = arr.splice(i, 1);
              arr.splice(i + d, 0, x);
              upd({ tasks: arr });
            }}
            onRemove={() => { const before = plan.tasks; deleteWithUndo(`Tasca ${i + 1} esborrada`, { hide: () => upd({ tasks: before.filter((_, j) => j !== i) }), restore: () => upd({ tasks: before }), commit: () => {} }); }}
          />
        ))}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => upd({ tasks: [...plan.tasks, newTask()] })}>+ Afegir tasca</button>
          <button className="btn secondary" style={{ flex: 1 }} onClick={() => setLibOpen((v) => !v)}>📚 Des de la biblioteca</button>
        </div>
        {libOpen && <LibraryPicker onPick={(t) => upd({ tasks: [...plan.tasks, t] })} onClose={() => setLibOpen(false)} />}
      </div>

      {/* ---------- Full per imprimir / PDF ---------- */}
      <PlanSheet plan={plan} roster={roster} />
    </div>
  );
}

const hm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Hora d'inici i final de cada tasca, a partir de l'hora de la sessió i dels minuts de cada una. */
function taskSlots(plan: Plan): ({ from: string; to: string } | null)[] {
  if (!plan.start_time) return plan.tasks.map(() => null);
  const [h, m] = plan.start_time.split(":").map(Number);
  let at = h * 60 + m;
  return plan.tasks.map((t) => {
    const n = taskMinutes(t);
    if (n == null) return null;
    const slot = { from: hm(at), to: hm(at + n) };
    at += n;
    return slot;
  });
}

/** Barra: minuts de les tasques comparats amb la durada de la sessió. */
function TimeBar({ plan }: { plan: Plan }) {
  if (plan.tasks.length === 0) return null;
  const mins = plan.tasks.map(taskMinutes);
  const sum = mins.reduce<number>((a, n) => a + (n ?? 0), 0);
  const missing = mins.filter((n) => n == null).length;
  const target = plan.duration_min;
  const diff = target ? target - sum : null;
  const pct = target ? Math.min(100, Math.round((sum / target) * 100)) : 0;
  const tone = diff == null ? "" : diff < 0 ? "over" : diff === 0 ? "ok" : diff <= 10 ? "near" : "";
  return (
    <section className={`card time-bar ${tone}`}>
      <div className="row between">
        <b>⏱ {sum} {target ? `de ${target}` : ""} min</b>
        <span className="small">
          {diff == null ? "Posa els minuts de la sessió a dalt per comparar" : diff === 0 ? "Quadra perfecte ✓" : diff > 0 ? `Et sobren ${diff}'` : `Et passes ${-diff}'`}
        </span>
      </div>
      {target ? <i className="tb-track" aria-hidden="true"><i style={{ width: `${pct}%` }} /></i> : null}
      {missing > 0 && <span className="muted small">{missing} {missing === 1 ? "tasca no té" : "tasques no tenen"} el temps posat (camp «Total» o «Temps»).</span>}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="field">{label}</label>
      {children}
    </div>
  );
}

function AbsenceReasons({ plan, roster, onChange }: { plan: Plan; roster: Roster; onChange: (r: Record<string, AbsenceReason>) => void }) {
  const list = baixes(plan, roster);
  if (!list.length) return null;
  return (
    <div className="plan-reasons">
      <b className="esc">Baixes · motiu</b>
      {list.map((b) => (
        <label key={b.id} className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <span className="pname" style={{ flex: 1 }}>{b.name}</span>
          <select value={plan.reasons[b.id] ?? ""} aria-label={`Motiu de ${b.name}`} style={{ width: "auto" }}
            onChange={(e) => {
              const next = { ...plan.reasons };
              if (e.target.value) next[b.id] = e.target.value as AbsenceReason;
              else delete next[b.id];
              onChange(next);
            }}>
            <option value="">Tria el motiu…</option>
            {ABSENCE_REASONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

/** Afegir una jugadora a mà (nom i posició). Es desa amb la plantilla. */
function AddGuest({ onAdd, full }: { onAdd: (g: Guest) => void; full: boolean }) {
  const [name, setName] = useState("");
  const [pos, setPos] = useState<Position | "">("");
  const ok = name.trim().length > 0 && !full;
  const add = () => {
    if (!ok) return;
    onAdd({ id: uid(), name: name.trim(), pos, status: "disp" });
    setName("");
    setPos("");
  };
  return (
    <div className="add-guest">
      <input type="text" maxLength={30} placeholder="Afegir jugadora (nom)" value={name}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="Nom de la jugadora a afegir" />
      <select value={pos} onChange={(e) => setPos(e.target.value as Position | "")} aria-label="Posició">
        <option value="">Posició</option>
        {POSITIONS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <button type="button" className="btn small" disabled={!ok} onClick={add}>+ Afegir</button>
    </div>
  );
}

type PoolPlayer = { id: string; name: string; pos: Position | "" };
const SQUAD_COLORS: Team[] = ["blue", "red", "yellow", "white", "gk"];

/** Fer equips tocant jugadores (en lloc d'escriure-les). També reparteix sol, equilibrant per posicions. */
function SquadPicker({ pool, squads, onChange }: { pool: PoolPlayer[]; squads: Squad[]; onChange: (s: Squad[]) => void }) {
  const [active, setActive] = useState<Team>("blue");
  const teamOf = (id: string) => squads.find((s) => s.ids.includes(id))?.c ?? null;
  const ids = (c: Team) => squads.find((s) => s.c === c)?.ids ?? [];
  const tidy = (list: Squad[]) => SQUAD_COLORS.map((c) => list.find((s) => s.c === c)).filter((s): s is Squad => !!s && s.ids.length > 0);

  function toggle(id: string) {
    const cur = teamOf(id);
    const without = squads.map((s) => ({ ...s, ids: s.ids.filter((x) => x !== id) }));
    if (cur === active) return onChange(tidy(without)); // tornar-la a tocar la treu
    const has = without.some((s) => s.c === active);
    onChange(tidy(has ? without.map((s) => (s.c === active ? { ...s, ids: [...s.ids, id] } : s)) : [...without, { c: active, ids: [id] }]));
  }

  /** Reparteix les disponibles en n equips: porteres primer, i després per posicions perquè quedin equilibrats. */
  function deal(n: number) {
    const order = [...POSITIONS, ""] as string[];
    const shuffled = [...pool].sort(() => Math.random() - 0.5).sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos));
    const out: Squad[] = SQUAD_COLORS.slice(0, n).map((c) => ({ c, ids: [] }));
    shuffled.forEach((p, i) => {
      const round = Math.floor(i / n);
      const k = round % 2 === 0 ? i % n : n - 1 - (i % n); // anada i tornada
      out[k].ids.push(p.id);
    });
    onChange(tidy(out));
  }

  const unassigned = pool.filter((p) => !teamOf(p.id)).length;
  return (
    <div className="squad-picker">
      <label className="field">Equips</label>
      <div className="row" style={{ gap: 6, marginBottom: 6 }}>
        <span className="muted small">Repartir sola:</span>
        {[2, 3, 4].map((k) => (
          <button key={k} type="button" className="btn small secondary" disabled={pool.length < k}
            onClick={() => (squads.length === 0 || window.confirm("Tornar a fer els equips?")) && deal(k)}>
            {k} equips
          </button>
        ))}
        {squads.length > 0 && <button type="button" className="btn small secondary" onClick={() => onChange([])}>Buidar</button>}
      </div>
      <div className="squad-tabs" role="group" aria-label="Equip on posar les jugadores">
        {SQUAD_COLORS.map((c) => (
          <button key={c} type="button" aria-pressed={active === c} onClick={() => setActive(c)} style={{ ["--sq" as string]: SQUAD_BG[c], ["--sqf" as string]: SQUAD_FG[c] }}>
            <i />{SQUAD_NAMES[c]} <b>{ids(c).length}</b>
          </button>
        ))}
      </div>
      <p className="muted small" style={{ margin: "4px 0" }}>
        Tria un color i toca les jugadores. Tornar-la a tocar la treu. {unassigned > 0 && `Sense equip: ${unassigned}.`}
      </p>
      <div className="squad-pool">
        {pool.map((p) => {
          const c = teamOf(p.id);
          return (
            <button key={p.id} type="button" className={c ? "in" : ""} aria-pressed={!!c} onClick={() => toggle(p.id)}
              style={c ? { background: SQUAD_BG[c], color: SQUAD_FG[c], borderColor: c === "white" ? "#b9c3e0" : SQUAD_BG[c] } : undefined}>
              {p.name}{p.pos && <small>{p.pos}</small>}
            </button>
          );
        })}
        {pool.length === 0 && <span className="muted small">No hi ha jugadores disponibles.</span>}
      </div>
    </div>
  );
}

function TaskEditor({ pool, n, t, prev, slot, planContents, last, onChange, onMove, onRemove }: {
  pool: PoolPlayer[]; n: number; t: Task; prev: Task | null; slot: { from: string; to: string } | null; planContents: string[];
  last: boolean; onChange: (p: Partial<Task>) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
}) {
  const listId = `tt-${t.id}`;
  const [saving, setSaving] = useState(false);
  const inPool = new Set(pool.map((p) => p.id));
  const prevSquads = (prev?.squads ?? []).map((s) => ({ ...s, ids: s.ids.filter((id) => inPool.has(id)) })).filter((s) => s.ids.length > 0);
  async function onImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const img = new Image();
    img.src = URL.createObjectURL(f);
    await img.decode();
    const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    onChange({ image: c.toDataURL("image/jpeg", 0.82) });
  }
  const txt = (k: keyof Task, label: string, rows = 3) => (
    <Field label={label}>
      <textarea rows={rows} maxLength={1200} value={t[k] as string} onChange={(e) => onChange({ [k]: e.target.value } as Partial<Task>)} />
    </Field>
  );
  return (
    <section className="card task-card">
      <div className="row between">
        <h2 className="esc" style={{ margin: 0 }}>Tasca {n}{t.type ? ` · ${t.type}` : ""}{slot && <span className="task-slot">{slot.from}–{slot.to}</span>}</h2>
        <span className="row" style={{ gap: 4 }}>
          <button className="btn small secondary" disabled={n === 1} onClick={() => onMove(-1)} aria-label="Pujar">↑</button>
          <button className="btn small secondary" disabled={last} onClick={() => onMove(1)} aria-label="Baixar">↓</button>
          <button className="btn small secondary" onClick={onRemove} aria-label="Esborrar tasca">✕</button>
        </span>
      </div>
      <div className="plan-grid" style={{ marginTop: 8 }}>
        <Field label="Tasca">
          <input type="text" list={listId} maxLength={60} value={t.type} onChange={(e) => onChange({ type: e.target.value })} />
          <datalist id={listId}>{TASK_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="ID"><input type="text" maxLength={20} value={t.code} onChange={(e) => onChange({ code: e.target.value })} /></Field>
        <Field label="Temps"><input type="text" maxLength={20} placeholder="Ex.: 2x7'" value={t.time} onChange={(e) => onChange({ time: e.target.value })} /></Field>
        <Field label="Total"><input type="text" maxLength={20} placeholder="Ex.: 15'" value={t.total} onChange={(e) => onChange({ total: e.target.value })} /></Field>
        <Field label="Espai"><input type="text" maxLength={30} placeholder="Ex.: 40x25" value={t.space} onChange={(e) => onChange({ space: e.target.value })} /></Field>
        <Field label="Porteres"><input type="text" maxLength={10} value={t.gks} onChange={(e) => onChange({ gks: e.target.value })} /></Field>
      </div>

      <label className="field" style={{ marginTop: 10 }}>Dibuix</label>
      {t.image ? (
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={t.image} alt="Imatge de l’exercici" className="drill-img" />
          <button className="btn small secondary" style={{ marginTop: 6 }} onClick={() => onChange({ image: null })}>Treure la imatge i dibuixar</button>
        </div>
      ) : (
        <>
          <DrillEditor value={t.diagram} onChange={(d) => onChange({ diagram: d })} />
          <label className="btn small secondary" style={{ marginTop: 6, display: "inline-flex" }}>
            📷 Pujar una imatge en lloc del dibuix
            <input type="file" accept="image/*" onChange={onImage} hidden />
          </label>
        </>
      )}

      {txt("description", "Descripció", 3)}
      {txt("objective", "Objectiu", 2)}
      {txt("rules", "Normes de provocació", 2)}
      {txt("cues", "Consignes", 2)}
      <SquadPicker pool={pool} squads={t.squads ?? []} onChange={(squads) => onChange({ squads })} />
      {prevSquads.length > 0 && (
        <button type="button" className="btn small secondary" style={{ marginTop: 6 }}
          onClick={() => ((t.squads ?? []).length === 0 || window.confirm("Substituir els equips d’aquesta tasca pels de l’anterior?")) && onChange({ squads: prevSquads })}>
          ⇩ Copiar els equips de la tasca anterior
        </button>
      )}
      {txt("teams", "Equips · notes (opcional)", 2)}
      {txt("scoring", "Puntuació", 2)}

      <label className="field" style={{ marginTop: 10 }}>Rols del staff</label>
      {t.staff.map((r, j) => (
        <div key={j} className="row" style={{ flexWrap: "nowrap", gap: 6, marginBottom: 6 }}>
          <input type="text" maxLength={30} placeholder="Qui" value={r.who} onChange={(e) => onChange({ staff: t.staff.map((x, k) => (k === j ? { ...x, who: e.target.value } : x)) })} />
          <input type="text" maxLength={30} placeholder="Rol (dirigeix, porteres…)" value={r.role} onChange={(e) => onChange({ staff: t.staff.map((x, k) => (k === j ? { ...x, role: e.target.value } : x)) })} />
          <input type="text" maxLength={30} placeholder="Altres" value={r.extra} onChange={(e) => onChange({ staff: t.staff.map((x, k) => (k === j ? { ...x, extra: e.target.value } : x)) })} />
          <button className="btn small secondary" aria-label="Treure fila" onClick={() => onChange({ staff: t.staff.filter((_, k) => k !== j) })}>✕</button>
        </div>
      ))}
      <button className="btn small secondary" onClick={() => onChange({ staff: [...t.staff, { who: "", role: "", extra: "" }] })}>+ Fila</button>
      <div className="lib-save-row">
        {saving ? <SaveToLibrary task={t} planContents={planContents} onClose={() => setSaving(false)} />
          : <button type="button" className="btn small secondary" onClick={() => setSaving(true)}>⭐ Guardar a la biblioteca</button>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Full imprimible (A4 horitzontal), com la plantilla del club
// ---------------------------------------------------------------------------

// Pàgina A4 horitzontal menys els marges de 8 mm (en píxels CSS: 96 per polzada).

/** iPhone i iPad (també l'iPad que es fa passar per Mac): imprimir des del navegador no respecta l'A4 horitzontal. */
const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const useIsIOS = () => useSyncExternalStore(() => () => {}, isIOS, () => false);
