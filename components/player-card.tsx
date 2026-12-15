"use client";

import { isXmas, Lights } from "@/components/season";
import { SantaHat } from "@/components/xmas";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { fetchLeague, ranks, sortLeague } from "@/components/league";
import { fetchAttendance, fetchSessionsBetween, summarize } from "@/lib/attendance";
import { fetchConvocations, fetchRoster } from "@/lib/convo";
import { addDays } from "@/lib/dates";
import { kitFont } from "@/lib/fonts";
import { fetchStreak } from "@/lib/streak";
import { supabase } from "@/lib/supabase";
import { fetchActionCutout } from "@/lib/player-photos";
import { drawCardStory } from "@/lib/player-stories";
import { StoryCard } from "@/components/convo-story";
import { CardBack } from "@/components/card-back";
import { Num } from "@/components/count-up";
import { useMvpIds } from "@/components/mvp";
import { Trophies } from "@/components/trophies";
import { drawWallpaper } from "@/lib/wallpaper";

type CardData = {
  dorsal: string | null;
  linked: boolean;
  matches: number; starts: number; goals: number;
  attendance: number | null;
  streak: number;
  league: number | null;
};

/** Inici de la temporada (1 d'agost). */
const seasonStart = (today: string) => {
  const y = Number(today.slice(0, 4));
  return `${Number(today.slice(5, 7)) >= 8 ? y : y - 1}-08-01`;
};
const season = (today: string) => {
  const y = Number(seasonStart(today).slice(0, 4));
  return `${String(y).slice(2)}/${String(y + 1).slice(2)}`;
};

async function loadCard(meId: string, today: string): Promise<CardData> {
  const sb = supabase();
  const from = seasonStart(today);
  const [fcf, sessions, streak, league, convos] = await Promise.all([
    sb.from("fcf_players").select("dorsal, matches, starts, goals").eq("profile_id", meId).maybeSingle(),
    fetchSessionsBetween(from, today).catch(() => []),
    fetchStreak(meId, today).catch(() => 0),
    fetchLeague().catch(() => []),
    fetchConvocations(addDays(today, -60)).catch(() => []),
  ]);
  const f = fcf.data as { dorsal: string | null; matches: number; starts: number; goals: number } | null;
  const att = summarize(sessions, await fetchAttendance(sessions.map((s) => s.id), meId).catch(() => []), meId);
  let dorsal = f?.dorsal && /^\d{1,2}$/.test(f.dorsal) ? f.dorsal : null;
  // Sense dorsal a la FCF: el de l'última convocatòria.
  const last = convos[convos.length - 1];
  if (!dorsal && last) {
    const row = (await fetchRoster(last.id).catch(() => [])).find((r) => r.player_id === meId);
    if (row?.dorsal != null) dorsal = String(row.dorsal);
  }
  const sorted = sortLeague(league);
  return {
    dorsal, linked: !!f,
    matches: f?.matches ?? 0, starts: f?.starts ?? 0, goals: f?.goals ?? 0,
    attendance: att.pct, streak, league: ranks(sorted).get(meId) ?? null,
  };
}

/** El cromo de la jugadora, estil FIFA. Només el veu ella. Es pot inclinar amb el dit. */
export function PlayerCard({ meId, name, today }: { meId: string; name: string; today: string }) {
  const [cutout, setCutout] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchActionCutout(meId).then((x) => alive && setCutout(x), () => {});
    return () => { alive = false; };
  }, [meId]);
  const [d, setD] = useState<CardData | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    loadCard(meId, today).then((x) => alive && setD(x), () => alive && setD({ dorsal: null, linked: false, matches: 0, starts: 0, goals: 0, attendance: null, streak: 0, league: null }));
    return () => { alive = false; };
  }, [meId, today]);

  // Inclinació amb el mòbil (giroscopi): el cromo es mou i el reflex daurat segueix el moviment.
  const touching = useRef(false);
  // Tocar el cromo el gira (darrere: la temporada mes a mes). Si s'arrossega el dit (inclinar), no gira.
  const [flipped, setFlipped] = useState(false);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  // (el cromo només es pinta al navegador, quan ja se sap qui és la jugadora)
  const [gyro, setGyro] = useState<"off" | "ask" | "on">(() => {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) return "off";
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return "off";
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    return typeof DOE.requestPermission === "function" ? "ask" : "on";
  });
  useEffect(() => {
    if (gyro !== "on") return;
    let base: { b: number; g: number } | null = null;
    let target = { x: 0, y: 0 }, cur = { x: 0, y: 0 }, raf = 0;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const onOri = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = { b: e.beta, g: e.gamma };
      // La posició de partida es va adaptant a poc a poc (si canvia com aguanta el mòbil)
      base.b += (e.beta - base.b) * 0.01; base.g += (e.gamma - base.g) * 0.01;
      target = { x: clamp((e.gamma - base.g) / 22), y: clamp((e.beta - base.b) / 22) };
    };
    const step = () => {
      cur = { x: cur.x + (target.x - cur.x) * 0.12, y: cur.y + (target.y - cur.y) * 0.12 };
      const el = ref.current;
      if (el && !touching.current) {
        el.style.setProperty("--rx", `${(-cur.y * 9).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${(cur.x * 11).toFixed(2)}deg`);
        el.style.setProperty("--mx", `${(50 + cur.x * 45).toFixed(1)}%`);
        el.style.setProperty("--my", `${(30 + cur.y * 45).toFixed(1)}%`);
      }
      raf = requestAnimationFrame(step);
    };
    window.addEventListener("deviceorientation", onOri);
    raf = requestAnimationFrame(step);
    ref.current?.classList.add("gyro");
    return () => { window.removeEventListener("deviceorientation", onOri); cancelAnimationFrame(raf); };
  }, [gyro]);
  async function askGyro() {
    if (gyro !== "ask") return;
    try {
      const r = await (window.DeviceOrientationEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission();
      setGyro(r === "granted" ? "on" : "off");
    } catch { setGyro("off"); }
  }

  function tilt(e: PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    touching.current = true;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--rx", `${(0.5 - y) * 16}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * 18}deg`);
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
  }
  function reset() {
    touching.current = false;
    const el = ref.current;
    if (!el || gyro === "on") return;
    for (const p of ["--rx", "--ry"]) el.style.setProperty(p, "0deg");
    el.style.setProperty("--mx", "50%"); el.style.setProperty("--my", "30%");
  }

  const tier = !d ? "" : d.goals > 0 ? "gold" : d.matches > 0 ? "silver" : "blue";
  const stats: [string, string][] = d ? [
    ["PJ", String(d.matches)], ["TIT", String(d.starts)], ["GOL", String(d.goals)],
    ["ENT", d.attendance == null ? "–" : `${d.attendance}%`], ["🔥", String(d.streak)], ["LLI", d.league == null ? "–" : `#${d.league}`],
  ] : [];
  const [first, ...rest] = name.trim().split(/\s+/);
  const isMvp = useMvpIds().has(meId);

  return (
    <>
    {cutout && (
      <section className={`p-hero ${kitFont.variable}`} aria-label="El meu perfil">
        <div className="p-hero-text">
          <span className="p-hero-k">El meu perfil{d?.dorsal ? ` · Dorsal ${d.dorsal}` : ""}</span>
          <b className="p-hero-name">{first}</b>
          {rest.length > 0 && <span className="p-hero-surname">{rest.join(" ")}</span>}
          <span className="p-hero-team">Juvenil C · {season(today)}</span>
          {d && (
            <dl className="p-hero-stats">
              {([["PJ", d.matches], ["TIT", d.starts], ["GOL", d.goals], ["ENT", d.attendance == null ? "–" : `${d.attendance}%`]] as [string, string | number][]).map(([k, v]) => (
                <div key={k}><dd><Num text={v} /></dd><dt>{k}</dt></div>
              ))}
            </dl>
          )}
        </div>
        <div className="p-hero-photo">
          {d?.dorsal && <span className="p-hero-num" aria-hidden="true">{d.dorsal}</span>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cutout} alt="" />
        </div>
      </section>
    )}
    <div className="pcard-wrap">
      <div className={`pcard-flip${flipped ? " flipped" : ""}`}
        onPointerDownCapture={(e) => { downAt.current = { x: e.clientX, y: e.clientY }; }}
        onClick={(e) => { const p = downAt.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) return; setFlipped((f) => !f); }}
        role="button" tabIndex={0} aria-pressed={flipped} aria-label={flipped ? "Girar el cromo (davant)" : "Girar el cromo (la temporada)"}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFlipped((f) => !f); } }}>
      <div className="pcard-inner">
      <div ref={ref} className={`pcard ${tier} ${kitFont.variable}${d ? "" : " loading"}${cutout ? " has-photo" : ""}${isMvp ? " is-mvp" : ""}${isXmas(today) ? " xmas" : ""}`} onPointerDown={askGyro} onPointerMove={tilt} onPointerLeave={reset} onPointerUp={reset} onPointerCancel={reset}>
        <div className="pcard-holo" aria-hidden="true" />
        {isMvp && <span className="mvp-badge" title="MVP de l’últim partit">👑 MVP</span>}
        <div className="pcard-glare" aria-hidden="true" />
        {isXmas(today) && (
          <span className="pcard-xmas" aria-hidden="true">
            <Lights />
            <span className="px-drift" />
            <span className="px-flakes">{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</span>
          </span>
        )}
        <div className="pcard-top">
          <span className="pcard-num">{d?.dorsal ?? "–"}</span>
          <span className="pcard-team">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/escut.png" alt="CE Europa" width={34} height={34} />
            {isXmas(today) && <SantaHat className="pcard-hat" />}
            <small>Juv. C<br />{season(today)}</small>
          </span>
        </div>
        {cutout ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="pcard-photo" src={cutout} alt="" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="pcard-shirt" src="/kits/home.webp" alt="" width={150} height={168} />
        )}
        <div className="pcard-name"><b>{first}</b>{rest.length > 0 && <span>{rest.join(" ")}</span>}</div>
        <dl className="pcard-stats">
          {stats.map(([k, v]) => (<div key={k}><dd><Num text={v} /></dd><dt>{k}</dt></div>))}
        </dl>
      </div>
      <div className={`pcard pcard-back ${tier}`} aria-hidden={!flipped}>
        {flipped && <CardBack meId={meId} from={seasonStart(today)} today={today} season={season(today)} streak={d?.streak ?? 0} />}
      </div>
      </div>
      </div>
      {d && (
        <StoryCard label="📸 Compartir el meu cromo" busyLabel="Preparant el cromo…" alt="El teu cromo per compartir" fname={`cromo-${season(today).replace("/", "-")}.png`}
          make={() => drawCardStory({ tier: tier as "gold" | "silver" | "blue", dorsal: d.dorsal, name, season: season(today), stats, photo: cutout })} />
      )}
      {d && (
        <StoryCard label="📱 Fons de pantalla del mòbil" busyLabel="Preparant el fons…" alt="El teu cromo com a fons de pantalla" fname={`fons-cromo-${season(today).replace("/", "-")}.png`}
          make={async () => drawWallpaper(await drawCardStory({ tier: tier as "gold" | "silver" | "blue", dorsal: d.dorsal, name, season: season(today), stats, photo: cutout }), tier === "gold")} />
      )}
      {gyro === "ask" && <p className="pcard-hint">✨ Toca el cromo i mou el mòbil</p>}
      <p className="muted small pcard-legend">
        PJ partits · TIT titular · GOL gols · ENT entrenaments aquesta temporada · 🔥 wellness seguits · LLI lliga interna.
        {d && !d.linked && " Els números de partit sortiran quan el staff et relacioni amb la fitxa de la FCF."}
      </p>
      {d && <Trophies meId={meId} from={seasonStart(today)} today={today} streak={d.streak} />}
    </div>
    </>
  );
}
