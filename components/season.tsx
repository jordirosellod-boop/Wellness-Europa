"use client";

import { useEffect, useRef, useState } from "react";
import { Confetti } from "@/components/matchday";
import { NewYear, blizzard } from "@/components/xmas";

type Season = { key: string; label: string; fx: "snow" | "petals" | "leaves" | "confetti" };

/** Detalls de temporada segons el dia (AAAA-MM-DD, hora de Barcelona). */
export function seasonOf(today: string): Season | null {
  const md = today.slice(5);
  if (md === "01-01") return { key: "anynou", label: "Bon any nou! 🎆", fx: "snow" };
  if (isXmas(today)) return { key: "nadal", label: xmasLabel(md), fx: "snow" };
  if (md === "04-23") return { key: "santjordi", label: "Feliç Sant Jordi! 🌹", fx: "petals" };
  if (md === "10-31" || md === "11-01") return { key: "castanyada", label: "Bona Castanyada! 🌰", fx: "leaves" };
  if (md >= "06-15" && md <= "07-15") return { key: "final", label: "Gràcies per la temporada! 💙", fx: "confetti" };
  return null;
}

/** Temporada de Nadal: del 8 de desembre (la Puríssima) a Reis. */
export function isXmas(today: string): boolean {
  const md = today.slice(5);
  return md >= "12-08" || md <= "01-06";
}

function xmasLabel(md: string): string {
  if (md === "12-24") return "Bona Nit de Nadal! ✨";
  if (md === "12-25") return "Bon Nadal! 🎄";
  if (md === "12-26") return "Bon Sant Esteve! 🎁";
  if (md === "12-31") return "Bona Nit de Cap d’Any! 🥂";
  if (md === "01-05") return "Nit de Reis! 👑";
  if (md === "01-06") return "Bon dia de Reis! 👑";
  if (md >= "12-08" && md < "12-24") {
    const n = 25 - Number(md.slice(3));
    return `Falten ${n} dies per Nadal 🎄`;
  }
  return "Bones festes! 🎄";
}

/** Garlanda de llums: cable que penja, bombetes de vidre amb casquet i llum que parpelleja a ritmes diferents. */
const BULBS = ["#ff3b3b", "#ffc93c", "#27d88a", "#3fb6ff", "#ff7ad9"];
export function Lights() {
  const n = 18;
  return (
    <span className="xmas-lights" aria-hidden="true">
      <svg viewBox="0 0 360 20" preserveAspectRatio="none">
        <path d={Array.from({ length: 6 }, (_, i) => `${i ? "" : "M0 3 "}Q ${i * 60 + 30} 17 ${i * 60 + 60} 3`).join(" ")} />
      </svg>
      {Array.from({ length: n }, (_, i) => {
        const x = (i + 0.5) / n;
        const seg = (x * 6) % 1;
        const y = 3 + 14 * 2 * seg * (1 - seg) * 0.95;
        return (
          <i key={i} style={{ left: `${x * 100}%`, top: y + 2, ["--c" as string]: BULBS[i % BULBS.length], ["--tw" as string]: `${1.4 + ((i * 37) % 23) / 10}s`, ["--dl" as string]: `${-((i * 53) % 30) / 10}s`, rotate: `${(seg - 0.5) * 50}deg` }} />
        );
      })}
    </span>
  );
}

/** Dins la salutació: el missatge del dia i una mica d'ambient (neu, pètals, fulles o confeti un sol cop). */
export function SeasonFx({ today }: { today: string }) {
  const s = seasonOf(today);
  const [party, setParty] = useState(false);
  useEffect(() => {
    if (s?.fx !== "confetti") return;
    const key = `temporada:${today.slice(0, 4)}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch { /* sense emmagatzematge: no passa res */ }
    const t = setTimeout(() => setParty(true), 600);
    return () => clearTimeout(t);
  }, [s?.fx, today]);
  if (!s) return null;
  const xmas = s.key === "nadal" || s.key === "anynou";
  const n = s.fx === "confetti" || xmas ? 0 : 14;
  return (
    <>
      {party && <Confetti onDone={() => setParty(false)} />}
      {xmas && <Lights />}
      {xmas && <span className="xmas-drift" aria-hidden="true" />}
      {n > 0 && (
        <span className={`season-fx ${s.fx}`} aria-hidden="true">
          {Array.from({ length: n }, (_, i) => <i key={i} />)}
        </span>
      )}
      {xmas ? (
        <button type="button" className="season-label xmas" onClick={blizzard} title="Toca’m!">{s.label}</button>
      ) : (
        <span className="season-label">{s.label}</span>
      )}
      <NewYear today={today} />
    </>
  );
}

/** Tota l'app, durant les festes: neu realista dibuixada en un canvas (tres capes de profunditat, vent que canvia,
 *  flocs que es bressolen). No tapa res ni es pot tocar; s'atura si la pestanya no es veu o si es demana menys moviment. */
export function XmasSnow({ mode }: { mode?: "snow" | "gold" } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState<false | "snow" | "gold">(false);
  useEffect(() => {
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    if ((!mode && !isXmas(d)) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Cap d'Any i Any Nou: confeti i serpentines daurades en lloc de neu
    const gold = d.slice(5) === "12-31" || d.slice(5) === "01-01";
    const t = setTimeout(() => setOn(mode ?? (gold ? "gold" : "snow")), 0);
    return () => clearTimeout(t);
  }, [mode]);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!on || !cv || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Un floc ja dibuixat per mida (nucli blanc, vora difuminada i un fil blavós perquè es vegi sobre el blanc)
    const sprite = (r: number, soft: number) => {
      const c = document.createElement("canvas");
      const R = Math.ceil((r + soft) * dpr) + 2;
      c.width = c.height = R * 2;
      const g = c.getContext("2d")!;
      const gr = g.createRadialGradient(R, R, 0, R, R, R - 1);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(Math.max(0.05, (r * 0.55) / (r + soft)), "rgba(255,255,255,.95)");
      gr.addColorStop(r / (r + soft), "rgba(236,243,255,.55)");
      gr.addColorStop(1, "rgba(200,215,245,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.fill();
      return c;
    };
    const LAYERS = [
      { r: [0.7, 1.4], soft: 0.8, v: [14, 26], a: [0.35, 0.55], share: 0.47 },
      { r: [1.5, 2.6], soft: 1.4, v: [28, 46], a: [0.6, 0.85], share: 0.33 },
      { r: [3, 4.8], soft: 3.2, v: [52, 78], a: [0.75, 0.95], share: 0.15 },
    ];
    type Flake = { x: number; y: number; r: number; v: number; a: number; ph: number; sw: number; amp: number; L: number; img: HTMLCanvasElement; rot: number; vr: number; fl: number; vf: number; col: string };
    const gold = on === "gold";
    const GOLD = ["#f6d77a", "#d9b25a", "#fff6d6", "#ffffff", "#c9a24a", "#ffe9a8"];
    const sprites = new Map<string, HTMLCanvasElement>();
    const img = (r: number, soft: number) => {
      const k = `${r.toFixed(1)}:${soft}`;
      let c = sprites.get(k);
      if (!c) { c = sprite(Number(r.toFixed(1)), soft); sprites.set(k, c); }
      return c;
    };
    let W = 0, H = 0;
    const flakes: Flake[] = [];
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const make = (top: boolean): Flake => {
      const u = Math.random();
      const L = u < LAYERS[0].share ? 0 : u < LAYERS[0].share + LAYERS[1].share ? 1 : 2;
      const l = LAYERS[L];
      const r = rnd(l.r[0], l.r[1]);
      return { x: rnd(-20, W + 20), y: top ? rnd(-H * 0.2, -10) : rnd(0, H), r, v: rnd(l.v[0], l.v[1]), a: rnd(l.a[0], l.a[1]), ph: rnd(0, 6.28), sw: rnd(0.4, 1.3), amp: rnd(6, 18) * (L + 1) / 2, L, img: img(r, l.soft),
        rot: rnd(0, 6.28), vr: rnd(-3, 3), fl: rnd(0, 6.28), vf: rnd(3, 8), col: GOLD[Math.floor(Math.random() * GOLD.length)] };
    };
    const size = () => {
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
      const n = gold ? Math.min(220, Math.round((W * H) / 3200)) : Math.min(450, Math.round((W * H) / 2000));
      while (flakes.length < n) flakes.push(make(false));
      flakes.length = n;
    };
    size();
    window.addEventListener("resize", size);
    // Serpentines daurades (només a Cap d'Any): cintes que cauen a poc a poc i s'onegen
    type Streamer = { x: number; y: number; v: number; ph: number; len: number; col: string; w: number };
    const newStreamer = (top: boolean): Streamer => ({ x: rnd(0, W), y: top ? rnd(-H * 0.6, -80) : rnd(-80, H), v: rnd(26, 44), ph: rnd(0, 6.28), len: rnd(70, 130), col: GOLD[Math.floor(Math.random() * 3)], w: rnd(2, 3.2) });
    const streamers: Streamer[] = gold ? Array.from({ length: Math.max(4, Math.round(W / 140)) }, () => newStreamer(false)) : [];
    let raf = 0, last = performance.now(), t = 0, storm = 0, base = flakes.length;
    // Nevada forta: el doble i mig de flocs, més ràpids i amb ventada, durant uns 6 segons
    const onStorm = () => {
      storm = 6;
      base = flakes.length;
      const extra = Math.min(400, Math.round(base * 1.6));
      for (let i = 0; i < extra; i++) { const f = make(true); f.y = rnd(-H, -10); flakes.push(f); }
    };
    window.addEventListener("xmas-blizzard", onStorm);
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      storm = Math.max(0, storm - dt);
      const k = Math.min(1, storm / 2); // força de la ventada (s'apaga els últims 2 segons)
      // Vent suau que va canviant (dues ones lentes), més fort als flocs de prop
      const wind = Math.sin(t * 0.13) * 14 + Math.sin(t * 0.047 + 1.7) * 10 + k * 120;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        f.y += f.v * (1 + k * 1.4) * dt;
        f.x += (wind * (0.4 + f.L * 0.35) + Math.cos(t * f.sw + f.ph) * f.amp * 0.6) * dt;
        if (f.y > H + 12 || f.x < -40 || f.x > W + 40) {
          // Acabada la nevada, els flocs de més desapareixen quan surten de la pantalla
          if (!storm && flakes.length > base) { flakes.splice(i, 1); continue; }
          Object.assign(f, make(true));
          if (k > 0) f.x = rnd(-W * 0.5, W);
        }
        if (gold) {
          // Paperet de confeti: gira i es dona la volta (l'alçada segueix el cosinus)
          f.rot += f.vr * dt; f.fl += f.vf * dt;
          const w = 3 + f.r * 1.6, h = (5 + f.r * 2) * Math.cos(f.fl);
          ctx.setTransform(dpr * Math.cos(f.rot), dpr * Math.sin(f.rot), -dpr * Math.sin(f.rot), dpr * Math.cos(f.rot), f.x * dpr, f.y * dpr);
          ctx.globalAlpha = Math.min(1, f.a + 0.15);
          ctx.fillStyle = f.col;
          ctx.fillRect(-w / 2, -h / 2, w, h);
          continue;
        }
        const s = f.img.width / dpr;
        ctx.globalAlpha = f.a;
        ctx.drawImage(f.img, (f.x - s / 2) * dpr, (f.y - s / 2) * dpr);
      }
      if (gold) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.lineCap = "round";
        for (const st of streamers) {
          st.y += st.v * dt;
          st.x += wind * 0.3 * dt;
          if (st.y - st.len > H) Object.assign(st, newStreamer(true));
          ctx.globalAlpha = 0.9; ctx.strokeStyle = st.col; ctx.lineWidth = st.w;
          ctx.beginPath();
          for (let k = 0; k <= 24; k++) {
            const yy = st.y - (k / 24) * st.len;
            const xx = st.x + Math.sin(k * 0.55 + t * 2.4 + st.ph) * 9;
            if (k) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy);
          }
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    document.addEventListener("visibilitychange", vis);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", size); window.removeEventListener("xmas-blizzard", onStorm); document.removeEventListener("visibilitychange", vis); };
  }, [on]);
  if (!on) return null;
  return <canvas ref={ref} className={`xmas-snow${mode ? " forced" : ""}`} aria-hidden="true" />;
}
