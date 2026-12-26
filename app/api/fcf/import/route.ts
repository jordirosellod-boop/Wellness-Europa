import type { ActaFull } from "@/lib/fcf-bigdata";
import { matchNames, normalize, prettyPlace } from "@/lib/fcf";
import { applyMoves, fresh, groupMatches, rivalKey, saveHomeFields, writePastedSanctions, writePastedScorers, sideOf, teamMatchesOf, writeManual, writeManualMany, type ManualMatch } from "@/lib/fcf-cache";
import type { GroupMatch } from "@/lib/fcf";
import { parseFcfText } from "@/lib/fcf-paste";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/server-admin";
import snapshot from "@/lib/fcf-snapshot.json";

export const maxDuration = 60;

// «Enganxar de la FCF»: el staff copia l'acta d'un partit de la web de la FCF (com qualsevol espectador) i l'enganxa.
// Es desa el resultat, la data i l'hora reals, els gols i les alineacions; després tot (calendari, Big Data,
// informe del rival i estadístiques) es calcula amb aquestes dades.
export async function POST(req: Request) {
  const db = adminClient();
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Cal iniciar sessió." }, { status: 401 });
  const { data: u } = await db.auth.getUser(token);
  if (!u.user) return Response.json({ error: "La sessió ha caducat. Torna a entrar." }, { status: 401 });
  const { data: me } = await db.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (me?.role !== "coach") return Response.json({ error: "Només el staff." }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as { text?: unknown; save?: unknown };
  const text = typeof body.text === "string" ? body.text.slice(0, 60_000) : "";
  const parsed = parseFcfText(text);
  if (!parsed) return Response.json({ error: "No hi trobo cap acta ni cap jornada de resultats. Copia tota la pàgina (l'acta d'un partit o la pestanya Resultats d'una jornada)." }, { status: 400 });

  const { data: cfg } = await db.from("fcf_config").select("grup_id, team_id").eq("id", true).single();
  if (!cfg) return Response.json({ error: "Falta la configuració de la FCF." }, { status: 500 });
  const grup = cfg.grup_id as string;
  await applyMoves(db, grup);
  const all = await groupMatches(db, grup, fresh(), 0);

  // Pestanya «Resultats» d'una jornada: data, hora i resultat de tots els partits del grup
  if (parsed.kind === "results") {
    // Si la FCF ha girat local i visitant (es juga a l'altre camp), es tria el partit de la mateixa jornada (el més proper en data)
    const day = (k: string | null) => (k ? Date.parse(`${k.slice(0, 10)}T12:00:00Z`) : NaN);
    const found = parsed.results.flatMap((r0) => {
      const cands = all.flatMap((x) =>
        sideOf(x, r0.home) === "home" && sideOf(x, r0.away) === "away" ? [{ x, swap: false }]
          : sideOf(x, r0.home) === "away" && sideOf(x, r0.away) === "home" ? [{ x, swap: true }] : []);
      if (!cands.length) return [];
      const target = day(r0.date);
      cands.sort((a, b) => (Number.isFinite(target) ? Math.abs(day(a.x.kickoff) - target) - Math.abs(day(b.x.kickoff) - target) : Number(a.swap) - Number(b.swap)));
      const { x: m, swap } = cands[0];
      const r = swap ? { ...r0, home: r0.away, away: r0.home, home_goals: r0.away_goals, away_goals: r0.home_goals } : r0;
      return [{ r, m }];
    });
    if (!found.length) return Response.json({ error: "No trobo cap d'aquests partits al nostre grup." }, { status: 404 });
    const jornades = [...new Set(found.map((f) => f.m.jornada))].sort((a, b) => a - b);
    const us = found.find((f) => f.m.home_id === cfg.team_id || f.m.away_id === cfg.team_id);
    const preview = {
      kind: "results", jornades, matched: found.length, skipped: parsed.results.length - found.length,
      closed: found.filter((f) => f.r.closed).length,
      ours: us ? `${us.m.home} ${us.r.home_goals ?? "–"} – ${us.r.away_goals ?? "–"} ${us.m.away}${us.r.date ? ` · ${us.r.date.split("-").reverse().join("/")}${us.r.time ? ` ${us.r.time} h` : ""}` : ""}` : null,
    };
    if (body.save !== true) return Response.json({ preview });
    const items: Record<string, ManualMatch> = {};
    for (const { r, m } of found) {
      items[m.acta_id] = {
        ...(r.date ? { kickoff: `${r.date}T${r.time ?? (m.kickoff?.slice(11, 16) || "00:00")}:00` } : {}),
        ...(r.closed ? { home_goals: r.home_goals, away_goals: r.away_goals, closed: true } : {}),
      };
    }
    await writeManualMany(db, grup, items);
    await saveVenues(db, found.map(({ r, m }) => ({ acta: m.acta_id, venue: r.venue })));
    // El camp és el de l'equip que hi jugava a casa (tal com surt a la FCF, abans de girar-lo)
    await saveHomeFields(db, parsed.results.map((r0) => ({ team: r0.home, venue: r0.venue })));
    await refreshOurs(db, grup, cfg.team_id as string);
    return Response.json({ ok: true, preview });
  }

  // Sancions de la FCF (de la jornada actual): es desen amb la darrera jornada jugada
  if (parsed.kind === "sanctions") {
    const last = Math.max(0, ...all.filter((x) => x.closed).map((x) => x.jornada));
    const list = parsed.sanctions.map((s) => ({ jornada: s.jornada ?? last, name: s.name, team: s.team, matches: s.matches, reason: s.reason, acta: null, staff: s.staff }));
    const usKey = rivalKey(all.find((x) => x.home_id === cfg.team_id)?.home ?? "");
    const preview = {
      kind: "sanctions", jornades: [...new Set(list.map((s) => s.jornada))].sort((a, b) => a - b), count: list.length, players: list.filter((s) => !s.staff).length,
      ours: list.filter((s) => usKey && rivalKey(s.team).startsWith(usKey)).map((s) => `${s.name}${s.staff ? " (staff)" : ""} · ${s.matches} partit${s.matches === 1 ? "" : "s"}`),
    };
    if (body.save !== true) return Response.json({ preview });
    await writePastedSanctions(db, grup, list);
    await db.from("fcf_config").update({ last_sync: new Date().toISOString(), last_error: null }).eq("id", true);
    return Response.json({ ok: true, preview });
  }

  // Golejadores de tota la lliga (la llista oficial de la FCF): es relaciona cada equip amb el del grup
  if (parsed.kind === "scorers") {
    const teams = new Map<string, { id: string; name: string; crest: string | null }>();
    for (const x of all) {
      teams.set(rivalKey(x.home), { id: x.home_id, name: x.home, crest: x.home_crest ?? null });
      teams.set(rivalKey(x.away), { id: x.away_id, name: x.away, crest: x.away_crest ?? null });
    }
    const pid = await playerIds(db);
    const list = parsed.scorers.flatMap((s) => {
      const t = teams.get(rivalKey(s.team));
      return t ? [{ id: pid(s.name), name: s.name, team_id: t.id, team: t.name, goals: s.goals, penalties: 0, crest: t.crest, matches: s.matches }] : [];
    }).sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name, "ca"));
    if (!list.length) return Response.json({ error: "No reconec cap equip del nostre grup en aquesta llista." }, { status: 404 });
    const top = list[0];
    const preview = {
      kind: "scorers", count: list.length, skipped: parsed.scorers.length - list.length,
      goals: list.reduce((n, s) => n + s.goals, 0), top: `${top.name} (${top.team}) · ${top.goals} gols`,
      ours: list.filter((s) => s.team_id === cfg.team_id).length,
    };
    if (body.save !== true) return Response.json({ preview });
    await writePastedScorers(db, grup, list);
    // Les nostres jugadores: partits jugats i gols oficials de la FCF (la mateixa fitxa si ja la tenim pel nom)
    const now = new Date().toISOString();
    const mine = list.filter((s) => s.team_id === cfg.team_id);
    if (mine.length) {
      const { data: known } = await db.from("fcf_players").select("fcf_id, starts, dorsal").in("fcf_id", mine.map((s) => s.id));
      const prev = new Map((known ?? []).map((r) => [r.fcf_id as string, r]));
      const rows = mine.map((s) => ({ fcf_id: s.id, full_name: s.name, matches: s.matches, goals: s.goals, starts: (prev.get(s.id)?.starts as number | undefined) ?? 0, updated_at: now }));
      const { error } = await db.from("fcf_players").upsert(rows, { onConflict: "fcf_id" });
      if (error) return Response.json({ error: error.message }, { status: 500 });
      await linkProfiles(db);
    }
    await db.from("fcf_config").update({ last_sync: new Date().toISOString(), last_error: null }).eq("id", true);
    return Response.json({ ok: true, preview });
  }

  // Només els gols d'una acta: es busca el partit pels equips i el marcador
  if (parsed.kind === "goals") {
    const g = parsed.goals;
    const fits = (x: GroupMatch) => {
      if (!g.goals.every((e) => sideOf(x, e.team))) return false;
      let ph = 0, pa = 0, agree = 0;
      for (const e of g.goals) {
        const scored = e.h > ph ? "home" : e.a > pa ? "away" : null;
        ph = e.h; pa = e.a;
        if (scored && scored === sideOf(x, e.team)) agree++;
      }
      return agree > 0 && agree >= g.goals.length / 2;
    };
    const now = Date.now();
    const started = (x: GroupMatch) => !x.kickoff || Date.parse(`${x.kickoff}+01:00`) < now;
    const cands = all.filter((x) => fits(x) && started(x));
    const exact = cands.filter((x) => x.closed && x.home_goals === g.home_goals && x.away_goals === g.away_goals);
    const pending = cands.filter((x) => !x.closed || x.home_goals == null);
    const byRecent = (a: GroupMatch, b: GroupMatch) => (b.kickoff ?? "").localeCompare(a.kickoff ?? "");
    const m = exact.sort(byRecent)[0] ?? pending.sort(byRecent)[0];
    if (!m) {
      const teams = [...new Set(g.goals.map((e) => e.team))].join(" i ");
      return Response.json({ error: `No trobo cap partit de ${teams} que hagi acabat ${g.home_goals}–${g.away_goals}. Comprova que el resultat del partit ja és a l'app (enganxa primer la jornada de Resultats) o enganxa l'acta sencera.` }, { status: 404 });
    }
    const ours = m.home_id === cfg.team_id || m.away_id === cfg.team_id;
    const usSide = m.home_id === cfg.team_id ? "home" : "away";
    let ph = 0, pa = 0;
    const goals = g.goals.map((e) => {
      const scored: "home" | "away" = e.h > ph ? "home" : e.a > pa ? "away" : (sideOf(m, e.team) as "home" | "away");
      ph = e.h; pa = e.a;
      return { ...e, side: scored, own: e.own || sideOf(m, e.team) !== scored };
    });
    const preview = {
      kind: "goals", jornada: m.jornada, home: m.home, away: m.away, home_goals: g.home_goals, away_goals: g.away_goals, goals: goals.length, ours,
      scorers: goals.map((e) => `${e.minute}' ${e.name || "?"}${e.own ? " (pròpia)" : ""}`),
    };
    if (body.save !== true) return Response.json({ preview });

    if (!m.closed || m.home_goals == null) await writeManual(db, grup, m.acta_id, { kickoff: m.kickoff, home_goals: g.home_goals, away_goals: g.away_goals, closed: true });
    const pid = await playerIds(db);
    // L'acta del partit: es conserven les alineacions que ja hi hagués i es canvien els gols
    const { data: prevActa } = await db.from("fcf_league_actas").select("data").eq("acta_id", m.acta_id).maybeSingle();
    const acta: ActaFull = {
      players: ((prevActa?.data as ActaFull | undefined)?.players) ?? [],
      goals: goals.filter((e) => e.name).map((e) => ({ id: pid(e.name), name: e.name, team: e.team, minute: e.minute, kind: e.own ? "GOL EN PRÒPIA" : e.penalty ? "GOL PENAL" : "GOL" })),
    };
    const { error } = await db.from("fcf_league_actas").upsert({ acta_id: m.acta_id, grup_id: grup, jornada: m.jornada, data: acta });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    try { await refreshOurs(db, grup, cfg.team_id as string); } catch (e) { return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 }); }

    let players = 0;
    if (ours) {
      const stamp = new Date().toISOString();
      const mine = goals.filter((e) => !e.own && e.side === usSide && e.name);
      const r = await applyOurGoals(db, m.acta_id, mine, pid, stamp);
      if (r.error) return Response.json({ error: r.error }, { status: 500 });
      await recomputeTotals(db, stamp);
      await linkProfiles(db);
      players = r.scorers;
    }
    await db.from("fcf_config").update({ last_sync: new Date().toISOString(), last_error: null }).eq("id", true);
    return Response.json({ ok: true, preview, players });
  }

  // L'anada i la tornada tenen els mateixos equips: es tria el partit de data més propera. Si la FCF ha girat
  // local i visitant (s'ha jugat al camp de l'altre equip), es gira l'acta perquè quadri amb el calendari.
  const a0 = parsed.acta;
  const cal = new Map(calendarKickoffs(grup));
  const dayOf = (k: string | null | undefined) => (k ? Date.parse(`${k.slice(0, 10)}T12:00:00Z`) : NaN);
  const cands = all.flatMap((x) =>
    sideOf(x, a0.home) === "home" && sideOf(x, a0.away) === "away" ? [{ x, swap: false }]
      : sideOf(x, a0.home) === "away" && sideOf(x, a0.away) === "home" ? [{ x, swap: true }] : []);
  const target = dayOf(a0.date);
  const dist = (c: { x: GroupMatch; swap: boolean }) => {
    const d = Math.abs(dayOf(cal.get(c.x.acta_id) ?? c.x.kickoff) - target);
    return Number.isFinite(d) ? d : Number(c.swap) * 1e15;
  };
  cands.sort((p, q) => dist(p) - dist(q) || Number(p.swap) - Number(q.swap));
  if (!cands.length) return Response.json({ error: `No trobo el partit ${a0.home} – ${a0.away} al grup.` }, { status: 404 });
  const { x: m, swap } = cands[0];
  const flip = (side: "home" | "away"): "home" | "away" => (side === "home" ? "away" : "home");
  const a = swap
    ? { ...a0, home: a0.away, away: a0.home, home_goals: a0.away_goals, away_goals: a0.home_goals, goals: a0.goals.map((g) => ({ ...g, side: flip(g.side) })) }
    : a0;

  const ours = sideOf(m, a.home) && (m.home_id === cfg.team_id || m.away_id === cfg.team_id);
  const preview = {
    kind: "acta", jornada: m.jornada, home: m.home, away: m.away, date: a.date, time: a.time,
    home_goals: a.home_goals, away_goals: a.away_goals, finished: a.finished,
    goals: a.goals.length, players: a.players.length, ours,
  };
  if (body.save !== true) return Response.json({ preview });

  // 1. Data, hora i resultat del partit
  const kickoff = a.date ? `${a.date}T${a.time ?? (m.kickoff?.slice(11, 16) || "00:00")}:00` : m.kickoff;
  await writeManual(db, grup, m.acta_id, {
    kickoff, ...(a.finished && a.home_goals != null && a.away_goals != null ? { home_goals: a.home_goals, away_goals: a.away_goals, closed: true } : {}),
  });

  await saveVenues(db, [{ acta: m.acta_id, venue: a.venue }]);
  await saveHomeFields(db, [{ team: a0.home, venue: a0.venue }]);

  // 2. L'acta (per als golejadors i el Big Data): les jugadores ja conegudes conserven el seu identificador
  const pid = await playerIds(db);
  const acta: ActaFull = {
    players: a.players.map((p) => ({ id: pid(p.name), name: p.name, dorsal: p.dorsal, titular: p.titular, gk: false, cap: p.cap, team: p.team, yc: 0, rc: 0 })),
    goals: a.goals.filter((g) => g.name).map((g) => ({ id: pid(g.name), name: g.name, team: g.team, minute: g.minute, kind: g.own ? "GOL EN PRÒPIA" : g.penalty ? "GOL PENAL" : "GOL" })),
  };
  if (acta.players.length || acta.goals.length) {
    const { error } = await db.from("fcf_league_actas").upsert({ acta_id: m.acta_id, grup_id: grup, jornada: m.jornada, data: acta });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  }

  // 3. Els nostres partits (calendari, proper partit) amb les dades noves
  const now = new Date().toISOString();
  try { await refreshOurs(db, grup, cfg.team_id as string); } catch (e) { return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 }); }

  // 4. Si és un partit nostre: alineació i gols de cada jugadora, i els seus totals
  let players = 0;
  if (ours) {
    const usSide = m.home_id === cfg.team_id ? "home" : "away";
    const lineup = a.players.filter((p) => sideOf(m, p.team) === usSide);
    if (lineup.length) {
      const rows = lineup.map((p) => ({ fcf_id: pid(p.name), full_name: p.name, dorsal: p.dorsal, updated_at: now }));
      const { error: e1 } = await db.from("fcf_players").upsert(rows, { onConflict: "fcf_id" });
      if (e1) return Response.json({ error: e1.message }, { status: 500 });
      const apps = lineup.map((p) => ({
        acta_id: m.acta_id, fcf_id: pid(p.name), titular: p.titular, dorsal: p.dorsal,
        goals: a.goals.filter((g) => !g.own && g.side === usSide && g.name && normalize(g.name) === normalize(p.name)).length,
      }));
      const { error: e2 } = await db.from("fcf_appearances").upsert(apps, { onConflict: "acta_id,fcf_id" });
      if (e2) return Response.json({ error: e2.message }, { status: 500 });
      players = lineup.length;
    }
    // Els gols nostres, encara que l'alineació no s'hagi pogut llegir
    const mine = a.goals.filter((g) => !g.own && g.side === usSide && g.name);
    const r = await applyOurGoals(db, m.acta_id, mine, pid, now);
    if (r.error) return Response.json({ error: r.error }, { status: 500 });
    if (lineup.length || mine.length) { await recomputeTotals(db, now); await linkProfiles(db); }
  }
  await db.from("fcf_config").update({ last_sync: now, last_error: null }).eq("id", true);
  return Response.json({ ok: true, preview, players });
}

/** Torna a desar els nostres partits (calendari, proper partit, estadístiques) amb les dades enganxades. */
async function refreshOurs(db: SupabaseClient, grup: string, teamId: string) {
  const updated = await groupMatches(db, grup, fresh(), 0);
  const mine = teamMatchesOf(updated, teamId);
  if (!mine.length) return;
  const now = new Date().toISOString();
  const { error } = await db.from("fcf_matches").upsert(mine.map((x) => ({ ...x, updated_at: now })), { onConflict: "acta_id" });
  if (error) throw new Error(error.message);
  await db.from("fcf_config").update({ last_sync: now, last_error: null }).eq("id", true);
}

/** El camp de cada partit (per omplir sol el camp de la convocatòria). No es trepitja un que ja tingui adreça. */
async function saveVenues(db: SupabaseClient, list: { acta: string; venue: string | null }[]) {
  const withVenue = list.filter((x) => x.venue && x.venue.trim().length > 2);
  if (!withVenue.length) return;
  const keys = withVenue.map((x) => `venue:${x.acta}`);
  const { data: cur } = await db.from("fcf_cache").select("key, data").in("key", keys);
  const has = new Map((cur ?? []).map((r) => [r.key as string, r.data as { address?: string | null }]));
  const now = new Date().toISOString();
  const rows = withVenue.filter((x) => !has.get(`venue:${x.acta}`)?.address).map((x) => ({
    key: `venue:${x.acta}`, fetched_at: now,
    data: { acta_id: x.acta, venue: prettyPlace(x.venue!).slice(0, 120), address: null, lat: null, lng: null },
  }));
  if (rows.length) await db.from("fcf_cache").upsert(rows).then(() => {}, () => {});
}

/** Identificador de cada jugadora pel nom (les ja conegudes conserven el seu). */
async function playerIds(db: SupabaseClient): Promise<(name: string) => string> {
  const { data: known } = await db.from("fcf_players").select("fcf_id, full_name").range(0, 999);
  const idOf = new Map((known ?? []).map((p) => [normalize(p.full_name as string), p.fcf_id as string]));
  return (name: string) => idOf.get(normalize(name)) ?? `n-${normalize(name).replace(/\s+/g, "-").slice(0, 60)}`;
}

/** Partits, titularitats i gols de cada jugadora a partir de totes les actes guardades. */
async function recomputeTotals(db: SupabaseClient, now: string) {
  const { data: allApps } = await db.from("fcf_appearances").select("fcf_id, titular, goals").range(0, 4999);
  const tot = new Map<string, { matches: number; starts: number; goals: number }>();
  for (const r of allApps ?? []) {
    const t = tot.get(r.fcf_id as string) ?? { matches: 0, starts: 0, goals: 0 };
    t.matches++; if (r.titular) t.starts++; t.goals += Number(r.goals) || 0;
    tot.set(r.fcf_id as string, t);
  }
  // Els partits i gols oficials (enganxats de la llista de golejadores) no es rebaixen amb el recompte de les actes guardades
  const { data: cur } = await db.from("fcf_players").select("fcf_id, matches, goals").in("fcf_id", [...tot.keys()]);
  const off = new Map((cur ?? []).map((r) => [r.fcf_id as string, { matches: Number(r.matches) || 0, goals: Number(r.goals) || 0 }]));
  for (const [id, t] of tot) {
    const o = off.get(id);
    await db.from("fcf_players").update({ ...t, matches: Math.max(t.matches, o?.matches ?? 0), goals: Math.max(t.goals, o?.goals ?? 0), updated_at: now }).eq("fcf_id", id);
  }
}

/** Relaciona les fitxes noves amb les jugadores de l'app quan el nom coincideix clarament. */
async function linkProfiles(db: SupabaseClient) {
  const [{ data: fp }, { data: profiles }] = await Promise.all([
    db.from("fcf_players").select("fcf_id, full_name, profile_id").range(0, 999),
    db.from("profiles").select("id, display_name").eq("role", "player").range(0, 999),
  ]);
  const linked = new Set((fp ?? []).filter((x) => x.profile_id).map((x) => x.profile_id as string));
  const free = (profiles ?? []).filter((x) => !linked.has(x.id as string)) as { id: string; display_name: string }[];
  const pending = (fp ?? []).filter((x) => !x.profile_id) as { fcf_id: string; full_name: string }[];
  for (const [fcfId, profileId] of matchNames(pending, free)) {
    await db.from("fcf_players").update({ profile_id: profileId }).eq("fcf_id", fcfId).is("profile_id", null);
  }
}

/**
 * Els gols de les nostres jugadores en un partit: cada aparició d'aquest partit porta els seus gols, i una
 * golejadora que no surti a l'alineació guardada hi consta com a jugadora del partit (sense saber si era titular).
 */
async function applyOurGoals(db: SupabaseClient, actaId: string, mine: { name: string; dorsal: string }[], pid: (name: string) => string, stamp: string): Promise<{ scorers: number; error?: string }> {
  const count = new Map<string, { name: string; dorsal: string; goals: number }>();
  for (const e of mine) {
    const id = pid(e.name), c = count.get(id) ?? { name: e.name, dorsal: e.dorsal, goals: 0 };
    c.goals++; count.set(id, c);
  }
  const ids = [...count.keys()];
  if (ids.length) {
    const { data: known } = await db.from("fcf_players").select("fcf_id").in("fcf_id", ids);
    const have = new Set((known ?? []).map((r) => r.fcf_id as string));
    const fresh = [...count].filter(([id]) => !have.has(id)).map(([id, c]) => ({ fcf_id: id, full_name: c.name, dorsal: c.dorsal || null, updated_at: stamp }));
    if (fresh.length) {
      const { error } = await db.from("fcf_players").insert(fresh);
      if (error) return { scorers: 0, error: error.message };
    }
  }
  const { data: apps } = await db.from("fcf_appearances").select("fcf_id, titular, dorsal").eq("acta_id", actaId);
  const appOf = new Set((apps ?? []).map((r) => r.fcf_id as string));
  const rows = [
    ...(apps ?? []).map((r) => ({ acta_id: actaId, fcf_id: r.fcf_id as string, titular: !!r.titular, dorsal: r.dorsal as string | null, goals: count.get(r.fcf_id as string)?.goals ?? 0 })),
    ...[...count].filter(([id]) => !appOf.has(id)).map(([id, c]) => ({ acta_id: actaId, fcf_id: id, titular: false, dorsal: c.dorsal || null, goals: c.goals })),
  ];
  if (rows.length) {
    const { error } = await db.from("fcf_appearances").upsert(rows, { onConflict: "acta_id,fcf_id" });
    if (error) return { scorers: 0, error: error.message };
  }
  return { scorers: count.size };
}

/** Data de cada partit segons el calendari original (abans de les dades enganxades), per triar entre anada i tornada. */
function calendarKickoffs(grup: string): [string, string | null][] {
  const snap = snapshot as { grup_id: string; matches: { acta_id: string; kickoff: string | null }[] };
  return snap.grup_id === grup ? snap.matches.map((x) => [x.acta_id, x.kickoff]) : [];
}
