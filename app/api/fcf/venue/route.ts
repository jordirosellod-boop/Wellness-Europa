import { fetchMatchVenue, fetchVenueFromActaPage } from "@/lib/fcf";
import { fresh, groupMatches, homeField, rivalKey, seedVenue } from "@/lib/fcf-cache";
import { adminClient } from "@/lib/server-admin";

export const maxDuration = 30;

// Camp i adreça d'un partit nostre, segons la FCF (dades públiques). Només staff.
export async function GET(req: Request) {
  const db = adminClient();
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Cal iniciar sessió." }, { status: 401 });
  const { data: u } = await db.auth.getUser(token);
  if (!u.user) return Response.json({ error: "La sessió ha caducat." }, { status: 401 });
  const { data: me } = await db.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (me?.role !== "coach") return Response.json({ error: "Només el staff." }, { status: 403 });

  const q = new URL(req.url).searchParams;
  const acta = q.get("acta") ?? undefined;
  const date = q.get("date") ?? undefined;
  if (acta ? !/^\d{1,12}$/.test(acta) : !(date && /^\d{4}-\d{2}-\d{2}$/.test(date))) {
    return Response.json({ error: "Falta el partit (acta o dia)." }, { status: 400 });
  }
  const { data: cfg } = await db.from("fcf_config").select("grup_id, team_id").eq("id", true).single();
  if (!cfg) return Response.json({ error: "Falta la configuració de la FCF." }, { status: 500 });
  try {
    const v = await fetchMatchVenue(cfg.grup_id as string, cfg.team_id as string, { acta, date });
    if (v?.venue) await db.from("fcf_cache").upsert({ key: `venue:${v.acta_id}`, data: v, fetched_at: new Date().toISOString() }).then(() => {}, () => {});
    return Response.json({ venue: v });
  } catch (e) {
    // La FCF no respon: el camp guardat d'aquest partit o, si no, el d'una convocatòria anterior.
    const f = fresh();
    const all = await groupMatches(db, cfg.grup_id as string, f, 0).catch(() => []);
    const m = all.filter((x) => x.home_id === cfg.team_id || x.away_id === cfg.team_id).find((x) => (acta ? x.acta_id === acta : x.kickoff?.slice(0, 10) === date));
    if (m) {
      const { data: c } = await db.from("fcf_cache").select("data").eq("key", `venue:${m.acta_id}`).maybeSingle();
      const cv = c?.data as { venue?: string | null; address?: string | null } | undefined;
      if (cv?.venue) return Response.json({ venue: { ...cv, address: cv.address ?? (await addressOf(db, cv.venue)) }, stale: true });
      const sv = seedVenue(m.acta_id) ?? (await homeField(db, m.home, all).catch(() => null));
      if (sv) return Response.json({ venue: { acta_id: m.acta_id, venue: sv, address: await addressOf(db, sv), lat: null, lng: null }, stale: true });
      // La pàgina pública del partit (la del web de la FCF) també diu el camp
      const page = await fetchVenueFromActaPage(m.acta_id).catch(() => null);
      if (page?.venue) {
        await db.from("fcf_cache").upsert({ key: `venue:${m.acta_id}`, data: page, fetched_at: new Date().toISOString() }).then(() => {}, () => {});
        return Response.json({ venue: page });
      }
      const home = m.home_id === cfg.team_id;
      const rival = rivalKey(home ? m.away : m.home);
      const { data: prev } = await db.from("convocations").select("rival, is_home, venue, address").eq("is_home", home).not("venue", "is", null)
        .order("match_date", { ascending: false }).order("id").range(0, 199);
      const hit = (prev ?? []).find((p) => home || rivalKey(p.rival as string) === rival);
      if (hit) return Response.json({ venue: { acta_id: m.acta_id, venue: hit.venue, address: hit.address, lat: null, lng: null }, stale: true, from: "convo" });
    }
    return Response.json({ error: `La FCF ara mateix no deixa consultar el camp i no en tinc cap de guardat per a aquest partit. Escriu-lo a mà. (${e instanceof Error ? e.message : e})` }, { status: 502 });
  }
}

/** L'adreça d'un camp, si algú ja l'ha escrita en una convocatòria amb el mateix camp. */
async function addressOf(db: ReturnType<typeof adminClient>, venue: string): Promise<string | null> {
  const { data } = await db.from("convocations").select("address").ilike("venue", venue.replace(/[%_\\]/g, "\\$&")).not("address", "is", null)
    .order("match_date", { ascending: false }).order("id").range(0, 0);
  return (data?.[0]?.address as string | undefined) ?? null;
}
