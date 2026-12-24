"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/wellness";
import { isXmas } from "@/components/season";

/** Dies de festa al calendari (MM-DD → icona i nom). */
export const HOLIDAYS: Record<string, { icon: string; name: string }> = {
  "12-24": { icon: "✨", name: "Nit de Nadal" },
  "12-25": { icon: "🎄", name: "Nadal" },
  "12-26": { icon: "🎁", name: "Sant Esteve" },
  "12-31": { icon: "🥂", name: "Cap d’Any" },
  "01-01": { icon: "🎆", name: "Any Nou" },
  "01-06": { icon: "👑", name: "Reis" },
};

/** La felicitació es veu a l'inici de les jugadores del 24 al 26 de desembre. */
export const isCardDay = (today: string) => today.slice(5) >= "12-24" && today.slice(5) <= "12-26";

async function fetchMessage(): Promise<string> {
  const { data, error } = await supabase().from("team_settings").select("xmas_message").maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.xmas_message as string | null) ?? "";
}

/** Staff (del 8/12 a Reis): escriure la felicitació de Nadal que veuran les jugadores. */
export function XmasCardEditor({ today }: { today: string }) {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!isXmas(today)) return;
    fetchMessage().then((m) => { setText(m); setSaved(m); }, () => setText(null));
  }, [today]);
  if (!isXmas(today) || text === null) return null;
  async function save() {
    setBusy(true); setMsg(null);
    const body = (text ?? "").trim().slice(0, 20000);
    const { error } = await supabase().from("team_settings").update({ xmas_message: body || null, updated_at: new Date().toISOString() }).eq("id", true);
    setBusy(false);
    if (error) return setMsg({ ok: false, text: friendlyError(error.message) });
    setSaved(body);
    setMsg({ ok: true, text: body ? "Desada! Les jugadores la veuran a l’inici del 24 al 26 de desembre." : "Felicitació treta." });
  }
  return (
    <section className="card xmas-editor">
      <h2>🎄 Felicitació de Nadal</h2>
      <p className="muted" style={{ margin: "0 0 8px" }}>Les jugadores la trobaran a l’inici <b>del 24 al 26 de desembre</b>, dins d’un sobre que obren tocant-lo.</p>
      <textarea rows={Math.min(24, Math.max(8, text.split("\n").length + Math.ceil(text.length / 60)))} maxLength={20000} value={text} placeholder="Ex.: Gràcies per aquesta primera volta. Gaudiu de les festes amb la família i torneu amb les piles carregades!" onChange={(e) => setText(e.target.value)} />
      <div className="row between" style={{ marginTop: 8, gap: 8 }}>
        <small className="muted">{text.length.toLocaleString("ca-ES")} lletres · sense límit pràctic</small>
        <span className="row" style={{ gap: 8 }}>
          {text.trim() && <button type="button" className="btn ghost" onClick={() => setPreview(true)}>Veure-la</button>}
          <button type="button" className="btn" disabled={busy || text.trim() === saved} onClick={save}>{busy ? "Desant…" : "Desar"}</button>
        </span>
      </div>
      {msg && <p className={`msg ${msg.ok ? "ok" : "error"}`} role="status">{msg.text}</p>}
      {preview && <Letter text={text.trim()} onClose={() => setPreview(false)} />}
    </section>
  );
}

/** Jugadores (24-26/12): sobre tancat a l'inici; en tocar-lo s'obre la carta del cos tècnic. */
export function XmasCard({ today }: { today: string }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!isCardDay(today)) return;
    fetchMessage().then(setText, () => setText(""));
  }, [today]);
  if (!isCardDay(today) || !text) return null;
  return (
    <>
      <button type="button" className="xmas-envelope" onClick={() => setOpen(true)} aria-label="Obrir la felicitació de Nadal del cos tècnic">
        <span className="xe-flap" aria-hidden="true" />
        <span className="xe-seal" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/escut.png" alt="" width={34} height={34} />
        </span>
        <span className="xe-text">
          <b>Tens una carta! ✉️</b>
          <small>Felicitació de Nadal del cos tècnic · toca per obrir-la</small>
        </span>
      </button>
      {open && <Letter text={text} onClose={() => setOpen(false)} />}
    </>
  );
}

function Letter({ text, onClose }: { text: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="xmas-letter-bg" role="dialog" aria-modal="true" aria-label="Felicitació de Nadal" onClick={onClose}>
      <div className="xmas-letter" onClick={(e) => e.stopPropagation()}>
        <span className="xl-holly" aria-hidden="true">🎄</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="xl-crest" src="/escut.png" alt="" width={64} height={64} />
        <h2>Bon Nadal!</h2>
        <p className="xl-body">{text}</p>
        <p className="xl-sign">El cos tècnic · Juvenil C</p>
        <button type="button" className="btn" onClick={onClose}>Gràcies! 💙</button>
      </div>
    </div>,
    document.body,
  );
}

/** Focs artificials blau, daurat i blanc (canvas a tota la pantalla, uns 7 segons). */
export function Fireworks({ onDone }: { onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx || matchMedia("(prefers-reduced-motion: reduce)").matches) { done.current?.(); return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
    const COLORS = ["#f6d77a", "#ffffff", "#4c7dff", "#d4af37", "#9ec0ff"];
    type P = { x: number; y: number; vx: number; vy: number; life: number; c: string; trail: boolean };
    const parts: P[] = [];
    const rockets: { x: number; y: number; vy: number; ty: number; c: string }[] = [];
    let next = 0, raf = 0;
    const t0 = performance.now();
    let last = t0;
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const el = t - t0;
      if (el < 5600 && el >= next) {
        rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H + 10, vy: -(H * (0.9 + Math.random() * 0.35)), ty: H * (0.15 + Math.random() * 0.3), c: COLORS[Math.floor(Math.random() * COLORS.length)] });
        next = el + 350 + Math.random() * 450;
      }
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,.22)";
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy * dt; r.vy *= 0.985;
        ctx.fillStyle = "#ffe9b0";
        ctx.beginPath(); ctx.arc(r.x, r.y, 2, 0, 7); ctx.fill();
        if (r.y <= r.ty) {
          rockets.splice(i, 1);
          const n = 70 + Math.floor(Math.random() * 40), sp = 120 + Math.random() * 90;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2, s = sp * (0.6 + Math.random() * 0.5);
            parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, c: Math.random() < 0.2 ? "#ffffff" : r.c, trail: Math.random() < 0.5 });
          }
        }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.vy += 70 * dt; p.vx *= 0.98; p.vy *= 0.98;
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * (p.trail ? 0.55 : 0.75);
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        ctx.globalAlpha = Math.min(1, p.life * 1.4) * (0.75 + Math.random() * 0.25);
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.8, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (el > 5600 && !rockets.length && !parts.length) { done.current?.(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(<canvas ref={ref} className="fireworks" aria-hidden="true" />, document.body);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Cap d'Any: compte enrere fins a les 00:00 (hora de Barcelona), el número de l'any que gira i focs quan arriba.
 *  L'1 de gener, l'any gira en obrir l'app i hi ha focs (un cop). Els dos dies, el brindis de l'equip. */
export function NewYear({ today }: { today: string }) {
  const md = today.slice(5);
  const [left, setLeft] = useState<number | null>(null);
  const [fire, setFire] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const year = Number(today.slice(0, 4)) + (md === "12-31" ? 1 : 0);
  useEffect(() => {
    if (md !== "01-01") return;
    const f = setTimeout(() => setFlipped(true), 900);
    let t: ReturnType<typeof setTimeout> | undefined;
    const key = `anynou:${today.slice(0, 4)}`;
    let seen = false;
    try { seen = !!localStorage.getItem(key); } catch { /* sense emmagatzematge */ }
    if (!seen) t = setTimeout(() => {
      try { localStorage.setItem(key, "1"); } catch { /* res */ }
      setFire(true);
    }, 700);
    return () => { clearTimeout(f); if (t) clearTimeout(t); };
  }, [md, today]);
  useEffect(() => {
    if (md !== "12-31") return;
    // Segons que falten fins a mitjanit a Barcelona
    const secsLeft = () => {
      const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
      const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
      return 86400 - (g("hour") * 3600 + g("minute") * 60 + g("second"));
    };
    let fired = false, prev = Infinity;
    const step = () => {
      const s = secsLeft();
      // Passada la mitjanit, el dia canvia i secsLeft torna a 86400: és Any Nou (només si ho estàvem comptant)
      const midnight = s > prev + 60 && prev < 120;
      prev = s;
      if (midnight && !fired) { fired = true; setLeft(0); setFire(true); setFlipped(true); try { localStorage.setItem(`anynou:${year}`, "1"); } catch { /* res */ } return; }
      if (!fired) setLeft(s);
    };
    const t = setTimeout(step, 0);
    const id = setInterval(step, 1000);
    return () => { clearTimeout(t); clearInterval(id); };
  }, [md, today, year]);
  if (md !== "12-31" && md !== "01-01") return null;
  return (
    <>
      {fire && <Fireworks onDone={() => setFire(false)} />}
      <YearFlip from={year - 1} to={year} go={flipped} />
      {md === "12-31" && left !== null && (
        <span className="ny-count" role="timer" aria-live="off">
          {left > 0 ? (
            <>
              <small>Falten per al {year}</small>
              <b>{pad(Math.floor(left / 3600))}<i>:</i>{pad(Math.floor((left % 3600) / 60))}<i>:</i>{pad(left % 60)}</b>
            </>
          ) : <b>Bon any {year}! 🎆</b>}
        </span>
      )}
      <NyToast />
    </>
  );
}

/** L'any com un marcador antic: les xifres que canvien giren (2026 → 2027). */
export function YearFlip({ from, to, go }: { from: number; to: number; go: boolean }) {
  const a = String(from), b = String(to);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  return (
    <span className={`ny-year${go ? " go" : ""}`} role="img" aria-label={`Any ${go ? b : a}`}>
      {b.slice(0, i).split("").map((c, k) => <span key={`s${k}`} className="ny-cell"><b>{c}</b></span>)}
      {b.slice(i).split("").map((c, k) => (
        <span key={`f${k}`} className="ny-cell ny-flip"><b className="o">{a[i + k] ?? ""}</b><b className="n">{c}</b></span>
      ))}
    </span>
  );
}

type ToastState = { year: number; total: number; done: number; mine: boolean; names: string[] };

/** Brindis de l'equip: cadascú brinda un cop i es veu quants ho han fet (l'1 de gener, també qui). */
function NyToast() {
  const [st, setSt] = useState<ToastState | null>(null);
  const [busy, setBusy] = useState(false);
  const [clink, setClink] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc("ny_toast_state");
    if (!error && data) setSt(data as ToastState);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    const id = setInterval(load, 30_000);
    return () => { clearTimeout(t); clearInterval(id); };
  }, [load]);
  async function toast() {
    setBusy(true); setErr(null);
    const { error } = await supabase().rpc("ny_toast");
    setBusy(false);
    if (error) { setErr(friendlyError(error.message)); return; }
    setClink(true);
    try { navigator.vibrate?.([30, 60, 30]); } catch { /* res */ }
    setTimeout(() => setClink(false), 1600);
    void load();
  }
  if (!st) return null;
  const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
  return (
    <div className="ny-toast">
      {st.mine ? <span className="nt-done">🥂 Ja has brindat pel {st.year}!</span>
        : <button type="button" className="nt-btn" onClick={toast} disabled={busy}>{busy ? "Brindant…" : "🥂 Brindar amb l’equip"}</button>}
      <span className="nt-count"><b>{st.done}</b> de {st.total} ja han brindat</span>
      <span className="nt-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
      {st.names.length > 0 && <p className="nt-names">Han brindat: {st.names.join(", ")}</p>}
      {err && <p className="nt-err" role="alert">{err}</p>}
      {clink && <span className="nt-clink" aria-hidden="true"><i>🥂</i></span>}
    </div>
  );
}

/* ===================================================================== ENEMIC INVISIBLE (amic invisible) */

type SantaInfo = { note: string; drawnAt: string | null };
async function fetchSanta(): Promise<SantaInfo> {
  const { data, error } = await supabase().from("team_settings").select("santa_note, santa_drawn_at").maybeSingle();
  if (error) throw new Error(error.message);
  return { note: (data?.santa_note as string | null) ?? "", drawnAt: (data?.santa_drawn_at as string | null) ?? null };
}
const fmtDrawn = (iso: string) => new Intl.DateTimeFormat("ca-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

type Person = { id: string; role: "coach" | "player"; display_name: string };

/** Staff: qui hi entra, normes (pressupost, dia de l'intercanvi) i sorteig. El staff mai veu qui toca a qui. */
export function SantaAdmin({ today }: { today: string }) {
  const [info, setInfo] = useState<SantaInfo | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [out, setOut] = useState<Set<string>>(new Set());
  const [showPeople, setShowPeople] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!isXmas(today)) return;
    const sb = supabase();
    fetchSanta().then((x) => { setInfo(x); setNote(x.note); }, () => setInfo(null));
    sb.rpc("secret_santa_count").then(({ data }) => setCount((data as number | null) ?? 0));
    sb.from("profiles").select("id, role, display_name").in("role", ["coach", "player"]).order("role").order("display_name").then(({ data }) => setPeople((data as Person[] | null) ?? []));
    sb.from("secret_santa_out").select("profile_id").then(({ data }) => setOut(new Set(((data as { profile_id: string }[] | null) ?? []).map((r) => r.profile_id))));
  }, [today]);
  if (!isXmas(today) || !info) return null;
  const inCount = people.filter((p) => !out.has(p.id)).length;
  async function toggle(id: string) {
    const sb = supabase();
    const was = out.has(id);
    const next = new Set(out);
    if (was) next.delete(id); else next.add(id);
    setOut(next);
    const { error } = was ? await sb.from("secret_santa_out").delete().eq("profile_id", id) : await sb.from("secret_santa_out").insert({ profile_id: id });
    if (error) { setOut(out); setMsg({ ok: false, text: friendlyError(error.message) }); }
    else if (info?.drawnAt) setMsg({ ok: true, text: "Canvi desat. Perquè compti, torna a fer el sorteig." });
  }
  async function saveNote() {
    setBusy(true); setMsg(null);
    const body = note.trim().slice(0, 200);
    const { error } = await supabase().from("team_settings").update({ santa_note: body || null, updated_at: new Date().toISOString() }).eq("id", true);
    setBusy(false);
    if (error) return setMsg({ ok: false, text: friendlyError(error.message) });
    setInfo((i) => i && { ...i, note: body });
    setMsg({ ok: true, text: "Normes desades. Tothom les veu amb el seu enemic invisible." });
  }
  async function draw() {
    if (info?.drawnAt && !window.confirm("Ja s’ha fet el sorteig. Si el tornes a fer, a TOTHOM li canviarà a qui fa el regal. Segur?")) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase().rpc("secret_santa_draw");
    setBusy(false);
    if (error) return setMsg({ ok: false, text: friendlyError(error.message) });
    setCount(data as number);
    setInfo((i) => i && { ...i, drawnAt: new Date().toISOString() });
    setMsg({ ok: true, text: `Sorteig fet amb ${data} persones! 😈 Cadascú ja ho pot descobrir a l’inici de l’app (tu també).` });
  }
  return (
    <section className="card santa-admin">
      <h2>😈 Enemic invisible</h2>
      <p className="muted" style={{ margin: "0 0 8px" }}>
        L’app fa el sorteig entre les jugadores i el staff. Cadascú només veu a qui fa el regal: <b>ningú més ho sap, ni el staff</b>.
      </p>
      <button type="button" className="santa-who" aria-expanded={showPeople} onClick={() => setShowPeople((v) => !v)}>
        <span>👥 Hi entren <b>{inCount}</b> de {people.length}{out.size ? ` · ${out.size} fora` : ""}</span>
        <span aria-hidden="true">{showPeople ? "▴" : "▾"}</span>
      </button>
      {showPeople && (
        <ul className="santa-people">
          {people.map((p) => (
            <li key={p.id}>
              <label>
                <input type="checkbox" checked={!out.has(p.id)} onChange={() => toggle(p.id)} />
                <span>{p.display_name}</span>
                {p.role === "coach" && <small>staff</small>}
              </label>
            </li>
          ))}
        </ul>
      )}
      <label className="santa-label" htmlFor="santa-note">Normes (pressupost, dia de l’intercanvi…)</label>
      <div className="row" style={{ gap: 8 }}>
        <input id="santa-note" maxLength={200} value={note} placeholder="Ex.: Màxim 10 €. Ens els donem el dimarts 22 després de l’entreno." onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn ghost" disabled={busy || note.trim() === info.note} onClick={saveNote}>Desar</button>
      </div>
      <div className="santa-state">
        {info.drawnAt ? <span>✅ Sorteig fet el {fmtDrawn(info.drawnAt)}{count ? ` · ${count} persones` : ""}</span> : <span>Encara no s’ha fet el sorteig.</span>}
        <button type="button" className={`btn${info.drawnAt ? " ghost" : ""}`} disabled={busy} onClick={draw}>{busy ? "Sortejant…" : info.drawnAt ? "Tornar a sortejar" : "🎲 Fer el sorteig"}</button>
      </div>
      {msg && <p className={`msg ${msg.ok ? "ok" : "error"}`} role="status">{msg.text}</p>}
    </section>
  );
}

/** Jugadores i staff: «rasca i descobreix» a qui fa el regal. Després, el nom queda amagat i es veu uns segons tocant «Mostrar». */
export function SantaCard({ today }: { today: string }) {
  const [info, setInfo] = useState<SantaInfo | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [scratched, setScratched] = useState(false);
  const [peek, setPeek] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  const key = info?.drawnAt ? `santa:${info.drawnAt}` : "";
  useEffect(() => {
    if (!isXmas(today)) return;
    fetchSanta().then(async (x) => {
      if (!x.drawnAt) return;
      const { data } = await supabase().rpc("secret_santa_mine");
      if (!data) return;
      setWho(data as string);
      setInfo(x);
      try { if (localStorage.getItem(`santa:${x.drawnAt}`)) setScratched(true); } catch { /* res */ }
    }, () => {});
  }, [today]);
  // Capa daurada per rascar
  useEffect(() => {
    const c = cv.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || scratched || !who) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = c.getBoundingClientRect();
    c.width = r.width * dpr; c.height = r.height * dpr; ctx.scale(dpr, dpr);
    const g = ctx.createLinearGradient(0, 0, r.width, r.height);
    g.addColorStop(0, "#b8892a"); g.addColorStop(.35, "#f6dc8a"); g.addColorStop(.55, "#d4a640"); g.addColorStop(.8, "#f1d27a"); g.addColorStop(1, "#a97b22");
    ctx.fillStyle = g; ctx.fillRect(0, 0, r.width, r.height);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * .25})`; ctx.fillRect(Math.random() * r.width, Math.random() * r.height, 1.5, 1.5); }
    ctx.fillStyle = "rgba(80,50,5,.75)"; ctx.font = "600 15px var(--font-body), system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("✨ Rasca aquí amb el dit ✨", r.width / 2, r.height / 2);
    ctx.globalCompositeOperation = "destination-out";
    let down = false, last: { x: number; y: number } | null = null, moves = 0;
    const pos = (e: PointerEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const scratch = (p: { x: number; y: number }) => {
      ctx.lineWidth = 34; ctx.lineCap = "round"; ctx.beginPath();
      ctx.moveTo((last ?? p).x, (last ?? p).y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p;
      if (++moves % 12 === 0) {
        // Quan ja s'ha rascat més de la meitat, es destapa tot
        const px = ctx.getImageData(0, 0, c.width, c.height).data;
        let clear = 0;
        for (let i = 3; i < px.length; i += 64) if (px[i] === 0) clear++;
        if (clear / (px.length / 64) > 0.5) done();
      }
    };
    const done = () => {
      setScratched(true);
      setPeek(true);
      try { localStorage.setItem(key, "1"); } catch { /* res */ }
      try { navigator.vibrate?.(30); } catch { /* res */ }
    };
    const onDown = (e: PointerEvent) => { down = true; last = null; c.setPointerCapture(e.pointerId); scratch(pos(e)); };
    const onMove = (e: PointerEvent) => { if (down) scratch(pos(e)); };
    const onUp = () => { down = false; last = null; };
    c.addEventListener("pointerdown", onDown); c.addEventListener("pointermove", onMove); c.addEventListener("pointerup", onUp); c.addEventListener("pointercancel", onUp);
    return () => { c.removeEventListener("pointerdown", onDown); c.removeEventListener("pointermove", onMove); c.removeEventListener("pointerup", onUp); c.removeEventListener("pointercancel", onUp); };
  }, [who, scratched, key]);
  useEffect(() => {
    if (!peek) return;
    const t = setTimeout(() => setPeek(false), 8000);
    return () => clearTimeout(t);
  }, [peek]);
  if (!isXmas(today) || !info || !who) return null;
  const shown = !scratched || peek;
  return (
    <section className="santa-card">
      <span className="sc-ribbon" aria-hidden="true" />
      <div className="sc-head">
        <span className="sc-gift" aria-hidden="true">😈</span>
        <div>
          <b>Enemic invisible</b>
          <small>{scratched ? "És secret: no ho diguis a ningú! 🤫" : "Descobreix a qui fas el regal"}</small>
        </div>
      </div>
      <div className={`sc-ticket${scratched ? " done" : ""}`}>
        <span className="sc-to">Fas el regal a…</span>
        <span className={`sc-name${shown ? "" : " hidden"}`}>{shown ? who : "••••••"}</span>
        {!scratched && <canvas ref={cv} className="sc-scratch" aria-label="Rasca per descobrir el nom" />}
      </div>
      {scratched && (
        <button type="button" className="linkbtn" onClick={() => setPeek((p) => !p)}>{peek ? "🙈 Amagar" : "👀 Mostrar uns segons"}</button>
      )}
      {info.note && <p className="sc-note">📌 {info.note}</p>}
    </section>
  );
}

/** Barret de Pare Noel (per posar sobre l'escut). */
export function SantaHat({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 80 64" aria-hidden="true">
      <defs>
        <linearGradient id="hat-red-c" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e8414b" /><stop offset=".55" stopColor="#c41a27" /><stop offset="1" stopColor="#7d0d16" />
        </linearGradient>
        <radialGradient id="hat-fur-c" cx=".4" cy=".35" r=".75">
          <stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#f1f3f7" /><stop offset="1" stopColor="#c9cfdb" />
        </radialGradient>
      </defs>
      <path d="M10 48 C 14 26, 30 6, 54 8 C 66 9, 72 18, 70 30 C 66 24, 58 22, 52 27 C 56 34, 60 42, 62 48 Z" fill="url(#hat-red-c)" />
      <path d="M52 27 C 56 34, 60 42, 62 48 L 54 48 C 52 40, 50 33, 52 27 Z" fill="#5e0a10" opacity=".35" />
      {[6, 13, 20, 27, 34, 41, 48, 55, 62].map((x, k) => <circle key={x} cx={x + 3} cy={49 + (k % 2 ? 1.5 : -1)} r={6.2} fill="url(#hat-fur-c)" />)}
      {[[66, 30], [72, 33], [69, 37], [64, 35], [70, 28]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={4.2} fill="url(#hat-fur-c)" />)}
    </svg>
  );
}

/** Nevada forta durant uns segons (en sacsejar el mòbil o tocant l'etiqueta de Nadal). */
export const blizzard = () => window.dispatchEvent(new Event("xmas-blizzard"));
