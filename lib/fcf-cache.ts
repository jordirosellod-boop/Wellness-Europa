// Dades de la FCF amb pla B. Des d'octubre de 2026 la FCF no deixa consultar el seu servei de dades
// (/api/...) des de fora de la seva web, però les pàgines de les actes sí que s'obren.
// Per això: 1) si la consulta funciona, es guarda una còpia; 2) si no, es fa servir l'última còpia
// (o la que porta l'app); 3) els partits ja jugats que la còpia encara no té es completen llegint l'acta.
// Només per al servidor (rutes /api).

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchGroupMatches, prettyPlace, type FcfMatch, type GroupMatch } from "@/lib/fcf";
import { fetchActaFull, fetchScorers, fetchSanctions, type ActaFull, type Scorer, type Sanction } from "@/lib/fcf-bigdata";
import snapshot from "@/lib/fcf-snapshot.json";
import seedData from "@/lib/fcf-manual-seed.json";

/** Si les dades no són d'ara: de quan són (ISO). */
export type Freshness = { stale_at: string | null; unread?: number };
export const fresh = (): Freshness => ({ stale_at: null, unread: 0 });

const SEED = seedData as { manual: Record<string, unknown>; venues: Record<string, string>; moved?: Record<string, string> };
const SNAP = snapshot as { grup_id: string; at: string; matches: GroupMatch[]; scorers: Scorer[]; sanctions: Sanction[] };

async function readCache<T>(db: SupabaseClient, key: string): Promise<{ data: T; at: string } | null> {
  const { data, error } = await db.from("fcf_cache").select("data, fetched_at").eq("key", key).maybeSingle();
  if (error || !data) return null; // (si la taula encara no existeix, també)
  return { data: data.data as T, at: data.fetched_at as string };
}
async function writeCache(db: SupabaseClient, key: string, value: unknown) {
  await db.from("fcf_cache").upsert({ key, data: value, fetched_at: new Date().toISOString() }).then(() => {}, () => {});
}

/** Prova la FCF; si falla, l'última còpia guardada; si no n'hi ha, la que porta l'app. */
export async function cached<T>(db: SupabaseClient, key: string, live: () => Promise<T>, f: Freshness, builtIn?: T | null): Promise<T> {
  try {
    const v = await live();
    await writeCache(db, key, v);
    return v;
  } catch (e) {
    const c = await readCache<T>(db, key);
    if (c) {
      f.stale_at = older(f.stale_at, c.at);
      return c.data;
    }
    if (builtIn != null) {
      f.stale_at = older(f.stale_at, SNAP.at);
      return builtIn;
    }
    throw e;
  }
}
const older = (a: string | null, b: string) => (a && a < b ? a : b);

/** Clau d'un equip per comparar noms («BREDA, U.E. A» = «Breda»). */
export const rivalKey = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/,?\s+(c\.e\.|u\.e\.|c\.f\.|a\.d\.|c\.d\.|u\.d\.|f\.c\.)\s*/g, " ")
    .replace(/\s+[a-z]$/, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** A l'acta els equips no porten la lletra («BREDA, U.E.» i no «BREDA, U.E. A»). */
export function sideOf(m: GroupMatch, team: string): "home" | "away" | null {
  const k = rivalKey(team), hk = rivalKey(m.home), ak = rivalKey(m.away);
  if (k === hk || hk.startsWith(k) || k.startsWith(hk)) return "home";
  if (k === ak || ak.startsWith(k) || k.startsWith(ak)) return "away";
  return null;
}

/** Resultat a partir de l'acta (els gols en pròpia compten per a l'altre equip). Null si l'acta encara no és completa. */
export function scoreFromActa(m: GroupMatch, a: ActaFull): { home: number; away: number } | null {
  const sides = new Set(a.players.map((p) => sideOf(m, p.team)));
  if (a.players.length < 14 || !sides.has("home") || !sides.has("away")) return null;
  let home = 0, away = 0;
  for (const g of a.goals) {
    const s = sideOf(m, g.team);
    if (!s) continue;
    const forHome = g.kind === "GOL EN PRÒPIA" ? s === "away" : s === "home";
    if (forHome) home++;
    else away++;
  }
  return { home, away };
}

const PLAYED_AFTER_MS = 3 * 3600 * 1000; // l'acta es mira 3 h després de començar el partit

/**
 * Partits del grup. Si les dades no són d'ara, els partits que ja s'haurien d'haver jugat es completen
 * amb l'acta (primer la guardada; si no, se'n llegeixen com a molt `maxReads` de noves, de 4 en 4).
 */
export async function groupMatches(db: SupabaseClient, grup: string, f: Freshness, maxReads = 12): Promise<GroupMatch[]> {
  const raw = await cached(db, `group-matches:${grup}`, () => fetchGroupMatches(grup), f, SNAP.grup_id === grup ? SNAP.matches : null);
  // El que s'ha copiat de la web de la FCF (data, hora i resultat reals) mana, menys si la FCF ja dona el partit tancat
  const manual = await readManual(db, grup).catch(() => ({} as Record<string, ManualMatch>));
  const list = raw.map((m) => (manual[m.acta_id] && !(m.closed && m.home_goals != null) ? { ...m, ...manual[m.acta_id] } : m));
  if (!f.stale_at) return list;
  const due = list.filter((m) => !m.closed && m.kickoff && Date.parse(`${m.kickoff}+02:00`) + PLAYED_AFTER_MS < Date.now());
  if (!due.length) return list;
  const saved = new Map<string, ActaFull>();
  const { data } = await db.from("fcf_league_actas").select("acta_id, data").in("acta_id", due.map((m) => m.acta_id));
  for (const r of data ?? []) saved.set(r.acta_id as string, r.data as ActaFull);
  const unread = due.filter((m) => !saved.has(m.acta_id));
  const toRead = unread.slice(0, maxReads);
  f.unread = (f.unread ?? 0) + (unread.length - toRead.length); // en queden per a la propera crida
  for (let i = 0; i < toRead.length; i += 4) {
    const part = toRead.slice(i, i + 4);
    const got = await Promise.allSettled(part.map((m) => fetchActaFull(m.acta_id)));
    const rows = got.flatMap((g, k) => (g.status === "fulfilled" && scoreFromActa(part[k], g.value) ? [{ acta_id: part[k].acta_id, grup_id: grup, jornada: part[k].jornada, data: g.value }] : []));
    for (const r of rows) saved.set(r.acta_id, r.data);
    if (rows.length) await db.from("fcf_league_actas").upsert(rows).then(() => {}, () => {});
  }
  return list.map((m) => {
    const a = saved.get(m.acta_id);
    const s = a && !m.closed ? scoreFromActa(m, a) : null;
    return s ? { ...m, home_goals: s.home, away_goals: s.away, closed: true } : m;
  });
}

export type ManualMatch = { kickoff?: string | null; home_goals?: number | null; away_goals?: number | null; closed?: boolean };
/** Dades enganxades de la FCF pel staff, per partit (acta_id). */
export async function readManual(db: SupabaseClient, grup: string): Promise<Record<string, ManualMatch>> {
  const c = await readCache<Record<string, ManualMatch>>(db, `manual:${grup}`);
  // Les jornades copiades de la FCF que porta l'app (el que s'enganxa després hi va per sobre)
  const base = SNAP.grup_id === grup ? (SEED.manual as Record<string, ManualMatch>) : {};
  return { ...base, ...(c?.data ?? {}) };
}
/** El camp d'un partit copiat de la FCF que porta l'app (si n'hi ha). */
export const seedVenue = (acta: string): string | null => (SEED.venues as Record<string, string>)[acta] ?? null;
export async function writeManual(db: SupabaseClient, grup: string, acta: string, m: ManualMatch) {
  return writeManualMany(db, grup, { [acta]: m });
}
export async function writeManualMany(db: SupabaseClient, grup: string, items: Record<string, ManualMatch>) {
  const cur = await readManual(db, grup);
  for (const [acta, m] of Object.entries(items)) cur[acta] = { ...cur[acta], ...m };
  const { error } = await db.from("fcf_cache").upsert({ key: `manual:${grup}`, data: cur, fetched_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/**
 * Partits desats al partit equivocat (p. ex. l'acta de l'anada, jugada al camp del rival, desada a la tornada):
 * `moved` de fcf-manual-seed.json diu d'on a on. Es mou el resultat, la data, el camp, l'acta i les aparicions,
 * girant local i visitant si els dos partits els tenen al revés. No fa res si ja està mogut.
 */
export async function applyMoves(db: SupabaseClient, grup: string): Promise<number> {
  const moves = Object.entries(SEED.moved ?? {});
  if (!moves.length || SNAP.grup_id !== grup) return 0;
  const cal = new Map(SNAP.matches.map((m) => [m.acta_id, m]));
  let done = 0;
  for (const [from, to] of moves) {
    const a = cal.get(from), b = cal.get(to);
    if (!a || !b) continue;
    const swap = a.home_id !== b.home_id;
    // 1. Resultat i data
    const c = await readCache<Record<string, ManualMatch>>(db, `manual:${grup}`);
    const cur = { ...(c?.data ?? {}) };
    const m = cur[from];
    if (m) {
      cur[to] = { ...cur[to], ...(m.kickoff ? { kickoff: m.kickoff } : {}),
        ...(m.closed ? { home_goals: swap ? m.away_goals : m.home_goals, away_goals: swap ? m.home_goals : m.away_goals, closed: true } : {}) };
      delete cur[from];
      const { error } = await db.from("fcf_cache").upsert({ key: `manual:${grup}`, data: cur, fetched_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      done++;
    }
    // 2. Camp
    const { data: v } = await db.from("fcf_cache").select("data").eq("key", `venue:${from}`).maybeSingle();
    if (v) {
      const { data: vt } = await db.from("fcf_cache").select("data").eq("key", `venue:${to}`).maybeSingle();
      if (!(vt?.data as { address?: string | null } | undefined)?.address) {
        await db.from("fcf_cache").upsert({ key: `venue:${to}`, data: { ...(v.data as object), acta_id: to }, fetched_at: new Date().toISOString() });
      }
      await db.from("fcf_cache").delete().eq("key", `venue:${from}`);
    }
    // 3. Acta (gols i alineacions)
    const { data: la } = await db.from("fcf_league_actas").select("data").eq("acta_id", from).maybeSingle();
    if (la) {
      const { error } = await db.from("fcf_league_actas").upsert({ acta_id: to, grup_id: grup, jornada: b.jornada, data: la.data });
      if (error) throw new Error(error.message);
      await db.from("fcf_league_actas").delete().eq("acta_id", from);
      done++;
    }
    // 4. Aparicions i gols de cada jugadora (tots els nostres partits ja són a fcf_matches)
    const { data: apps } = await db.from("fcf_appearances").select("fcf_id, titular, dorsal, goals").eq("acta_id", from).range(0, 99);
    if (apps?.length) {
      const { error } = await db.from("fcf_appearances").upsert(apps.map((r) => ({ ...r, acta_id: to })), { onConflict: "acta_id,fcf_id" });
      if (error) throw new Error(error.message);
      await db.from("fcf_appearances").delete().eq("acta_id", from);
      done++;
    }
  }
  return done;
}

/** Camp de casa de cada equip, après del que s'enganxa de la FCF (actes i jornades de resultats). */
export async function saveHomeFields(db: SupabaseClient, list: { team: string; venue: string | null }[]) {
  const by = new Map<string, string>();
  for (const x of list) if (x.team && x.venue && x.venue.trim().length > 2) by.set(rivalKey(x.team), prettyPlace(x.venue).slice(0, 120));
  if (!by.size) return;
  const keys = [...by.keys()].map((k) => `field:${k}`);
  const { data: cur } = await db.from("fcf_cache").select("key, data").in("key", keys);
  const has = new Map((cur ?? []).map((r) => [r.key as string, r.data as { venue?: string; address?: string | null }]));
  const now = new Date().toISOString();
  const rows = [...by].filter(([k, venue]) => has.get(`field:${k}`)?.venue !== venue)
    .map(([k, venue]) => ({ key: `field:${k}`, fetched_at: now, data: { venue, address: null } }));
  if (rows.length) await db.from("fcf_cache").upsert(rows).then(() => {}, () => {});
}

/** El camp de casa d'un equip: el desat, o el d'un partit seu a casa que ja sapiguem. */
export async function homeField(db: SupabaseClient, team: string, matches: GroupMatch[]): Promise<string | null> {
  const k = rivalKey(team);
  const { data: f } = await db.from("fcf_cache").select("data").eq("key", `field:${k}`).maybeSingle();
  const saved = (f?.data as { venue?: string } | undefined)?.venue;
  if (saved) return saved;
  const home = matches.filter((m) => rivalKey(m.home) === k).sort((a, b) => (b.kickoff ?? "").localeCompare(a.kickoff ?? ""));
  if (!home.length) return null;
  const { data: vs } = await db.from("fcf_cache").select("key, data").in("key", home.map((m) => `venue:${m.acta_id}`));
  const got = new Map((vs ?? []).map((r) => [r.key as string, (r.data as { venue?: string | null }).venue ?? null]));
  for (const m of home) {
    const v = got.get(`venue:${m.acta_id}`) ?? seedVenue(m.acta_id);
    if (v) return v;
  }
  return null;
}

/** Els partits del nostre equip, a partir dels del grup. */
export function teamMatchesOf(all: GroupMatch[], teamId: string): FcfMatch[] {
  return all
    .filter((m) => m.home_id === teamId || m.away_id === teamId)
    .map((m) => ({ acta_id: m.acta_id, jornada: m.jornada, kickoff: m.kickoff, home: m.home, away: m.away, home_goals: m.home_goals, away_goals: m.away_goals, is_home: m.home_id === teamId, closed: m.closed }))
    .sort((a, b) => a.jornada - b.jornada);
}

/** La llista oficial de golejadores enganxada de la FCF (la FCF no deixa llegir-la als programes). */
export async function writePastedScorers(db: SupabaseClient, grup: string, list: Scorer[]) {
  const { error } = await db.from("fcf_cache").upsert({ key: `scorers:${grup}`, data: list, fetched_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Sancions enganxades de la FCF: substitueixen les de les jornades que porten i es conserven les altres. */
export async function writePastedSanctions(db: SupabaseClient, grup: string, list: Sanction[]) {
  const js = new Set(list.map((s) => s.jornada));
  const c = await readCache<Sanction[]>(db, `sanctions:${grup}`);
  const base = c?.data ?? (SNAP.grup_id === grup ? SNAP.sanctions : []);
  const merged = [...base.filter((s) => !js.has(s.jornada)), ...list];
  const { error } = await db.from("fcf_cache").upsert({ key: `sanctions:${grup}`, data: merged, fetched_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export const scorersCached = (db: SupabaseClient, grup: string, f: Freshness) =>
  cached(db, `scorers:${grup}`, async () => {
    const l = await fetchScorers(grup);
    if (!l.length) throw new Error("FCF: sense golejadores");
    return l;
  }, f, SNAP.grup_id === grup ? SNAP.scorers : []);

export const sanctionsCached = (db: SupabaseClient, grup: string, f: Freshness) =>
  cached(db, `sanctions:${grup}`, async () => {
    const l = await fetchSanctions(grup);
    if (!l.length) throw new Error("FCF: sense sancions");
    return l;
  }, f, SNAP.grup_id === grup ? SNAP.sanctions : []);
