"use client";

import { Crest } from "@/components/crest";
import { useEffect, useRef, useState } from "react";
import { FORMATION_NAMES, FORMATIONS, hhmm, kitOf, type Convocation, type RosterRow } from "@/lib/convo";
import { escapulada } from "@/lib/fonts";
import { deliverPdf, sheetPdf } from "@/lib/plan-pdf";
import { canShareFile, safeName } from "@/lib/share-file";
import { supabase } from "@/lib/supabase";
import { fmtDate } from "@/lib/wellness";
import { Loading } from "@/components/loading";
import { Ticked } from "@/components/feel";

type Kit = "home" | "away" | "third";
type Lineup = { formation: string; slots: Record<string, string>; kit: Kit };

const KIT_IMG: Record<Kit | "gk", string> = { home: "/kits/home.webp", away: "/kits/away.webp", third: "/kits/third.webp", gk: "/kits/gk.webp" };
const KIT_NUM: Record<Kit, string> = { home: "1a", away: "2a", third: "3a" };

// Posició dins del camp amb marge perquè cap samarreta ni nom en surti.
const px = (x: number) => 9 + x * 0.82;
const py = (y: number) => 92 - y * 0.95;

/**
 * Amplada màxima (en % de l'amplada del camp) de l'etiqueta d'una jugadora perquè no toqui la
 * de cap altra que estigui a la mateixa alçada.
 */
function labelRoom(spots: { x: number; y: number }[], i: number): number {
  let room = 34;
  spots.forEach((o, j) => {
    if (j !== i && Math.abs(o.y - spots[i].y) < 7) room = Math.min(room, Math.abs(px(o.x) - px(spots[i].x)) - 1.5);
  });
  return room;
}

// Amplada aproximada d'una etiqueta (lletra Escapulada a 3.1% de l'amplada del camp).
const labelWidth = (text: string) => (text.length + 1) * 1.5 + 3;

/** Nom sencer si hi cap; si no, només el nom (sense el cognom). */
function fitName(name: string, dorsal: number | null, room: number): string {
  const pre = dorsal == null ? "· " : `${dorsal} `;
  return labelWidth(pre + name) <= room ? name : name.trim().split(/\s+/)[0];
}

/**
 * Pissarra de l'onze inicial (NOMÉS staff): camp vist de dalt, tots els sistemes i les
 * jugadores amb la samarreta oficial, el dorsal i el nom. Es posen tocant la posició i triant
 * la jugadora. Vista fixa perquè es llegeixin bé tots els noms. Tipografia Escapulada.
 */
export function LineupBoard({ c, roster }: { c: Convocation; roster: RosterRow[] }) {
  const [lineup, setLineup] = useState<Lineup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const defaultKit = kitOf(c.kit) ?? "home"; // si encara no hi ha onze, l'equipació de la convocatòria
  useEffect(() => {
    let alive = true;
    supabase()
      .from("convocation_lineups")
      .select("formation, slots, kit")
      .eq("convocation_id", c.id)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!alive) return;
        if (e) return setError(e.message);
        setLineup((data as Lineup | null) ?? { formation: "4-4-2", slots: {}, kit: defaultKit });
      });
    return () => {
      alive = false;
    };
  }, [c.id, defaultKit]);

  const called = roster.filter((r) => r.called);
  const byId = new Map(roster.map((r) => [r.player_id, r]));

  if (error) return <p className="msg error">{error}</p>;
  if (!lineup) return <Loading lines={2} />;

  // Només compten les jugadores que encara estan convocades.
  const slots: Record<string, string> = Object.fromEntries(
    Object.entries(lineup.slots).filter(([, pid]) => byId.get(pid)?.called),
  );
  const spots = FORMATIONS[lineup.formation] ?? FORMATIONS["4-4-2"];
  const inXI = new Set(Object.values(slots));
  const bench = called.filter((r) => !inXI.has(r.player_id)).sort((a, b) => (a.dorsal ?? 999) - (b.dorsal ?? 999));

  /** Desa al servidor i, només si ho confirma, actualitza la pissarra. */
  async function save(next: Partial<Lineup>) {
    const full = { formation: lineup!.formation, slots, kit: lineup!.kit, ...next };
    setStatus({ ok: true, text: "Desant…" });
    const { data, error: e } = await supabase()
      .from("convocation_lineups")
      .upsert({ convocation_id: c.id, ...full, updated_at: new Date().toISOString() })
      .select("formation, slots, kit")
      .maybeSingle();
    if (e || !data) return setStatus({ ok: false, text: `No s'ha pogut desar: ${e?.message ?? "torna-ho a provar"}` });
    setLineup(data as Lineup);
    setStatus({ ok: true, text: "Desat ✓" });
  }

  function place(slot: number, pid: string | null) {
    const next = { ...slots };
    const from = Object.keys(next).find((k) => next[k] === pid);
    const prev = next[String(slot)];
    if (pid) {
      // Si ja era en una altra posició, s'intercanvien.
      if (from != null) {
        if (prev) next[from] = prev;
        else delete next[from];
      }
      next[String(slot)] = pid;
    } else delete next[String(slot)];
    setPicking(null);
    save({ slots: next });
  }

  function autoFill() {
    const next = { ...slots };
    const free = [...bench];
    spots.forEach((_, i) => {
      if (!next[String(i)] && free.length) next[String(i)] = free.shift()!.player_id;
    });
    save({ slots: next });
  }

  const pickedSpot = picking != null ? spots[picking] : null;

  // Imprimir: es fa el PDF al mateix dispositiu (imprimir des del navegador no funciona a l'app instal·lada a l'iPhone)
  async function makePdf() {
    if (!sheet.current) return;
    setPdfBusy(true); setPdf(null);
    try {
      const file = await sheetPdf(sheet.current, `${safeName(`Onze ${c.is_home ? `CE Europa - ${c.rival}` : `${c.rival} - CE Europa`} ${c.match_date}`)}.pdf`);
      // Al mòbil cal un segon toc per obrir el menú de compartir (des d'allà es pot imprimir)
      if (canShareFile(file)) setPdf(file);
      else await deliverPdf(file);
    } catch (e) {
      setStatus({ ok: false, text: `No s'ha pogut fer el PDF: ${e instanceof Error ? e.message : e}` });
    } finally { setPdfBusy(false); }
  }

  return (
    <section className={`card lineup ${escapulada.variable}`}>
      <div className="row between no-print">
        <h2 style={{ margin: 0 }}>Onze inicial</h2>
        <span className="chip">Només staff</span>
      </div>

      <div className="formations no-print" role="group" aria-label="Sistema de joc">
        {FORMATION_NAMES.map((f) => (
          <button key={f} type="button" aria-pressed={lineup.formation === f} onClick={() => lineup.formation !== f && save({ formation: f })}>
            {f}
          </button>
        ))}
      </div>

      <div className="kit-pick no-print" role="group" aria-label="Equipació">
        {(["home", "away", "third"] as Kit[]).map((k) => (
          <button key={k} type="button" aria-pressed={lineup.kit === k} onClick={() => lineup.kit !== k && save({ kit: k })}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={KIT_IMG[k]} alt="" width={26} height={32} />
            {KIT_NUM[k]} equipació
          </button>
        ))}
      </div>

      <div className="row no-print" style={{ gap: 8, margin: "8px 0" }}>
        <button className="btn small" disabled={bench.length === 0 || Object.keys(slots).length >= 11} onClick={autoFill}>Omplir els buits</button>
        <button className="btn small secondary" disabled={Object.keys(slots).length === 0} onClick={() => save({ slots: {} })}>Buidar</button>
        <button className="btn small secondary" disabled={pdfBusy} onClick={makePdf}>{pdfBusy ? "Fent el PDF…" : "🖨 Imprimir (PDF)"}</button>
        {pdf && <button className="btn small" onClick={() => deliverPdf(pdf).then(() => setPdf(null))}>📤 Obrir el PDF</button>}
      </div>
      {status && <p className={`small ${status.ok ? "muted" : "msg error"} no-print`} role="status" style={{ margin: "0 0 6px" }}><Ticked text={status.text} /></p>}

      <LineupSheet ref={sheet} c={c} formation={lineup.formation} kit={lineup.kit} spots={spots} slots={slots} byId={byId}
        bench={bench} noneCalled={called.length === 0} picking={picking} onPick={setPicking} />

      {picking != null && pickedSpot && (
        <div className="picker-backdrop no-print" onClick={() => setPicking(null)}>
          <div className={`picker ${escapulada.variable}`} role="dialog" aria-label={`Triar jugadora per a ${pickedSpot.label}`} onClick={(e) => e.stopPropagation()}>
            <div className="row between">
              <b>Posició: {pickedSpot.label}</b>
              <button className="btn small secondary" onClick={() => setPicking(null)}>Tancar</button>
            </div>
            {called.length === 0 && <p className="muted">No hi ha cap jugadora convocada.</p>}
            <ul>
              {[...called].sort((a, b) => (a.dorsal ?? 999) - (b.dorsal ?? 999)).map((r) => {
                const at = Object.keys(slots).find((k) => slots[k] === r.player_id);
                return (
                  <li key={r.player_id}>
                    <button type="button" className={`pick esc${slots[String(picking)] === r.player_id ? " current" : ""}`} onClick={() => place(picking, r.player_id)}>
                      <b>{r.dorsal ?? "·"}</b> {r.display_name}
                      {at != null && <small> · {spots[Number(at)]?.label ?? "onze"}</small>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {slots[String(picking)] && (
              <button className="btn small secondary block" onClick={() => place(picking, null)}>Treure d&apos;aquesta posició</button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

type SheetProps = {
  ref?: React.Ref<HTMLDivElement>; c: Convocation; formation: string; kit: Kit; spots: { x: number; y: number; label: string }[];
  slots: Record<string, string>; byId: Map<string, RosterRow>; bench: RosterRow[]; noneCalled: boolean;
  picking: number | null; onPick: (i: number) => void;
};

/** El full de l'onze (el que es veu a la pissarra i el que surt al PDF per penjar al vestidor). */
export function LineupSheet({ ref, c, formation, kit, spots, slots, byId, bench, noneCalled, picking, onPick }: SheetProps) {
  const lineup = { formation, kit };
  return (
    <div className="print-lineup" ref={ref}>
      <div className="print-head">
        {/* Capçalera del full (només al PDF i en imprimir) */}
        <div className="ph-band esc">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/escut.png" alt="" width={64} height={64} />
          <div className="ph-titles">
            <span className="ph-k">CE Europa · Juvenil C{c.competition ? ` · ${c.competition}` : ""}</span>
            <b>Onze inicial</b>
          </div>
          <span className="ph-sys"><small>Sistema</small>{lineup.formation}</span>
        </div>
        <div className="ph-match">
          <Crest name={c.is_home ? "CE Europa" : c.rival} size={58} />
          <div>
            <b className="esc">{c.is_home ? `CE Europa – ${c.rival}` : `${c.rival} – CE Europa`}</b>
            <span className="ph-date">{fmtDate(c.match_date)}</span>
            <span className="ph-full">
              {fmtDate(c.match_date)}{c.kickoff ? ` · ${hhmm(c.kickoff)} h` : ""}{c.meet_time ? ` · Quedada ${hhmm(c.meet_time)} h` : ""}
              {c.venue ? ` · ${c.venue}` : ""} · {KIT_NUM[lineup.kit] ?? "1a"} equipació
            </span>
          </div>
          <Crest name={c.is_home ? c.rival : "CE Europa"} size={58} />
        </div>
      </div>

      <div className="stadium">
        <div className="pitch">
          <svg className="pitch-lines" viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true">
            <g fill="none" stroke="rgba(255,255,255,.9)" strokeWidth=".45">
              <rect x="1" y="1" width="66" height="103" />
              <line x1="1" y1="52.5" x2="67" y2="52.5" />
              <circle cx="34" cy="52.5" r="9.15" />
              <rect x="13.84" y="1" width="40.32" height="16.5" />
              <rect x="24.84" y="1" width="18.32" height="5.5" />
              <rect x="13.84" y="87.5" width="40.32" height="16.5" />
              <rect x="24.84" y="98.5" width="18.32" height="5.5" />
              <rect x="30.34" y="-.6" width="7.32" height="1.6" />
              <rect x="30.34" y="104" width="7.32" height="1.6" />
              <path d="M26.7 17.5 A9.15 9.15 0 0 0 41.3 17.5" />
              <path d="M26.7 87.5 A9.15 9.15 0 0 1 41.3 87.5" />
              <path d="M1 3 A2 2 0 0 0 3 1 M65 1 A2 2 0 0 0 67 3 M1 102 A2 2 0 0 1 3 104 M65 104 A2 2 0 0 1 67 102" />
            </g>
            <g fill="rgba(255,255,255,.9)">
              <circle cx="34" cy="52.5" r=".6" /><circle cx="34" cy="12" r=".5" /><circle cx="34" cy="93" r=".5" />
            </g>
          </svg>

          {spots.map((s, i) => {
            const p = slots[String(i)] ? byId.get(slots[String(i)]) : undefined;
            const img = i === 0 ? KIT_IMG.gk : KIT_IMG[lineup.kit];
            return (
              <button
                key={i}
                type="button"
                className={`pl${p ? " filled" : ""}${picking === i ? " picking" : ""}`}
                style={{ left: `${px(s.x)}%`, top: `${py(s.y)}%` }}
                onClick={() => onPick(i)}
                aria-label={p ? `${s.label}: ${p.display_name}. Canviar` : `${s.label}: posar jugadora`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="pl-shirt" src={img} alt="" draggable={false} />
                <span className="pl-label esc">
                  {p ? (
                    <>
                      <b>{p.dorsal ?? "·"}</b> {fitName(p.display_name, p.dorsal, labelRoom(spots, i))}
                    </>
                  ) : (
                    <>+ {s.label}</>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <p className="stadium-hint no-print">Toca una samarreta o un cercle per posar-hi una jugadora</p>
      </div>

      <div className="sheet-side">
        {/* Només al full imprès: el que han de saber d'un cop d'ull des del banc del vestidor */}
        <div className="side-info esc">
          {c.kickoff && <div><small>Partit</small><b>{hhmm(c.kickoff)}</b></div>}
          {c.meet_time && <div><small>Quedada</small><b>{hhmm(c.meet_time)}</b></div>}
          {c.venue && <div className="si-venue"><small>Camp</small><b>{c.venue}</b></div>}
          <div className="si-kit">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={KIT_IMG[lineup.kit]} alt="" width={34} height={42} />
            <span><small>Equipació</small><b>{KIT_NUM[lineup.kit] ?? "1a"}</b></span>
          </div>
        </div>
        <div className="bench">
          <h3 className="esc">Suplents <span>{bench.length}</span></h3>
          {bench.length === 0 ? (
            <p className="muted small">{noneCalled ? "Primer convoca les jugadores." : "Totes les convocades són a l'onze."}</p>
          ) : (
            <ul>
              {bench.map((r) => (
                <li key={r.player_id} className="esc"><b>{r.dorsal ?? "·"}</b> {r.display_name}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="print-foot esc"><span>Força Europa</span><i aria-hidden="true" /><span>Juvenil C · {c.is_home ? "A casa" : "A fora"}</span></div>
    </div>
  );
}
