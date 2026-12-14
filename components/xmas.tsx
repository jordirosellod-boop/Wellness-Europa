"use client";

import { useEffect, useRef, useState } from "react";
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
    const body = (text ?? "").trim().slice(0, 600);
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
      <textarea rows={4} maxLength={600} value={text} placeholder="Ex.: Gràcies per aquesta primera volta. Gaudiu de les festes amb la família i torneu amb les piles carregades!" onChange={(e) => setText(e.target.value)} />
      <div className="row between" style={{ marginTop: 8, gap: 8 }}>
        <small className="muted">{text.length}/600</small>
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

/** Cap d'Any: compte enrere fins a les 00:00 (hora de Barcelona) i focs quan arriba. L'1 de gener, focs en obrir l'app (un cop). */
export function NewYear({ today }: { today: string }) {
  const md = today.slice(5);
  const [left, setLeft] = useState<number | null>(null);
  const [fire, setFire] = useState(false);
  const year = Number(today.slice(0, 4)) + (md === "12-31" ? 1 : 0);
  useEffect(() => {
    if (md === "01-01") {
      const key = `anynou:${today.slice(0, 4)}`;
      try { if (localStorage.getItem(key)) return; } catch { /* sense emmagatzematge */ }
      const t = setTimeout(() => {
        try { localStorage.setItem(key, "1"); } catch { /* res */ }
        setFire(true);
      }, 700);
      return () => clearTimeout(t);
    }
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
      if (midnight && !fired) { fired = true; setLeft(0); setFire(true); try { localStorage.setItem(`anynou:${year}`, "1"); } catch { /* res */ } return; }
      setLeft(s);
    };
    const t = setTimeout(step, 0);
    const id = setInterval(step, 1000);
    return () => { clearTimeout(t); clearInterval(id); };
  }, [md, today, year]);
  if (md !== "12-31" && md !== "01-01") return null;
  return (
    <>
      {fire && <Fireworks onDone={() => setFire(false)} />}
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
    </>
  );
}
