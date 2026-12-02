"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loading } from "@/components/loading";
import { Player360View } from "@/components/player-360";
import { Shirt, useDorsals } from "@/components/shirt";
import { CoachShell, Footer } from "@/components/ui";
import { loadPlayer360, type Player360 } from "@/lib/player360";
import { fetchAll, supabase } from "@/lib/supabase";
import { todayMadrid } from "@/lib/wellness";

export default function PlayerPage() {
  return (
    <>
      <CoachShell>{() => <Fitxa />}</CoachShell>
      <Footer />
    </>
  );
}

const validId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

function Fitxa() {
  const today = todayMadrid();
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get("id") ?? "");
  const [res, setRes] = useState<{ id: string; p?: Player360; err?: string } | null>(null);
  useEffect(() => {
    if (!validId(id)) return;
    let alive = true;
    loadPlayer360(id, today).then((p) => alive && setRes({ id, p }), (e) => alive && setRes({ id, err: e instanceof Error ? e.message : String(e) }));
    return () => { alive = false; };
  }, [id, today]);

  /** A l'ordinador, canviar de jugadora sense sortir de la pàgina. */
  function pick(next: string) {
    if (next === id) return;
    window.history.replaceState(null, "", `/entrenador/jugadora?id=${next}`);
    setId(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const cur = res && res.id === id ? res : null;
  return (
    <div className="p3-split">
      <Roster current={id} onPick={pick} />
      <div className="p3-pane">
        <Link href="/entrenador/equip" className="btn small secondary p3-back" style={{ marginBottom: 10 }}>‹ Equip</Link>
        {!validId(id) ? <p className="msg error">Falta la jugadora.</p>
          : cur?.err ? <p className="msg error">{cur.err}</p>
          : cur?.p ? <Player360View key={id} p={cur.p} today={today} />
          : <Loading lines={6} />}
      </div>
    </div>
  );
}

/** Totes les jugadores (només es veu a l'ordinador): toca'n una i en surt la fitxa al costat. */
function Roster({ current, onPick }: { current: string; onPick: (id: string) => void }) {
  const [players, setPlayers] = useState<{ id: string; name: string }[] | null>(null);
  const dorsals = useDorsals();
  useEffect(() => {
    let alive = true;
    const sb = supabase();
    fetchAll<{ id: string; display_name: string }>((f, t) => sb.from("profiles").select("id, display_name").eq("role", "player").order("display_name").order("id").range(f, t))
      .then((p) => alive && setPlayers(p.map((x) => ({ id: x.id, name: x.display_name }))), () => alive && setPlayers([]));
    return () => { alive = false; };
  }, []);
  const sorted = [...(players ?? [])].sort((a, b) => (dorsals.get(a.id)?.n ?? 999) - (dorsals.get(b.id)?.n ?? 999) || a.name.localeCompare(b.name, "ca"));
  return (
    <aside className="p3-roster" aria-label="Jugadores">
      <h2>Jugadores</h2>
      {players === null ? <Loading lines={4} /> : (
        <ul>
          {sorted.map((p) => (
            <li key={p.id}>
              <button type="button" className={p.id === current ? "on" : ""} aria-current={p.id === current ? "true" : undefined} onClick={() => onPick(p.id)}>
                <Shirt n={dorsals.get(p.id)?.n} gk={dorsals.get(p.id)?.gk} size={28} />
                <span>{p.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
