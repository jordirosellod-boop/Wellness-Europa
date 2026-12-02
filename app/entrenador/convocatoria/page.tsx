"use client";

import { Crest } from "@/components/crest";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConvoSheet } from "@/components/convo-sheet";
import { ConvoPosterButton } from "@/components/convo-poster";
import { MinutesLive } from "@/components/minutes-live";
import { LineupBoard } from "@/components/pitch";
import { CoachShell, Footer } from "@/components/ui";
import { CONVO_COLS, fetchConvocations, fetchRoster, FRIENDLY, GUEST_ORIGINS, hhmm, isFriendly, KITS, kitOf, type Convocation, type RosterRow } from "@/lib/convo";
import { addDays } from "@/lib/dates";
import { fetchAll, supabase } from "@/lib/supabase";
import { fmtDateSmart, todayMadrid } from "@/lib/wellness";
import { rivalKey } from "@/lib/analysis";
import { Loading } from "@/components/loading";
import { Empty } from "@/components/empty";
import { Ticked } from "@/components/feel";
import { RivalCrestPicker } from "@/components/rival-crest-picker";

export default function ConvoPage() {
  return (
    <>
      <CoachShell>{() => <Convos />}</CoachShell>
      <Footer />
    </>
  );
}

function Convos() {
  const today = todayMadrid();
  const [list, setList] = useState<Convocation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [section, setSection] = useState<"lliga" | "amistosos">("lliga");

  const load = useCallback(
    (select?: string) =>
      fetchConvocations(addDays(today, -60)).then(
        (l) => {
          setList(l);
          const picked = select ? l.find((c) => c.id === select) : null;
          if (picked) setSection(isFriendly(picked) ? "amistosos" : "lliga");
          setSelected((cur) => select ?? (l.some((c) => c.id === cur) ? cur : (l.find((c) => c.match_date >= today && !isFriendly(c)) ?? l.filter((c) => !isFriendly(c)).pop())?.id ?? null));
        },
        (e) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [today],
  );
  useEffect(() => {
    load();
  }, [load]);

  const shown = list?.filter((c) => isFriendly(c) === (section === "amistosos")) ?? null;
  const current = shown?.find((c) => c.id === selected) ?? null;
  const friendlies = list?.filter(isFriendly).length ?? 0;
  /** En canviar d'apartat, es tria el proper partit (o l'últim) d'aquell apartat. */
  function pickSection(s: "lliga" | "amistosos") {
    setSection(s);
    const l = (list ?? []).filter((c) => isFriendly(c) === (s === "amistosos"));
    setSelected((l.find((c) => c.match_date >= today) ?? l[l.length - 1])?.id ?? null);
  }

  return (
    <>
      <div className="row between">
        <h1 style={{ margin: 0 }}>Convocatòria</h1>
        <button className="btn small" onClick={() => setCreating((v) => !v)}>{creating ? "Tancar" : "+ Nova"}</button>
      </div>
      {error && <p className="msg error">{error}</p>}
      <div className="tabs" role="group" aria-label="Lliga o amistosos" style={{ marginTop: 12 }}>
        <button aria-pressed={section === "lliga"} onClick={() => pickSection("lliga")}>🏆 Lliga</button>
        <button aria-pressed={section === "amistosos"} onClick={() => pickSection("amistosos")}>🤝 Amistosos{friendlies ? ` (${friendlies})` : ""}</button>
      </div>
      {creating && (
        <ConvoForm
          friendly={section === "amistosos"}
          onSaved={(id) => {
            setCreating(false);
            load(id);
          }}
        />
      )}
      {!list && !error && <Loading />}
      {shown?.length === 0 && !creating && (
        <Empty art="list" title={section === "amistosos" ? "Encara no hi ha cap amistós" : "Encara no hi ha cap convocatòria"} hint={section === "amistosos" ? "Toca «+ Nova» per afegir-ne un." : "Toca «+ Nova» per fer la primera."} />
      )}
      {shown && shown.length > 0 && (
        <div className="tabs convo-tabs" style={{ margin: "12px 0" }}>
          {shown.map((c) => (
            <button key={c.id} aria-pressed={c.id === selected} onClick={() => setSelected(c.id)}>
              <span className="team-inline"><Crest name={c.rival} size={20} />{c.match_date.slice(8, 10)}/{c.match_date.slice(5, 7)} · {c.rival}</span>
              {!c.published && " ·  esborrany"}
            </button>
          ))}
        </div>
      )}
      {current && <ConvoEditor key={current.id} c={current} onChanged={() => load()} onDeleted={() => load()} />}
    </>
  );
}

type FcfNext = { acta_id: string; jornada: number; kickoff: string | null; home: string; away: string; is_home: boolean };

function shortTeam(name: string) {
  return name.replace(/,?\s+(C\.E\.|U\.E\.|C\.F\.|A\.D\.|C\.D\.|U\.D\.|F\.C\.)\s*/g, " ").replace(/\s+[A-Z]$/, "").replace(/\s+/g, " ").trim();
}

/** Formulari de la informació del partit (nova o editar). */
function ConvoForm({ c, friendly = false, onSaved }: { c?: Convocation; friendly?: boolean; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    rival: c?.rival ?? "",
    is_home: c?.is_home ?? true,
    match_date: c?.match_date ?? todayMadrid(),
    kickoff: hhmm(c?.kickoff ?? null),
    meet_time: hhmm(c?.meet_time ?? null),
    competition: c ? c.competition ?? "" : friendly ? FRIENDLY : "Lliga",
    venue: c?.venue ?? "",
    address: c?.address ?? "",
    kit: c?.kit ?? "",
    notes: c?.notes ?? "",
  });
  const [fcf, setFcf] = useState<FcfNext[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const isAmistos = isFriendly(f);

  useEffect(() => {
    if (c) return;
    const sb = supabase();
    fetchAll<FcfNext>((a, b) =>
      sb.from("fcf_matches").select("acta_id, jornada, kickoff, home, away, is_home").eq("closed", false).gte("kickoff", `${todayMadrid()}T00:00:00`).order("jornada").order("acta_id").range(a, b),
    ).then((l) => setFcf(l.slice(0, 6)), () => {});
  }, [c]);

  const [venueBusy, setVenueBusy] = useState(false);
  const [mapQ, setMapQ] = useState<string | null>(null); // per buscar el camp al mapa si no el trobem
  /** El camp de l'última convocatòria contra aquest rival (a fora) o el nostre (a casa). */
  async function venueFromPast(rival: string, isHome: boolean): Promise<{ venue: string; address: string | null } | null> {
    const { data } = await supabase().from("convocations").select("rival, is_home, venue, address")
      .eq("is_home", isHome).not("venue", "is", null).order("match_date", { ascending: false }).order("id").range(0, 199);
    const key = rivalKey(rival);
    const hit = (data ?? []).find((p) => isHome || rivalKey(p.rival as string) === key);
    return hit ? { venue: hit.venue as string, address: (hit.address as string | null) ?? null } : null;
  }
  /** Camp i adreça segons la FCF (pel partit triat o pel dia del formulari). Si la FCF no respon, el que ja sabem. */
  async function venueFromFcf(by: { acta?: string; date?: string }, ctx: { rival: string; is_home: boolean }, quiet = false) {
    setVenueBusy(true);
    setMapQ(null);
    let fcfError: string | null = null;
    try {
      const { data } = await supabase().auth.getSession();
      const qs = by.acta ? `acta=${encodeURIComponent(by.acta)}` : `date=${encodeURIComponent(by.date ?? "")}`;
      const res = await fetch(`/api/fcf/venue?${qs}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` }, cache: "no-store" });
      const j = (await res.json()) as { venue?: { venue: string | null; address: string | null } | null; error?: string; stale?: boolean };
      if (res.ok && j.venue?.venue) {
        const v = j.venue;
        // Si el camp canvia i la FCF no en dona l'adreça, es treu la d'abans (seria d'un altre camp)
        setF((x) => ({ ...x, venue: v.venue ?? x.venue, address: v.address ?? (v.venue && v.venue !== x.venue ? "" : x.address) }));
        setMsg(j.stale ? "La FCF ara no respon: he posat el camp que tenia guardat. Comprova’l." : null);
        return;
      }
      fcfError = res.ok ? "La FCF no té el camp d’aquest partit." : (j.error ?? `Error ${res.status}`);
    } catch (e) {
      fcfError = e instanceof Error ? e.message : String(e);
    } finally {
      setVenueBusy(false);
    }
    // La FCF no ho dona (sovint bloqueja les consultes): el camp de l'última vegada contra aquest rival
    const past = ctx.rival.trim() ? await venueFromPast(ctx.rival, ctx.is_home).catch(() => null) : null;
    if (past) {
      setF((x) => ({ ...x, venue: past.venue, address: past.address ?? x.address }));
      setMsg(ctx.is_home ? "La FCF ara no respon: he posat el nostre camp de l’últim partit a casa. Comprova’l." : `La FCF ara no respon: he posat el camp de l’última vegada contra ${ctx.rival}. Comprova’l.`);
      return;
    }
    if (quiet) return;
    setMapQ(ctx.is_home ? "camp de futbol CE Europa Barcelona" : `camp de futbol ${shortTeam(ctx.rival)}`);
    setMsg(`${fcfError === "La FCF no té el camp d'aquest partit." ? fcfError : "La FCF ara no deixa consultar el camp."} Encara no l’he vist mai contra aquest rival: busca’l al mapa i escriu-lo, la propera vegada ja el recordaré.`);
  }

  function fromFcf(id: string) {
    const m = fcf.find((x) => x.acta_id === id);
    if (!m) return;
    void venueFromFcf({ acta: m.acta_id }, { rival: shortTeam(m.is_home ? m.away : m.home), is_home: m.is_home });
    const kick = m.kickoff ?? "";
    setF((x) => ({
      ...x,
      rival: shortTeam(m.is_home ? m.away : m.home),
      is_home: m.is_home,
      match_date: kick ? kick.slice(0, 10) : x.match_date,
      kickoff: kick ? kick.slice(11, 16) : x.kickoff,
      competition: `Lliga · Jornada ${m.jornada}`,
    }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.rival.trim()) return setMsg("Posa el nom del rival.");
    setBusy(true);
    setMsg(null);
    const row = {
      rival: f.rival.trim(),
      is_home: f.is_home,
      match_date: f.match_date,
      kickoff: f.kickoff || null,
      meet_time: f.meet_time || null,
      competition: f.competition.trim() || null,
      venue: f.venue.trim() || null,
      address: f.address.trim() || null,
      kit: f.kit.trim() || null,
      notes: f.notes.trim() || null,
    };
    const sb = supabase();
    const { data, error } = c
      ? await sb.from("convocations").update(row).eq("id", c.id).select("id").maybeSingle()
      : await sb.from("convocations").insert(row).select("id").maybeSingle();
    setBusy(false);
    if (error || !data) return setMsg(`No s’ha pogut desar: ${error?.message ?? "torna-ho a provar"}`);
    onSaved(data.id as string);
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2 style={{ margin: 0 }}>{c ? "Informació del partit" : isAmistos ? "Nou amistós" : "Nova convocatòria"}</h2>
      <div>
        <label className="field">Tipus de partit</label>
        <div className="weekdays" role="group" aria-label="Tipus de partit">
          <button type="button" aria-pressed={!isAmistos} onClick={() => isAmistos && set("competition", "Lliga")}>Lliga</button>
          <button type="button" aria-pressed={isAmistos} onClick={() => !isAmistos && set("competition", FRIENDLY)}>Amistós</button>
        </div>
        {isAmistos && <p className="muted small" style={{ margin: "4px 0 0" }}>Es guardarà a «Amistosos», a part de la lliga.</p>}
      </div>
      {!c && !isAmistos && fcf.length > 0 && (
        <div>
          <label className="field" htmlFor="cfcf">Omplir amb un partit de la FCF</label>
          <select id="cfcf" defaultValue="" onChange={(e) => fromFcf(e.target.value)}>
            <option value="">— Tria un partit —</option>
            {fcf.map((m) => (
              <option key={m.acta_id} value={m.acta_id}>
                J{m.jornada} · {shortTeam(m.home)} – {shortTeam(m.away)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <div style={{ flex: 2 }}>
          <label className="field" htmlFor="crival">Rival</label>
          <input id="crival" type="text" maxLength={80} value={f.rival} onChange={(e) => set("rival", e.target.value)} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="field">Som</label>
          <div className="weekdays" role="group" aria-label="Local o visitant">
            <button type="button" aria-pressed={f.is_home} onClick={() => set("is_home", true)}>Local</button>
            <button type="button" aria-pressed={!f.is_home} onClick={() => set("is_home", false)}>Visit.</button>
          </div>
        </div>
      </div>
      {isAmistos && <RivalCrestPicker rival={f.rival} />}
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <div style={{ flex: 1.3 }}>
          <label className="field" htmlFor="cdate">Dia</label>
          <input id="cdate" type="date" required value={f.match_date} onChange={(e) => set("match_date", e.target.value)} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="field" htmlFor="cmeet">Quedada</label>
          <input id="cmeet" type="time" value={f.meet_time} onChange={(e) => set("meet_time", e.target.value)} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="field" htmlFor="ckick">Partit</label>
          <input id="ckick" type="time" value={f.kickoff} onChange={(e) => set("kickoff", e.target.value)} />
        </div>
      </div>
      <div>
        <div className="row between">
          <label className="field" htmlFor="cvenue">Camp</label>
          {!isAmistos && <button type="button" className="btn small secondary" disabled={venueBusy || !f.match_date} onClick={() => venueFromFcf({ date: f.match_date }, { rival: f.rival, is_home: f.is_home })}>
            {venueBusy ? "Buscant…" : "📍 Camp i adreça de la FCF"}
          </button>}
        </div>
        <input id="cvenue" type="text" maxLength={120} placeholder="Ex.: Nou Sardenya" value={f.venue} onChange={(e) => set("venue", e.target.value)} />
        {mapQ && (
          <a className="btn small secondary" style={{ marginTop: 6 }} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQ)}`} target="_blank" rel="noreferrer">
            🔎 Buscar el camp al mapa
          </a>
        )}
      </div>
      <div>
        <label className="field" htmlFor="caddr">Adreça (opcional)</label>
        <input id="caddr" type="text" maxLength={200} value={f.address} onChange={(e) => set("address", e.target.value)} />
      </div>
      <div>
        <label className="field">Equipació</label>
        <div className="kit-choose" role="group" aria-label="Equipació">
          {KITS.map((k) => (
            <button key={k.key} type="button" aria-pressed={kitOf(f.kit) === k.key} onClick={() => set("kit", k.value)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={k.img} alt="" width={90} height={100} />
              <span>{k.label}</span>
            </button>
          ))}
        </div>
        <input id="ckit" type="text" maxLength={80} placeholder="Detall opcional (ex.: 2a equipació amb mitges blanques)" value={f.kit}
          onChange={(e) => set("kit", e.target.value)} aria-label="Equipació (text)" style={{ marginTop: 6 }} />
      </div>
      <div>
        <label className="field" htmlFor="ccomp">Competició</label>
        <input id="ccomp" type="text" maxLength={80} value={f.competition} onChange={(e) => set("competition", e.target.value)} />
      </div>
      <div>
        <label className="field" htmlFor="cnotes">Notes (opcional)</label>
        <textarea id="cnotes" maxLength={500} placeholder="Ex.: Porteu DNI i espinilleres" value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </div>
      <button className="btn block" disabled={busy}>{busy ? "Desant…" : c ? "Desar canvis" : "Crear convocatòria"}</button>
      {msg && <p className="msg error" role="status">{msg}</p>}
    </form>
  );
}

/** Jugadores d'un altre equip (Cadet A, Juvenil D...) que pugen per a aquest partit. */
function GuestEditor({ convoId, guests, onChanged, onMsg }: {
  convoId: string; guests: RosterRow[]; onChanged: () => Promise<unknown> | void; onMsg: (m: { ok: boolean; text: string }) => void;
}) {
  const [name, setName] = useState("");
  const [dorsal, setDorsal] = useState("");
  const [origin, setOrigin] = useState(GUEST_ORIGINS[0]);
  const [busy, setBusy] = useState(false);
  const num = (raw: string) => (raw.trim() === "" ? null : Number(raw));
  const badNum = (v: number | null) => v != null && (!Number.isInteger(v) || v < 0 || v > 99);

  async function add() {
    const d = num(dorsal);
    if (!name.trim()) return;
    if (badNum(d)) return onMsg({ ok: false, text: "El dorsal ha de ser un número del 0 al 99." });
    setBusy(true);
    const { data, error } = await supabase()
      .from("convocation_guests")
      .insert({ convocation_id: convoId, name: name.trim(), dorsal: d, origin: origin.trim() || null })
      .select("id")
      .maybeSingle();
    setBusy(false);
    if (error || !data) return onMsg({ ok: false, text: `No s’ha pogut afegir: ${error?.message ?? "torna-ho a provar"}` });
    setName("");
    setDorsal("");
    await onChanged();
    onMsg({ ok: true, text: `Afegida: ${name.trim()}${origin ? ` (${origin})` : ""} ✓` });
  }

  async function update(id: string, patch: { dorsal?: number | null }) {
    const { data, error } = await supabase().from("convocation_guests").update(patch).eq("id", id).select("id");
    if (error || !data?.length) return onMsg({ ok: false, text: `No s’ha pogut desar: ${error?.message ?? ""}` });
    await onChanged();
  }

  async function remove(g: RosterRow) {
    if (!window.confirm(`Treure ${g.display_name} de la convocatòria?`)) return;
    const { data, error } = await supabase().from("convocation_guests").delete().eq("id", g.player_id).select("id");
    if (error || !data?.length) return onMsg({ ok: false, text: `No s’ha pogut treure: ${error?.message ?? ""}` });
    await onChanged();
  }

  return (
    <div className="guest-editor">
      <h3>Pujades d’altres equips {guests.length > 0 && <span className="muted small">{guests.length}</span>}</h3>
      {guests.length > 0 && (
        <ul className="guest-list">
          {guests.map((g) => (
            <li key={g.player_id}>
              <input type="text" inputMode="numeric" maxLength={2} aria-label={`Dorsal de ${g.display_name}`} defaultValue={g.dorsal ?? ""}
                onBlur={(e) => {
                  const v = num(e.target.value);
                  if (v === g.dorsal) return;
                  if (badNum(v)) return onMsg({ ok: false, text: "El dorsal ha de ser un número del 0 al 99." });
                  update(g.player_id, { dorsal: v });
                }} />
              <span className="pname">{g.display_name}{g.origin && <span className="chip">{g.origin}</span>}</span>
              <button type="button" className="btn small secondary" onClick={() => remove(g)} aria-label={`Treure ${g.display_name}`}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="guest-add">
        <input type="text" maxLength={40} placeholder="Nom (p. ex. Marta R.)" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()} aria-label="Nom de la jugadora" />
        <input type="text" inputMode="numeric" maxLength={2} placeholder="Nº" value={dorsal} onChange={(e) => setDorsal(e.target.value)} aria-label="Dorsal" />
        <input type="text" list="guest-origins" maxLength={30} placeholder="Equip" value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label="Equip d’on ve" />
        <datalist id="guest-origins">{GUEST_ORIGINS.map((o) => <option key={o} value={o} />)}</datalist>
        <button type="button" className="btn small" disabled={busy || !name.trim()} onClick={add}>+ Afegir</button>
      </div>
      <p className="muted small" style={{ margin: "4px 0 0" }}>Surten a la convocatòria (amb l’equip d’on vénen) i les pots posar a l’onze. No tenen compte a l’app.</p>
    </div>
  );
}

function ConvoEditor({ c, onChanged, onDeleted }: { c: Convocation; onChanged: () => void; onDeleted: () => void }) {
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editInfo, setEditInfo] = useState(false);
  const [dorsals, setDorsals] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetchRoster(c.id).then(setRoster, (e) => setError(e instanceof Error ? e.message : String(e))), [c.id]);
  useEffect(() => {
    load();
  }, [load]);
  // Qui l'ha vista a l'app (només ho veu el staff)
  const [seen, setSeen] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!c.published) return;
    let alive = true;
    const get = () => fetchAll<{ player_id: string; seen_at: string }>((f, t) => supabase().from("convocation_views").select("player_id, seen_at").eq("convocation_id", c.id).order("player_id").range(f, t))
      .then((l) => alive && setSeen(new Map(l.map((x) => [x.player_id, x.seen_at]))), () => {});
    get();
    const id = setInterval(get, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [c.id, c.published]);

  /** Convoca o desconvoca; la pantalla canvia només quan el servidor ho confirma. */
  async function setCalled(ids: string[], called: boolean) {
    if (!ids.length) return;
    setMsg(null);
    setSaving((s) => new Set([...s, ...ids]));
    const { data, error: e } = await supabase()
      .from("convocation_players")
      .upsert(ids.map((player_id) => ({ convocation_id: c.id, player_id, called, updated_at: new Date().toISOString() })), { onConflict: "convocation_id,player_id" })
      .select("player_id, called");
    setSaving((s) => new Set([...s].filter((x) => !ids.includes(x))));
    if (e || !data || data.length !== ids.length) return setMsg({ ok: false, text: `No s’ha pogut desar: ${e?.message ?? "torna-ho a provar"}` });
    const done = new Map((data as { player_id: string; called: boolean }[]).map((x) => [x.player_id, x.called]));
    setRoster((r) => r && r.map((x) => (done.has(x.player_id) ? { ...x, called: done.get(x.player_id)! } : x)));
  }

  async function setDorsal(pid: string, raw: string) {
    const v = raw.trim() === "" ? null : Number(raw);
    if (v != null && (!Number.isInteger(v) || v < 0 || v > 99)) return setMsg({ ok: false, text: "El dorsal ha de ser un número del 0 al 99." });
    const sb = supabase();
    const { error: e } = v == null
      ? await sb.from("player_numbers").delete().eq("profile_id", pid)
      : await sb.from("player_numbers").upsert({ profile_id: pid, dorsal: v, updated_at: new Date().toISOString() }).select("profile_id").single();
    if (e) return setMsg({ ok: false, text: `No s’ha pogut desar el dorsal: ${e.message}` });
    await load();
  }

  async function publish(on: boolean) {
    setBusy(true);
    setMsg(null);
    const { data, error: e } = await supabase().from("convocations").update({ published: on }).eq("id", c.id).select(CONVO_COLS).maybeSingle();
    if (e || !data) {
      setBusy(false);
      return setMsg({ ok: false, text: `No s’ha pogut ${on ? "publicar" : "despublicar"}: ${e?.message ?? "torna-ho a provar"}` });
    }
    if (on) await notify(true);
    setBusy(false);
    onChanged();
  }

  async function notify(afterPublish = false) {
    setBusy(true);
    try {
      const { data: s } = await supabase().auth.getSession();
      const res = await fetch("/api/push/convo", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}` },
        body: JSON.stringify({ id: c.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
      setMsg({
        ok: true,
        text: `${afterPublish ? "Publicada! " : ""}Avís enviat a ${json.sent} ${json.sent === 1 ? "mòbil" : "mòbils"}. (Només el reben les jugadores que tenen els avisos activats.)`,
      });
    } catch (e) {
      setMsg({ ok: false, text: `${afterPublish ? "Publicada, però l’avís no s’ha pogut enviar" : "No s’ha pogut enviar l’avís"}: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Esborrar la convocatòria contra ${c.rival}? També s’esborra l’onze.`)) return;
    const { data, error: e } = await supabase().from("convocations").delete().eq("id", c.id).select("id");
    if (e || !data?.length) return setMsg({ ok: false, text: `No s’ha pogut esborrar: ${e?.message ?? "torna-ho a provar"}` });
    onDeleted();
  }

  if (error) return <p className="msg error">{error}</p>;
  if (!roster) return <Loading />;
  const calledN = roster.filter((r) => r.called).length;
  const own = roster.filter((r) => !r.guest); // les de l'equip (les afegides van a part)
  const guests = roster.filter((r) => r.guest);

  return (
    <>
      <section className="card">
        <div className="row between">
          <div className="team-inline" style={{ gap: 10 }}>
            <Crest name={c.rival} size={40} />
            <div>
            <b>{c.is_home ? `CE Europa – ${c.rival}` : `${c.rival} – CE Europa`}</b>
            <div className="muted small">{fmtDateSmart(c.match_date)}{c.kickoff ? ` · ${hhmm(c.kickoff)} h` : ""}</div>
            </div>
          </div>
          {c.published ? <span className="chip fet">Publicada</span> : <span className="chip pendent">Esborrany</span>}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          {!c.published ? (
            <button className="btn" disabled={busy} onClick={() => publish(true)}>{busy ? "Publicant…" : "📣 Publicar i avisar"}</button>
          ) : (
            <>
              <button className="btn small" disabled={busy} onClick={() => notify()}>📣 Tornar a avisar</button>
              <button className="btn small secondary" disabled={busy} onClick={() => publish(false)}>Despublicar</button>
            </>
          )}
          <button className="btn small secondary" onClick={() => setEditInfo((v) => !v)}>{editInfo ? "Tancar" : "Editar info"}</button>
          <button className="btn small secondary" onClick={remove}>Esborrar</button>
        </div>
        {c.published && <p className="muted small" style={{ marginBottom: 0 }}>Els canvis de la llista es veuen a l’instant a l’app de les jugadores.</p>}
        {c.published && calledN > 0 && (() => {
          const called = roster.filter((r) => r.called && !r.guest);
          const n = called.filter((r) => seen.has(r.player_id)).length;
          return (
            <div className="seen-bar" title="Convocades que ja l’han oberta a l’app">
              <span>👁 Vista per <b>{n}</b> de {called.length} convocades</span>
              <i><i style={{ width: `${called.length ? (n / called.length) * 100 : 0}%` }} /></i>
            </div>
          );
        })()}
        {msg && <p className={`msg ${msg.ok ? "ok" : "error"}`} role="status"><Ticked text={msg.text} /></p>}
      </section>

      {editInfo && (
        <ConvoForm
          c={c}
          onSaved={() => {
            setEditInfo(false);
            onChanged();
          }}
        />
      )}

      {/* A l'ordinador: la llista i l'onze l'un al costat de l'altre */}
      <div className="convo-split">
      <section className="card">
        <div className="row between">
          <h2 style={{ margin: 0 }}>Llista <span className="muted small">{calledN} de {roster.length}</span></h2>
          <button className="btn small secondary" onClick={() => setDorsals((v) => !v)}>{dorsals ? "Fet" : "Dorsals"}</button>
        </div>
        <div className="row" style={{ gap: 8, margin: "10px 0" }}>
          <button className="btn small" disabled={saving.size > 0} onClick={() => setCalled(own.filter((r) => !r.called).map((r) => r.player_id), true)}>Convocar totes</button>
          <button className="btn small secondary" disabled={saving.size > 0} onClick={() => setCalled(own.filter((r) => r.called).map((r) => r.player_id), false)}>Desconvocar totes</button>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>Toca una jugadora per convocar-la o desconvocar-la.</p>
        <ul className="convo-toggle">
          {[...own].sort((a, b) => a.display_name.localeCompare(b.display_name, "ca")).map((r) => (
            <li key={r.player_id}>
              {dorsals ? (
                <label className="dorsal-edit">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`Dorsal de ${r.display_name}`}
                    defaultValue={r.dorsal ?? ""}
                    maxLength={2}
                    onBlur={(e) => e.target.value !== String(r.dorsal ?? "") && setDorsal(r.player_id, e.target.value)}
                  />
                  <span>{r.display_name}</span>
                </label>
              ) : (
                <button
                  type="button"
                  className={r.called ? "on" : ""}
                  aria-pressed={r.called}
                  disabled={saving.has(r.player_id)}
                  onClick={() => setCalled([r.player_id], !r.called)}
                >
                  <b>{r.dorsal ?? "·"}</b>
                  <span>{r.display_name}</span>
                  {r.called && c.published && <em className={`seen${seen.has(r.player_id) ? " on" : ""}`} title={seen.has(r.player_id) ? "L’ha vista" : "Encara no l’ha oberta"} aria-label={seen.has(r.player_id) ? "L’ha vista" : "Encara no l’ha vista"}>👁</em>}
                  <i aria-hidden="true">{saving.has(r.player_id) ? "…" : r.called ? "✓" : ""}</i>
                </button>
              )}
            </li>
          ))}
        </ul>
        {dorsals && <p className="muted small">Escriu el dorsal i surt de la casella per desar-lo. Si el deixes buit, es fa servir el de la FCF.</p>}

        <GuestEditor convoId={c.id} guests={guests} onChanged={load} onMsg={setMsg} />
      </section>

      <LineupBoard c={c} roster={roster} />
      </div>

      <MinutesLive c={c} roster={roster} />

      <ConvoPosterButton c={c} roster={roster} />

      <section className="card no-print">
        <h2>Vista de les jugadores</h2>
        <ConvoSheet c={c} roster={roster} />
      </section>
    </>
  );
}
