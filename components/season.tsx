"use client";

import { useEffect, useState } from "react";
import { Confetti } from "@/components/matchday";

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

/** Garlanda de llums de colors que fan pampallugues (penjada a dalt de la salutació). */
function Lights() {
  return (
    <span className="xmas-lights" aria-hidden="true">
      <svg viewBox="0 0 300 18" preserveAspectRatio="none"><path d="M0 2 Q 18.75 14 37.5 2 T 75 2 T 112.5 2 T 150 2 T 187.5 2 T 225 2 T 262.5 2 T 300 2" /></svg>
      {Array.from({ length: 16 }, (_, i) => <i key={i} style={{ left: `${3 + i * 6.25}%`, top: i % 2 ? 9 : 6 }} />)}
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
  const n = s.fx === "confetti" ? 0 : s.key === "nadal" || s.key === "anynou" ? 24 : 14;
  const xmas = s.key === "nadal" || s.key === "anynou";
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
      <span className={`season-label${xmas ? " xmas" : ""}`}>{s.label}</span>
    </>
  );
}

/** Tota l'app, durant les festes: uns quants flocs de neu que cauen al fons (no tapen res ni es poden tocar). */
export function XmasSnow() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    if (!isXmas(d) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setOn(true), 0);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <div className="xmas-snow" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => <i key={i}>{i % 3 === 0 ? "❄" : ""}</i>)}
    </div>
  );
}
