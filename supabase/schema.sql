-- =====================================================================
--  WELLNESS CE EUROPA · Base de dades
--  On s'enganxa: Supabase > SQL Editor > "New query" > enganxar-ho TOT > Run
--  Es pot tornar a executar sense perdre dades (no esborra res).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. TAULES
-- ---------------------------------------------------------------------

-- Persones de l'app (jugadores i staff). Només el nom visible: res més.
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  role         text not null check (role in ('coach', 'player')),
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  created_at   timestamptz not null default now()
);

-- Enllaç personal de cada jugadora (només el staff el pot llegir).
create table if not exists public.player_links (
  player_id  uuid primary key references public.profiles(id) on delete cascade,
  link_key   text not null,
  updated_at timestamptz not null default now()
);

-- Sessions (entrenaments i partits).
create table if not exists public.sessions (
  id           uuid primary key default gen_random_uuid(),
  session_date date not null,
  start_time   time,
  kind         text not null check (kind in ('Entrenament', 'Partit')),
  name         text not null check (char_length(trim(name)) between 1 and 80),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists sessions_date_idx on public.sessions (session_date desc, id);

-- Wellness: un per jugadora i sessió. La puntuació la calcula la base de dades.
create table if not exists public.wellness (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions(id) on delete cascade,
  player_id        uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  sleep            smallint not null check (sleep between 1 and 10),
  fatigue          smallint not null check (fatigue between 1 and 10),
  mood             smallint not null check (mood between 1 and 10),
  score            numeric(3,1) generated always as (round((sleep + fatigue + mood)::numeric / 3, 1)) stored,
  has_pain         boolean not null default false,
  pain_description text check (pain_description is null or char_length(pain_description) <= 500),
  notes            text check (notes is null or char_length(notes) <= 500),
  submitted_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint wellness_one_per_session unique (session_id, player_id),
  constraint wellness_pain_needs_text check (
    (has_pain and pain_description is not null and char_length(trim(pain_description)) > 0)
    or (not has_pain and pain_description is null)
  )
);
create index if not exists wellness_player_idx on public.wellness (player_id);

-- RPE: un per jugadora i sessió, de 0 a 10.
create table if not exists public.rpe (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references public.sessions(id) on delete cascade,
  player_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rpe          smallint not null check (rpe between 0 and 10),
  notes        text check (notes is null or char_length(notes) <= 500),
  submitted_at timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint rpe_one_per_session unique (session_id, player_id)
);
create index if not exists rpe_player_idx on public.rpe (player_id);

-- PROGRAMACIONS: regles de repetició ("Entrenament dilluns i dimecres a les 19:00").
-- Les sessions concretes es generen automàticament a partir d'aquestes regles.
create table if not exists public.session_rules (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(trim(name)) between 1 and 80),
  kind         text not null check (kind in ('Entrenament', 'Partit')),
  weekdays     smallint[] not null check (
                 cardinality(weekdays) between 1 and 7
                 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),   -- 1 = dilluns ... 7 = diumenge
  start_time   time,
  duration_min smallint check (duration_min between 1 and 300),
  start_date   date not null,
  end_date     date,
  active       boolean not null default true,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint session_rules_dates check (end_date is null or end_date >= start_date)
);

-- Sessions: durada prevista, de quina programació ve, i si s'ha cancel·lat.
alter table public.sessions add column if not exists duration_min smallint check (duration_min between 1 and 300);
alter table public.sessions add column if not exists rule_id uuid references public.session_rules(id) on delete set null;
alter table public.sessions add column if not exists cancelled boolean not null default false;
-- Una programació no pot generar dues sessions el mateix dia.
create unique index if not exists sessions_rule_date_uq on public.sessions (rule_id, session_date) where rule_id is not null;

-- MULTES: normes de l'equip amb el seu import, i les multes posades a cada persona
-- (jugadores o staff). Els imports es guarden en cèntims per evitar errors d'arrodoniment.
create table if not exists public.fine_rules (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(trim(name)) between 1 and 80),
  amount_cents integer not null check (amount_cents between 1 and 100000),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.fines (
  id           uuid primary key default gen_random_uuid(),
  person_id    uuid not null references public.profiles(id) on delete cascade,
  rule_id      uuid references public.fine_rules(id) on delete set null,
  reason       text not null check (char_length(trim(reason)) between 1 and 120),  -- es conserva encara que s'esborri la norma
  amount_cents integer not null check (amount_cents between 1 and 100000),
  fine_date    date not null default ((now() at time zone 'Europe/Madrid')::date),
  notes        text check (notes is null or char_length(notes) <= 300),
  paid         boolean not null default false,
  paid_at      timestamptz,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists fines_person_idx on public.fines (person_id);

-- RECORDATORIS: on enviar les notificacions de cada jugadora (un registre per mòbil).
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint   text not null unique check (char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

-- MULTES AUTOMÀTIQUES: quina norma s'aplica si no es fa el wellness (14:00) o l'RPE (00:00)
-- els dies d'entrenament. Una sola fila. "*_since": només s'apliquen a partir d'aquell moment.
create table if not exists public.auto_fine_settings (
  id               boolean primary key default true check (id),
  wellness_rule_id uuid references public.fine_rules(id) on delete set null,
  rpe_rule_id      uuid references public.fine_rules(id) on delete set null,
  wellness_since   timestamptz,
  rpe_since        timestamptz
);
insert into public.auto_fine_settings (id) values (true) on conflict do nothing;

-- Registre de multes automàtiques ja revisades: així, si el staff n'esborra una, no es torna a posar.
create table if not exists public.auto_fine_log (
  session_id uuid not null references public.sessions(id) on delete cascade,
  person_id  uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('wellness', 'rpe')),
  created_at timestamptz not null default now(),
  primary key (session_id, person_id, kind)
);
-- De quina sessió i de quin tipus és cada multa automàtica (per poder-la treure si cal).
alter table public.fines add column if not exists auto_session_id uuid references public.sessions(id) on delete set null;
alter table public.fines add column if not exists auto_kind text check (auto_kind in ('wellness', 'rpe'));
-- (multes automàtiques posades abans d'existir aquestes columnes: es relacionen pel registre)
update public.fines f set auto_session_id = l.session_id, auto_kind = l.kind
from public.auto_fine_log l join public.sessions s on s.id = l.session_id
where f.auto_session_id is null and f.person_id = l.person_id and f.fine_date = s.session_date
  and f.notes = 'Automàtica · ' || case l.kind when 'wellness' then 'wellness' else 'RPE' end || ' no fet · ' || s.name;

-- Termini per pagar: 2 setmanes. Si no s'ha pagat, es duplica (un sol cop). base_cents = l'import abans de duplicar.
alter table public.fines add column if not exists due_date date;
alter table public.fines add column if not exists doubled_at timestamptz;
alter table public.fines add column if not exists base_cents integer check (base_cents is null or base_cents between 1 and 100000);
-- Les multes que ja hi havia tenen 2 setmanes a partir d'ara (cap es duplica de cop en activar-ho).
select set_config('app.doubling', 'on', false);
update public.fines set due_date = greatest(fine_date, (now() at time zone 'Europe/Madrid')::date) + 14 where due_date is null;
select set_config('app.doubling', 'off', false);

-- Secrets interns (clau de les tasques programades i claus de les notificacions).
-- Ningú hi té accés des del navegador; només el servidor de l'app i la base de dades.
create table if not exists public.app_secrets (
  name  text primary key,
  value text not null
);
insert into public.app_secrets (name, value)
values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- ESTADÍSTIQUES DE LA FEDERACIÓ (FCF): equip, partits, jugadores i aparicions.
-- Les omple el servidor de l'app (dades públiques de fcf.cat); ningú les escriu des del navegador.
create table if not exists public.fcf_config (
  id         boolean primary key default true check (id),
  temporada  text not null default '22',        -- 2026-2027
  grup_id    text not null default '58162336',  -- Primera Divisió Femení Juvenil, Grup 1
  team_id    text not null default '44099634',  -- EUROPA, C.E. C
  team_match text not null default 'EUROPA',    -- com surt el nom de l'equip a les actes
  last_sync  timestamptz,
  last_error text
);
insert into public.fcf_config (id) values (true) on conflict do nothing;

create table if not exists public.fcf_matches (
  acta_id    text primary key,
  jornada    integer not null,
  kickoff    timestamp,
  home       text not null,
  away       text not null,
  home_goals integer,
  away_goals integer,
  is_home    boolean not null,
  closed     boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.fcf_players (
  fcf_id     text primary key,
  full_name  text not null,
  dorsal     text,
  profile_id uuid references public.profiles(id) on delete set null,   -- jugadora de l'app (si s'ha relacionat)
  matches    integer not null default 0,
  starts     integer not null default 0,
  goals      integer not null default 0,
  sanctions  integer not null default 0,
  updated_at timestamptz not null default now()
);
create unique index if not exists fcf_players_profile_uq on public.fcf_players (profile_id) where profile_id is not null;

create table if not exists public.fcf_appearances (
  acta_id text not null references public.fcf_matches(acta_id) on delete cascade,
  fcf_id  text not null references public.fcf_players(fcf_id) on delete cascade,
  titular boolean not null,
  dorsal  text,
  goals   integer not null default 0,
  primary key (acta_id, fcf_id)
);

-- NIVELL DE COMPROMÍS DE L'EQUIP (1, 2 o 3). Una sola fila.
create table if not exists public.team_settings (
  id               boolean primary key default true check (id),
  commitment_level smallint check (commitment_level between 1 and 3),
  updated_at       timestamptz not null default now()
);
insert into public.team_settings (id) values (true) on conflict do nothing;
-- Responsable de l'app (l'entrenador principal): l'únic que veu l'Anàlisi i les Plantilles.
-- Per defecte és el primer compte d'entrenador que es va crear.
alter table public.team_settings add column if not exists owner_id uuid references public.profiles(id) on delete set null;
-- Lliga interna: entrenaments mínims al mes perquè compti el promig.
alter table public.team_settings add column if not exists league_min_trainings smallint not null default 6
  check (league_min_trainings between 1 and 31);

-- Felicitació de Nadal del cos tècnic (la veuen les jugadores a l'inici del 24 al 26 de desembre).
alter table public.team_settings add column if not exists xmas_message text;
alter table public.team_settings drop constraint if exists team_settings_xmas_message_len;
alter table public.team_settings add constraint team_settings_xmas_message_len check (char_length(xmas_message) <= 20000);

-- ENEMIC INVISIBLE (amic invisible): el staff fa el sorteig i cadascú (jugadores i staff) només veu a qui fa el regal.
-- Ningú més (ni el staff) pot llegir les parelles: la taula no té cap política i només s'hi arriba amb les funcions.
create table if not exists public.secret_santa (
  giver_id    uuid primary key references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  constraint secret_santa_not_self check (giver_id <> receiver_id)
);
alter table public.team_settings add column if not exists santa_note text;
alter table public.team_settings drop constraint if exists team_settings_santa_note_len;
alter table public.team_settings add constraint team_settings_santa_note_len check (char_length(santa_note) <= 200);
alter table public.team_settings add column if not exists santa_drawn_at timestamptz;
-- Qui NO entra al sorteig (el staff ho tria a l'app; per defecte hi entren tots, jugadores i staff).
create table if not exists public.secret_santa_out (
  profile_id uuid primary key references public.profiles(id) on delete cascade
);

-- BRINDIS DE CAP D'ANY: cada persona de l'equip (jugadores i staff) brinda un cop per any, el 31 de desembre o l'1 de gener.
-- Sense polítiques: només s'hi arriba amb les funcions (es veu quants han brindat i, l'1 de gener, qui).
create table if not exists public.ny_toasts (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  year       smallint not null check (year between 2026 and 2100),
  created_at timestamptz not null default now(),
  primary key (profile_id, year)
);

-- LLIGA INTERNA: cada mes és una lliga nova (els punts compten només aquell mes).
-- "prev_rank" és la posició al final del dia anterior, per mostrar qui puja i qui baixa.
create table if not exists public.league_points (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  month      date not null check (extract(day from month) = 1),   -- primer dia del mes
  points     integer not null default 0 check (points between 0 and 100000),
  prev_rank  integer,
  updated_at timestamptz not null default now(),
  primary key (profile_id, month)
);
-- Entrenaments assistits aquell mes (els porta el staff). Promig = punts ÷ entrenaments.
alter table public.league_points add column if not exists trainings integer not null default 0 check (trainings between 0 and 100);

-- ASSISTÈNCIA: el staff passa llista (present / absent) a cada sessió.
create table if not exists public.attendance (
  session_id uuid not null references public.sessions(id) on delete cascade,
  player_id  uuid not null references public.profiles(id) on delete cascade,
  present    boolean not null,
  marked_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (session_id, player_id)
);
create index if not exists attendance_player_idx on public.attendance (player_id);

-- AVÍS DE BAIXA: la jugadora avisa des de l'app que no podrà venir a un entreno (als partits, no).
-- Es pot avisar o desfer fins a l'hora de l'entreno. El motiu és una categoria (i una nota curta
-- opcional); només el veuen ella i el staff. L'hora l'apunta el servidor.
create table if not exists public.absence_notices (
  session_id uuid not null references public.sessions(id) on delete cascade,
  player_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reason     text not null check (reason in ('estudis', 'malaltia', 'lesio', 'familia', 'viatge', 'altre_esport', 'altres')),
  note       text check (note is null or (char_length(note) <= 120 and note = btrim(note) and note !~ '[[:cntrl:]<>]')),
  created_at timestamptz not null default now(),
  primary key (session_id, player_id)
);
create index if not exists absence_notices_player_idx on public.absence_notices (player_id);
-- Motiu de l'absència (només una categoria, sense text lliure: dades mínimes).
alter table public.attendance add column if not exists reason text;
alter table public.attendance drop constraint if exists attendance_reason_check;
alter table public.attendance add constraint attendance_reason_check check (
  reason is null or (not present and reason in ('estudis', 'malaltia', 'lesio', 'familia', 'viatge', 'altre_esport', 'sense_avisar', 'altres'))
);

-- DORSALS (si no se'n posa cap, es fa servir el de la FCF)
create table if not exists public.player_numbers (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  dorsal     smallint not null check (dorsal between 0 and 99),
  updated_at timestamptz not null default now()
);

-- CONVOCATÒRIES: el staff les prepara; les jugadores només veuen les publicades.
create table if not exists public.convocations (
  id           uuid primary key default gen_random_uuid(),
  match_date   date not null,
  kickoff      time,
  meet_time    time,
  rival        text not null check (char_length(trim(rival)) between 1 and 80),
  is_home      boolean not null default true,
  competition  text check (competition is null or char_length(competition) <= 80),
  venue        text check (venue is null or char_length(venue) <= 120),
  address      text check (address is null or char_length(address) <= 200),
  kit          text check (kit is null or char_length(kit) <= 80),
  notes        text check (notes is null or char_length(notes) <= 500),
  published    boolean not null default false,
  published_at timestamptz,
  notified_at  timestamptz,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists convocations_date_idx on public.convocations (match_date);
-- Marcador en directe (el porta el staff durant el partit; en marcar un gol s'avisa l'equip).
alter table public.convocations add column if not exists live_us smallint check (live_us between 0 and 40);
alter table public.convocations add column if not exists live_them smallint check (live_them between 0 and 40);
alter table public.convocations add column if not exists live_final boolean not null default false;

create table if not exists public.convocation_players (
  convocation_id uuid not null references public.convocations(id) on delete cascade,
  player_id      uuid not null references public.profiles(id) on delete cascade,
  called         boolean not null,
  updated_at     timestamptz not null default now(),
  primary key (convocation_id, player_id)
);

-- QUI HA VIST LA CONVOCATÒRIA: quan la jugadora l'obre a l'app (només la primera vegada). Ho veu només el staff.
create table if not exists public.convocation_views (
  convocation_id uuid not null references public.convocations(id) on delete cascade,
  player_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  seen_at        timestamptz not null default now(),
  primary key (convocation_id, player_id)
);

-- MVP DEL PARTIT: les convocades voten la millor (un vot cadascuna, no a si mateixa). Els vots són secrets:
-- la jugadora només veu el seu; el resultat (només la guanyadora) surt l'endemà a les 12 h.
create table if not exists public.mvp_votes (
  convocation_id uuid not null references public.convocations(id) on delete cascade,
  voter_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  candidate_id   uuid not null references public.profiles(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (convocation_id, voter_id),
  constraint mvp_not_self check (candidate_id <> voter_id)
);

-- DINÀMICA D'EQUIP: el staff obre preguntes i les jugadores responen des de l'app de forma ANÒNIMA.
-- Les respostes no guarden ni qui ni quan (només el text o la nota de l'1 al 10). Una altra taula
-- només compta quantes n'ha enviat cada jugadora (màxim 3 per pregunta; 1 si és una nota) i no la veu el staff.
create table if not exists public.team_questions (
  id         uuid primary key default gen_random_uuid(),
  prompt     text not null check (length(btrim(prompt)) between 3 and 200),
  kind       text not null default 'text' check (kind in ('text', 'scale')),
  sort       smallint not null default 0 check (sort between 0 and 999),
  is_open    boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.team_answers (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.team_questions(id) on delete cascade,
  body        text check (body is null or length(btrim(body)) between 1 and 280),
  score       smallint check (score between 1 and 10),
  constraint team_answers_one check ((body is null) <> (score is null))
);
create table if not exists public.team_answer_marks (
  question_id uuid not null references public.team_questions(id) on delete cascade,
  player_id   uuid not null references public.profiles(id) on delete cascade,
  n           smallint not null default 1 check (n between 1 and 3),
  primary key (question_id, player_id)
);

-- JUGADORES AFEGIDES a una convocatòria (pujades d'un altre equip: Cadet A, Juvenil D...).
-- No tenen compte a l'app. Dades mínimes: nom, dorsal i equip d'on vénen.
create table if not exists public.convocation_guests (
  id             uuid primary key default gen_random_uuid(),
  convocation_id uuid not null references public.convocations(id) on delete cascade,
  name           text not null check (char_length(trim(name)) between 1 and 40),
  dorsal         smallint check (dorsal between 0 and 99),
  origin         text check (origin is null or char_length(origin) <= 30),
  created_at     timestamptz not null default now()
);
create index if not exists convocation_guests_idx on public.convocation_guests (convocation_id);

-- ONZE INICIAL (només staff): sistema i qui va a cada posició ({"0": id, "1": id, ...}).
create table if not exists public.convocation_lineups (
  convocation_id uuid primary key references public.convocations(id) on delete cascade,
  formation      text not null default '4-4-2' check (char_length(formation) between 1 and 12),
  slots          jsonb not null default '{}'::jsonb check (jsonb_typeof(slots) = 'object'),
  updated_at     timestamptz not null default now()
);
-- LESIONS: el staff marca qui està lesionada (des de / fins a). Dades mínimes: la nota és opcional.
create table if not exists public.injuries (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references public.profiles(id) on delete cascade,
  start_date date not null,
  end_date   date,
  note       text check (note is null or char_length(note) <= 200),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint injuries_dates check (end_date is null or end_date >= start_date)
);
create index if not exists injuries_player_idx on public.injuries (player_id, start_date);

-- ENTRENAMENTS A PART de les lesionades (recuperació, readaptació, fisio...): wellness abans
-- i RPE després. Un per jugadora i dia. Només si aquell dia consta com a lesionada.
create table if not exists public.rehab_entries (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  entry_date   date not null,
  kind         text not null default 'Recuperació' check (kind in ('Recuperació', 'Readaptació', 'Fisioteràpia', 'Gimnàs', 'Altres')),
  sleep        smallint check (sleep between 1 and 10),
  fatigue      smallint check (fatigue between 1 and 10),
  mood         smallint check (mood between 1 and 10),
  score        numeric(3,1) generated always as (round((sleep + fatigue + mood)::numeric / 3, 1)) stored,
  pain         smallint check (pain between 0 and 10),
  rpe          smallint check (rpe between 0 and 10),
  duration_min smallint check (duration_min between 1 and 300),
  load         integer generated always as (rpe * duration_min) stored,
  notes        text check (notes is null or char_length(notes) <= 500),
  wellness_at  timestamptz,
  rpe_at       timestamptz,
  updated_at   timestamptz not null default now(),
  constraint rehab_one_per_day unique (player_id, entry_date),
  constraint rehab_wellness_complete check ((sleep is null) = (fatigue is null) and (sleep is null) = (mood is null))
);

-- POSICIÓ DE CADA JUGADORA (per a la plantilla d'entrenament): PO, LT, CT, MC, INT, EXT, PT.
create table if not exists public.player_positions (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  position   text not null check (position in ('PO', 'LT', 'CT', 'MC', 'INT', 'EXT', 'PT')),
  updated_at timestamptz not null default now()
);

-- SOBRENOM DE CADA JUGADORA (surt a la plantilla d'entrenament en lloc del nom). Només el staff.
create table if not exists public.player_nicknames (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  nickname   text not null check (char_length(btrim(nickname)) between 1 and 20 and nickname = btrim(nickname) and nickname !~ '[[:cntrl:]<>]'),
  updated_at timestamptz not null default now()
);

-- FOTOS DE LES JUGADORES (retallades, sense fons) per a la convocatòria, el perfil i la story.
-- Les puja el staff (amb el permís de la jugadora i de la família); les veu només l'equip.
-- «thumb» és la versió petita (del cap a la cintura) per a les llistes.
create table if not exists public.player_photos (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  cutout     text not null check (cutout like 'data:image/%' and octet_length(cutout) < 900000),
  thumb      text not null check (thumb like 'data:image/%' and octet_length(thumb) < 250000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null
);
-- «avatar»: el cap i les espatlles (quadrat, es veu en rodó a la salutació), col·locat a part pel staff.
alter table public.player_photos add column if not exists avatar text
  check (avatar is null or (avatar like 'data:image/%' and octet_length(avatar) < 120000));

-- «poster_cutout»: la foto del cartell de la convocatòria (es pot mantenir encara que es canviï la de l'app).
-- La primera vegada s'hi copia la foto que hi havia.
alter table public.player_photos add column if not exists poster_cutout text
  check (poster_cutout is null or (poster_cutout like 'data:image/%' and octet_length(poster_cutout) < 900000));
update public.player_photos set poster_cutout = cutout where poster_cutout is null;

-- CALENDARI AL MÒBIL: un enllaç secret per persona per subscriure's als entrenos i partits (sense noms).
-- Només el llegeix el servidor (per fer el calendari); cadascú obté el seu amb my_calendar_token().
create table if not exists public.calendar_tokens (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  token      text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- ACTES DE REFERÈNCIA DEL RIVAL: actes de temporades passades que enganxa el staff (de la FCF, públiques),
-- per saber quines jugadores del rival ja hi eren l'any passat. Només el servidor hi accedeix.
create table if not exists public.rival_ref_actas (
  id         uuid primary key default gen_random_uuid(),
  rival_key  text not null check (char_length(rival_key) between 1 and 120),
  acta_id    text not null check (acta_id ~ '^[0-9]{1,12}$'),
  team       text not null check (char_length(team) between 1 and 120),
  label      text check (label is null or char_length(label) <= 60),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 200000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (rival_key, acta_id)
);

-- GOOGLE DRIVE: el permís perquè els vídeos de talls es pugin sols al Drive del staff que l'ha connectat.
-- Només el fa servir el servidor (ningú el pot llegir des de l'app). Només dona accés als fitxers que crea l'app.
create table if not exists public.google_drive_links (
  profile_id    uuid primary key references public.profiles(id) on delete cascade,
  refresh_token text not null check (char_length(refresh_token) between 10 and 2000),
  folder_id     text check (folder_id is null or char_length(folder_id) <= 200),
  created_at    timestamptz not null default now()
);
-- Connexió en curs (dura 10 minuts): lliga la tornada de Google amb qui l'ha començada.
create table if not exists public.oauth_states (
  state      text primary key check (state ~ '^[0-9a-f]{64}$'),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  back       text check (back is null or (char_length(back) <= 300 and back like '/entrenador/%')),
  expires_at timestamptz not null
);

-- MINUTS JUGATS: el staff els apunta en directe durant el partit (entra / surt). Cada jugadora veu els seus.
create table if not exists public.match_minutes (
  convocation_id uuid not null references public.convocations(id) on delete cascade,
  player_id      uuid not null references public.profiles(id) on delete cascade,
  minutes        smallint not null check (minutes between 0 and 130),
  started        boolean not null default false,
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid() references public.profiles(id) on delete set null,
  primary key (convocation_id, player_id)
);

-- COM VOL QUE LA SALUDI L'APP: cada persona del staff tria el nom («Rose», «Míster»...).
-- Només ho veu i ho canvia ella mateixa.
create table if not exists public.staff_greetings (
  profile_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  greeting   text not null check (char_length(btrim(greeting)) between 1 and 30 and greeting = btrim(greeting) and greeting !~ '[[:cntrl:]<>]'),
  updated_at timestamptz not null default now()
);

-- PLANTILLA D'ENTRENAMENT: privada de qui la fa (ni la resta del staff la veu).
-- "players" = estat de cada jugadora aquell dia; "tasks" = llista de tasques amb el seu dibuix.
create table if not exists public.training_plans (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  session_id   uuid references public.sessions(id) on delete set null,
  plan_date    date not null,
  start_time   time,
  session_no   text check (session_no is null or char_length(session_no) <= 20),
  jornada      text check (jornada is null or char_length(jornada) <= 40),
  rival        text check (rival is null or char_length(rival) <= 80),
  microcycle   text check (microcycle is null or char_length(microcycle) <= 40),
  mesocycle    text check (mesocycle is null or char_length(mesocycle) <= 40),
  duration_min smallint check (duration_min between 1 and 400),
  contents     text[] not null default '{}',
  observations text check (observations is null or char_length(observations) <= 600),
  score_notes  text check (score_notes is null or char_length(score_notes) <= 600),
  players      jsonb not null default '{}'::jsonb check (jsonb_typeof(players) = 'object'),
  tasks        jsonb not null default '[]'::jsonb check (jsonb_typeof(tasks) = 'array' and octet_length(tasks::text) < 4000000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists training_plans_owner_idx on public.training_plans (owner_id, plan_date desc);

-- BIBLIOTECA DE TASQUES: les tasques que el responsable guarda per reutilitzar-les (dibuix, normes...).
-- Privada de qui la fa, com les plantilles. «uses» compta quantes vegades s'ha fet servir.
create table if not exists public.task_library (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  type         text not null default '' check (char_length(type) <= 60),
  contents     text[] not null default '{}' check (cardinality(contents) <= 10),
  task         jsonb not null check (jsonb_typeof(task) = 'object' and octet_length(task::text) < 1500000),
  uses         integer not null default 0 check (uses >= 0),
  last_used_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists task_library_owner_idx on public.task_library (owner_id, uses desc);
-- Motiu de les baixes de la plantilla: {id_jugadora: motiu}
alter table public.training_plans add column if not exists reasons jsonb not null default '{}'::jsonb;
alter table public.training_plans drop constraint if exists training_plans_reasons_check;
alter table public.training_plans add constraint training_plans_reasons_check
  check (jsonb_typeof(reasons) = 'object' and octet_length(reasons::text) < 8000);
-- Jugadores afegides a mà en una plantilla (no són del club a l'app): [{id, name, pos, status}]
alter table public.training_plans add column if not exists guests jsonb not null default '[]'::jsonb;
alter table public.training_plans drop constraint if exists training_plans_guests_check;
alter table public.training_plans add constraint training_plans_guests_check
  check (jsonb_typeof(guests) = 'array' and jsonb_array_length(guests) <= 40 and octet_length(guests::text) < 8000);

-- ANÀLISI DE PARTITS (només qui la fa). El vídeo NO es puja: es queda al dispositiu (o és un
-- enllaç de YouTube). Aquí només es guarden les marques (temps, acció, jugadora, zona...).
-- Temps: "t" és el rellotge del partit en segons; al vídeo és t + video_offset.
create table if not exists public.analysis_matches (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  convocation_id uuid references public.convocations(id) on delete set null,
  title          text not null check (char_length(trim(title)) between 1 and 120),
  match_date     date not null,
  rival          text check (rival is null or char_length(rival) <= 80),
  is_home        boolean not null default true,
  goals_for      smallint check (goals_for between 0 and 99),
  goals_against  smallint check (goals_against between 0 and 99),
  video_source   text check (video_source in ('file', 'youtube')),
  video_ref      text check (video_ref is null or char_length(video_ref) <= 300),
  video_offset   numeric(8,2) not null default 0,
  h1_start       numeric(8,2) not null default 0,
  h2_start       numeric(8,2),
  notes          text check (notes is null or char_length(notes) <= 2000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists analysis_matches_owner_idx on public.analysis_matches (owner_id, match_date desc);
-- Tipus d'anàlisi: un partit nostre o un vídeo d'un rival (scouting).
alter table public.analysis_matches add column if not exists kind text not null default 'own' check (kind in ('own', 'rival'));
-- Vídeo: fitxer del dispositiu, YouTube o enllaç de Veo (en aquest cas video_ref és l'enllaç).
alter table public.analysis_matches drop constraint if exists analysis_matches_video_source_check;
alter table public.analysis_matches add constraint analysis_matches_video_source_check check (video_source in ('file', 'youtube', 'veo', 'link'));
-- «link»: qualsevol altre enllaç (Vimeo, Google Drive, Dropbox, un fitxer .mp4…). Els enllaços poden ser llargs.
alter table public.analysis_matches drop constraint if exists analysis_matches_video_ref_check;
alter table public.analysis_matches add constraint analysis_matches_video_ref_check check (video_ref is null or char_length(video_ref) <= 1000);

-- INFORME DEL RIVAL (scouting): un per rival i partit. "fields" = sistema, jugadores clau, punts forts...
create table if not exists public.rival_scouting (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rival_key  text not null check (char_length(rival_key) between 1 and 80),
  rival_name text not null check (char_length(rival_name) between 1 and 80),
  match_date date not null,
  fields     jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) < 100000),
  updated_at timestamptz not null default now(),
  constraint rival_scouting_one unique (owner_id, rival_key, match_date)
);

-- PISSARRA TÀCTICA (només el responsable): escenes amb fitxes, dibuixos i animació (fotogrames).
create table if not exists public.tactic_boards (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title      text not null check (char_length(trim(title)) between 1 and 120),
  rival_key  text check (rival_key is null or char_length(rival_key) <= 80),
  match_date date,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 1500000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tactic_boards_owner_idx on public.tactic_boards (owner_id, updated_at desc);

-- PLANNING DE LA SETMANA: el staff el prepara; les jugadores només veuen els publicats.
-- "days" = 7 dies (de dilluns a diumenge): {rest: bool, items: [{t, e, icon, text}]}.
create table if not exists public.weekly_plans (
  week_start   date primary key check (extract(isodow from week_start) = 1),
  days         jsonb not null default '[]'::jsonb check (jsonb_typeof(days) = 'array' and jsonb_array_length(days) = 7 and octet_length(days::text) < 30000),
  footer       text check (footer is null or char_length(footer) <= 300),
  published    boolean not null default false,
  published_at timestamptz,
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- ENTRENO PENJAT A L'APP: còpia del full de la plantilla perquè el vegin les jugadores.
-- Sense dades de salut: només hi surten les disponibles (cap lesió, baixa ni motiu).
create table if not exists public.published_trainings (
  plan_id      uuid primary key references public.training_plans(id) on delete cascade,
  plan_date    date not null,
  data         jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 4500000),
  published_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists published_trainings_date_idx on public.published_trainings (plan_date desc, plan_id);

-- PETOS: cada dia d'entreno o partit una jugadora els porta, per ordre de dorsal.
-- Si aquell dia no hi és (absent a la llista o lesionada), li toca a la següent.
create table if not exists public.bib_settings (
  id           boolean primary key default true check (id),
  start_date   date,
  start_player uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);
-- Comença el 22/10/2026 amb el dorsal 9 (si encara no s'havia configurat).
insert into public.bib_settings (id, start_date, start_player)
select true, date '2026-10-22', coalesce(
  (select p.id from public.profiles p left join public.player_numbers n on n.profile_id = p.id
   where p.role = 'player' and coalesce(n.dorsal::text, (select f.dorsal from public.fcf_players f where f.profile_id = p.id limit 1)) = '9'
   order by p.created_at, p.id limit 1),
  (select p.id from public.profiles p where p.role = 'player' and p.display_name ilike 'laura av%' order by p.created_at, p.id limit 1))
on conflict (id) do nothing;
-- Canvis a mà d'un dia concret (qui els porta aquell dia). La resta segueix l'ordre a partir d'ella.
create table if not exists public.bib_overrides (
  day        date primary key,
  player_id  uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);

-- DORSALS DELS PETOS: el número fix de cada jugadora per a l'ordre dels petos (no canvia encara que a la
-- convocatòria porti un altre dorsal). Si una jugadora no en té, s'agafa el dorsal normal.
create table if not exists public.bib_numbers (
  player_id  uuid primary key references public.profiles(id) on delete cascade,
  dorsal     smallint not null unique check (dorsal between 0 and 99),
  updated_at timestamptz not null default now()
);

-- ESCUTS D'ALTRES EQUIPS (p. ex. rivals d'amistosos que no són del nostre grup). Els posa el staff:
-- o el nom del fitxer de l'escut de la FCF (files.fcf.cat) o una imatge petita pujada. Són dades públiques del club.
create table if not exists public.team_crests (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 80 and name !~ '[[:cntrl:]<>]'),
  name_key   text generated always as (lower(btrim(name))) stored unique,
  fcf_file   text check (fcf_file is null or fcf_file ~ '^[A-Za-z0-9_.-]{3,120}\.(png|jpe?g|gif|webp)$'),
  image      text check (image is null or (image ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' and octet_length(image) < 200000)),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint team_crests_one_source check ((fcf_file is null) <> (image is null))
);

-- REUNIONS INDIVIDUALS: el staff fa una ronda (p. ex. 15 min amb cada jugadora) amb les seves franges.
-- Cada jugadora només veu la seva reunió, i només quan la ronda està publicada. Sense notes: només dia i hora.
create table if not exists public.meeting_rounds (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 1 and 80 and title !~ '[[:cntrl:]<>]'),
  duration_min smallint not null default 15 check (duration_min between 5 and 60),
  published    boolean not null default false,
  published_at timestamptz,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create table if not exists public.meeting_slots (
  id         uuid primary key default gen_random_uuid(),
  round_id   uuid not null references public.meeting_rounds(id) on delete cascade,
  day        date not null,
  start_time time not null,
  player_id  uuid references public.profiles(id) on delete set null,
  done       boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint meeting_slots_one_time unique (round_id, day, start_time)
);
create unique index if not exists meeting_slots_one_player on public.meeting_slots (round_id, player_id) where player_id is not null;
create index if not exists meeting_slots_player_idx on public.meeting_slots (player_id, day);

-- GRUPS DE MATERIAL I PORTERIA: cada setmana (de dilluns a diumenge) un grup porta el material i un altre
-- les porteries, i es va rotant (material 4 → 1 → 2 → 3…, porteria 1 → 2 → 3 → 4…).
create table if not exists public.duty_groups (
  player_id  uuid primary key references public.profiles(id) on delete cascade,
  grp        smallint not null check (grp between 1 and 8),
  updated_at timestamptz not null default now()
);
create table if not exists public.duty_settings (
  id              boolean primary key default true check (id),
  groups          smallint not null default 4 check (groups between 2 and 8),
  anchor_week     date not null default date '2026-10-26' check (extract(isodow from anchor_week) = 1),
  anchor_material smallint not null default 4 check (anchor_material between 1 and 8),
  anchor_goal     smallint not null default 1 check (anchor_goal between 1 and 8),
  updated_at      timestamptz not null default now(),
  constraint duty_settings_in_range check (anchor_material <= groups and anchor_goal <= groups)
);
-- La setmana del 26/10/2026: material el grup 4 i porteria el grup 1.
insert into public.duty_settings (id) values (true) on conflict (id) do nothing;
-- Responsable de cada grup ({"1": "nom", ...}).
alter table public.duty_settings add column if not exists labels jsonb not null default '{}'::jsonb;
alter table public.duty_settings drop constraint if exists duty_settings_labels_check;
alter table public.duty_settings add constraint duty_settings_labels_check check (jsonb_typeof(labels) = 'object' and octet_length(labels::text) < 2000);


-- BIG DATA DE LA LLIGA: actes de la FCF ja llegides (dades públiques), perquè no calgui baixar-les cada cop.
-- Només hi escriu i en llegeix el servidor (sense polítiques: cap usuari hi té accés directe).
create table if not exists public.fcf_league_actas (
  acta_id    text primary key check (acta_id ~ '^[0-9]{1,12}$'),
  grup_id    text not null check (grup_id ~ '^[0-9]{1,12}$'),
  jornada    smallint,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 200000),
  fetched_at timestamptz not null default now()
);
create index if not exists fcf_league_actas_grup_idx on public.fcf_league_actas (grup_id);

-- Còpia de l'última resposta bona de la FCF (partits del grup, golejadores, sancions, camps),
-- per si la FCF deixa de respondre. Només el servidor (sense polítiques).
create table if not exists public.fcf_cache (
  key        text primary key check (char_length(key) between 1 and 120),
  data       jsonb not null check (octet_length(data::text) < 2000000),
  fetched_at timestamptz not null default now()
);

-- AVISOS AUTOMÀTICS (petos, material, quedada, resum del staff): quins ja s'han enviat,
-- perquè cada un surti només una vegada. Només el servidor (sense polítiques).
create table if not exists public.push_log (
  key     text primary key check (char_length(key) between 1 and 100),
  sent_at timestamptz not null default now()
);

-- Jugadores en seguiment (possibles fitxatges). Només el responsable. Dades mínimes: nom, equip i una nota.
create table if not exists public.scouting_targets (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  fcf_id     text not null check (fcf_id ~ '^[0-9]{1,12}$'),
  name       text not null check (char_length(trim(name)) between 1 and 80),
  team       text check (team is null or char_length(team) <= 80),
  status     text not null default 'seguiment' check (status in ('seguiment', 'contactar', 'descartada')),
  note       text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scouting_targets_one unique (owner_id, fcf_id)
);

-- CORRECCIONS: coses a corregir de l'equip o de jugadores, amb clips del vídeo.
create table if not exists public.corrections (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title       text not null check (char_length(trim(title)) between 1 and 120),
  category    text not null default 'Equip' check (category in ('Atac', 'Defensa', 'Transicions', 'ABP', 'Porteria', 'Individual', 'Equip')),
  description text check (description is null or char_length(description) <= 2000),
  status      text not null default 'pendent' check (status in ('pendent', 'treballant', 'corregit')),
  player_ids  uuid[] not null default '{}',
  event_ids   uuid[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists corrections_owner_idx on public.corrections (owner_id, status, created_at desc);

-- Desfasament propi de la 2a part (si el vídeo inclou el descans o són dos vídeos).
alter table public.analysis_matches add column if not exists video_offset_h2 numeric(8,2);

create table if not exists public.analysis_events (
  id         uuid primary key default gen_random_uuid(),
  match_id   uuid not null references public.analysis_matches(id) on delete cascade,
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  t          numeric(8,2) not null check (t >= 0),
  pre_s      smallint not null default 5 check (pre_s between 0 and 120),
  post_s     smallint not null default 5 check (post_s between 0 and 120),
  action     text not null check (char_length(trim(action)) between 1 and 40),
  category   text check (category is null or char_length(category) <= 30),
  color      text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  team       text not null default 'us' check (team in ('us', 'rival')),
  player_id  uuid references public.profiles(id) on delete set null,
  result     text check (result in ('ok', 'ko')),
  zx         numeric(5,2) check (zx between 0 and 100),
  zy         numeric(5,2) check (zy between 0 and 100),
  notes      text check (notes is null or char_length(notes) <= 500),
  drawing    jsonb check (drawing is null or (jsonb_typeof(drawing) = 'array' and octet_length(drawing::text) < 200000)),
  created_at timestamptz not null default now()
);
create index if not exists analysis_events_match_idx on public.analysis_events (match_id, t, id);

-- Panell de botons de cada analista (accions, colors i segons abans/després).
create table if not exists public.analysis_buttons (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  label      text not null check (char_length(trim(label)) between 1 and 40),
  category   text check (category is null or char_length(category) <= 30),
  color      text not null default '#0a2ea0' check (color ~ '^#[0-9a-fA-F]{6}$'),
  pre_s      smallint not null default 5 check (pre_s between 0 and 120),
  post_s     smallint not null default 5 check (post_s between 0 and 120),
  ask_player boolean not null default true,
  ask_result boolean not null default false,
  ask_zone   boolean not null default false,
  sort       smallint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists analysis_buttons_owner_idx on public.analysis_buttons (owner_id, sort);

-- Equipació de la pissarra: 1a (blanca), 2a (blava) o 3a (vermella). La portera sempre de groc.
alter table public.convocation_lineups add column if not exists kit text not null default 'home' check (kit in ('home', 'away', 'third'));
alter table public.convocation_lineups drop constraint if exists convocation_lineups_kit_check;
alter table public.convocation_lineups add constraint convocation_lineups_kit_check check (kit in ('home', 'away', 'third'));

-- RPE: durada real i càrrega (RPE x minuts, en unitats arbitràries) calculada per la base de dades.
alter table public.rpe add column if not exists duration_min smallint check (duration_min between 1 and 300);
alter table public.rpe add column if not exists load integer generated always as (rpe * duration_min) stored;
-- Nota de l'entreno que posa la jugadora (1-10): com ha anat la sessió per a ella.
alter table public.rpe add column if not exists rating smallint check (rating between 1 and 10);
alter table public.rehab_entries add column if not exists rating smallint check (rating between 1 and 10);

-- ---------------------------------------------------------------------
-- 2. HORES AUTOMÀTIQUES: la jugadora no les pot posar ni canviar
-- ---------------------------------------------------------------------
create or replace function public.stamp_submission()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_at := now();
    new.updated_at   := now();
  else
    new.submitted_at := old.submitted_at;
    new.updated_at   := now();
    new.player_id    := old.player_id;   -- no es pot "regalar" el registre a una altra
    new.session_id   := old.session_id;  -- ni moure'l d'una sessió a una altra
  end if;
  return new;
end $$;

drop trigger if exists wellness_stamp on public.wellness;
create trigger wellness_stamp before insert or update on public.wellness
  for each row execute function public.stamp_submission();

drop trigger if exists rpe_stamp on public.rpe;
create trigger rpe_stamp before insert or update on public.rpe
  for each row execute function public.stamp_submission();

-- Multes: l'hora de pagament la posa el servidor quan es marca com a pagada.
-- El termini (2 setmanes des de la multa, o des d'avui si té data antiga) i el duplicat també
-- els posa el servidor: només la funció de duplicar els pot canviar.
create or replace function public.stamp_fine()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.paid_at := case when new.paid then now() end;
    new.due_date := greatest(new.fine_date, (now() at time zone 'Europe/Madrid')::date) + 14;
    new.doubled_at := null;
    new.base_cents := null;
  else
    if new.paid is distinct from old.paid then
      new.paid_at := case when new.paid then now() end;
    else
      new.paid_at := old.paid_at;
    end if;
    if coalesce(current_setting('app.doubling', true), '') <> 'on' then
      new.due_date := old.due_date;
      new.doubled_at := old.doubled_at;
      new.base_cents := old.base_cents;
    end if;
  end if;
  return new;
end $$;

-- Duplica les multes no pagades que han passat el termini (un sol cop). La crida la base de dades cada hora.
create or replace function public.double_overdue_fines()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  perform set_config('app.doubling', 'on', true);
  update public.fines
     set base_cents = amount_cents, amount_cents = least(amount_cents * 2, 100000), doubled_at = now()
   where not paid and doubled_at is null and due_date < (now() at time zone 'Europe/Madrid')::date;
  get diagnostics n = row_count;
  perform set_config('app.doubling', 'off', true);
  return n;
end $$;

drop trigger if exists fines_stamp on public.fines;
create trigger fines_stamp before insert or update on public.fines
  for each row execute function public.stamp_fine();

-- Multes automàtiques: quan es tria (o es canvia) la norma, es comença a comptar des d'ara,
-- perquè no es multin dies anteriors.
create or replace function public.stamp_auto_fine_settings()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.wellness_rule_id is distinct from old.wellness_rule_id then
    new.wellness_since := case when new.wellness_rule_id is null then null else now() end;
  else
    new.wellness_since := old.wellness_since;
  end if;
  if new.rpe_rule_id is distinct from old.rpe_rule_id then
    new.rpe_since := case when new.rpe_rule_id is null then null else now() end;
  else
    new.rpe_since := old.rpe_since;
  end if;
  return new;
end $$;

drop trigger if exists auto_fine_settings_stamp on public.auto_fine_settings;
create trigger auto_fine_settings_stamp before update on public.auto_fine_settings
  for each row execute function public.stamp_auto_fine_settings();

-- ---------------------------------------------------------------------
-- 3. FUNCIONS D'AJUDA PER A LA SEGURETAT
-- ---------------------------------------------------------------------
create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach');
$$;

create or replace function public.is_player()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'player');
$$;

-- Una sessió només es pot omplir/editar el mateix dia (hora d'Europa/Madrid).
create or replace function public.session_is_open(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions
    where id = sid and not cancelled and session_date = (now() at time zone 'Europe/Madrid')::date
  );
$$;

-- WELLNESS: es pot omplir tot el dia de la sessió (hora de Barcelona).
-- Els dies d'ENTRENAMENT el termini és a les 14:00: després encara es pot fer
-- ("fora de termini"), però la multa automàtica s'aplica igualment.
create or replace function public.wellness_open_at(sid uuid, at_local timestamp)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions
    where id = sid and not cancelled and session_date = at_local::date
  );
$$;

create or replace function public.wellness_is_open(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.wellness_open_at(sid, (now() at time zone 'Europe/Madrid'));
$$;

-- RPE: es pot omplir el dia de la sessió i, fora de termini, també l'endemà (fins a les 23:59).
-- Si és un entrenament i es fa després de les 00:00, la multa automàtica s'aplica igualment.
create or replace function public.rpe_open_at(sid uuid, at_local timestamp)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions
    where id = sid and not cancelled and session_date in (at_local::date, at_local::date - 1)
  );
$$;

create or replace function public.rpe_is_open(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.rpe_open_at(sid, (now() at time zone 'Europe/Madrid'));
$$;

-- GENERACIÓ AUTOMÀTICA: crea les sessions de les programacions actives per als
-- propers 42 dies. L'app la crida cada vegada que algú obre el calendari, així no
-- cal cap tasca programada. Mai crea duplicats (índex únic programació + dia).
create or replace function public.generate_rule_sessions_internal()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  horizon date := today + 42;
  n integer;
begin
  insert into public.sessions (session_date, start_time, kind, name, duration_min, rule_id, created_by)
  select d::date, r.start_time, r.kind, r.name, r.duration_min, r.id, r.created_by
  from public.session_rules r
  cross join lateral generate_series(
    greatest(r.start_date, today)::timestamp,
    least(coalesce(r.end_date, horizon), horizon)::timestamp,
    interval '1 day') as d
  where r.active and extract(isodow from d)::smallint = any (r.weekdays)
  on conflict (rule_id, session_date) where rule_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.generate_rule_sessions()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not ((select public.is_coach()) or (select public.is_player())) then
    return 0;
  end if;
  return public.generate_rule_sessions_internal();
end $$;

-- Pot de multes de l'equip: només totals, sense dir de qui són.
-- Així una jugadora pot veure el total sense veure les multes de les altres.
create or replace function public.fines_summary()
returns table (total_cents bigint, paid_cents bigint, pending_cents bigint, fines_count bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_cents), 0),
         coalesce(sum(amount_cents) filter (where paid), 0),
         coalesce(sum(amount_cents) filter (where not paid), 0),
         count(*)
  from public.fines
  where (select public.is_coach()) or (select public.is_player());
$$;

-- MULTES AUTOMÀTIQUES. La crida la base de dades sola cada 15 minuts.
-- Per a cada sessió d'ENTRENAMENT dels últims dies (no cancel·lada) i cada jugadora:
--   · sense wellness enviat abans de les 14:00 del dia de la sessió  -> multa de la norma triada
--   · sense RPE enviat abans de les 00:00 (final del dia de la sessió) -> multa de la norma triada
-- Si es fa tard (fora de termini), la multa es posa igualment: compta l'hora d'enviament.
-- Mai multa: sessions o jugadores creades després del límit, ni límits anteriors a
-- quan es va activar la norma. Cada cas es revisa una sola vegada (auto_fine_log).
create or replace function public.apply_auto_fines()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  now_local timestamp := now() at time zone 'Europe/Madrid';
  cfg public.auto_fine_settings;
  rule public.fine_rules;
  k text;
  n integer := 0;
  added integer;
begin
  perform public.generate_rule_sessions_internal();
  select * into cfg from public.auto_fine_settings where id;
  foreach k in array array['wellness', 'rpe'] loop
    select * into rule from public.fine_rules
      where id = case k when 'wellness' then cfg.wellness_rule_id else cfg.rpe_rule_id end;
    continue when rule.id is null;
    with due as (
      select s.id as sid, s.name, s.session_date, p.id as pid,
             case k when 'wellness' then (s.session_date + time '14:00') else (s.session_date + 1)::timestamp end as deadline
      from public.sessions s
      cross join public.profiles p
      where s.kind = 'Entrenament' and not s.cancelled
        and s.session_date between now_local::date - 3 and now_local::date
        and p.role = 'player'
    ), missing as (
      select d.* from due d
      where d.deadline <= now_local
        and d.deadline > (case k when 'wellness' then cfg.wellness_since else cfg.rpe_since end at time zone 'Europe/Madrid')
        and (select created_at from public.sessions where id = d.sid) < (d.deadline at time zone 'Europe/Madrid')
        and (select created_at from public.profiles where id = d.pid) < (d.deadline at time zone 'Europe/Madrid')
        and (k <> 'wellness' or not exists (select 1 from public.wellness w where w.session_id = d.sid and w.player_id = d.pid
                                             and w.submitted_at < (d.deadline at time zone 'Europe/Madrid')))
        and (k <> 'rpe' or not exists (select 1 from public.rpe r where r.session_id = d.sid and r.player_id = d.pid
                                        and r.submitted_at < (d.deadline at time zone 'Europe/Madrid')))
        -- Si a la llista consta com a absent, no hi ha multa de l'RPE (la del wellness, sí).
        and (k <> 'rpe' or not exists (select 1 from public.attendance a where a.session_id = d.sid and a.player_id = d.pid and not a.present))
        -- Si ha avisat des de l'app que no vindria (abans del termini), cap de les dues.
        and not exists (select 1 from public.absence_notices an where an.session_id = d.sid and an.player_id = d.pid
                        and an.created_at < (d.deadline at time zone 'Europe/Madrid'))
    ), logged as (
      insert into public.auto_fine_log (session_id, person_id, kind)
      select sid, pid, k from missing
      on conflict do nothing
      returning session_id, person_id
    )
    insert into public.fines (person_id, rule_id, reason, amount_cents, fine_date, notes, auto_session_id, auto_kind)
    select l.person_id, rule.id, rule.name, rule.amount_cents, m.session_date,
           'Automàtica · ' || case k when 'wellness' then 'wellness' else 'RPE' end || ' no fet · ' || m.name,
           m.sid, k
    from logged l join missing m on m.sid = l.session_id and m.pid = l.person_id;
    get diagnostics added = row_count;
    n := n + added;
  end loop;
  return n;
end $$;

-- RECORDATORI DE LES 7:30. La base de dades la crida a les 5:30 i a les 6:30 (UTC) i
-- només actua quan a Barcelona són les 7 (així funciona a l'hivern i a l'estiu).
-- Si avui hi ha entrenament, demana a l'app que enviï les notificacions.
create or replace function public.send_wellness_reminder()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  if extract(hour from (now() at time zone 'Europe/Madrid')) <> 7 then
    return;
  end if;
  perform public.generate_rule_sessions_internal();
  if not exists (
    select 1 from public.sessions
    where session_date = (now() at time zone 'Europe/Madrid')::date and kind = 'Entrenament' and not cancelled
  ) then
    return;
  end if;
  select value into secret from public.app_secrets where name = 'cron_secret';
  perform net.http_post(
    url := 'https://wellness-europa.vercel.app/api/cron/reminders',   -- si canvieu d'adreça, canvieu-la aquí
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret)
  );
end $$;

-- AVISOS AUTOMÀTICS: cada 15 minuts la base de dades avisa el servidor, que decideix si toca
-- enviar res (petos la vigília, material dilluns, quedada 2 h abans, resum del staff diumenge).
create or replace function public.trigger_auto_push()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select value into secret from public.app_secrets where name = 'cron_secret';
  perform net.http_post(
    url := 'https://wellness-europa.vercel.app/api/cron/avisos',   -- si canvieu d'adreça, canvieu-la aquí
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret)
  );
end $$;

-- ESTADÍSTIQUES FCF: la base de dades demana al servidor de l'app que les actualitzi.
create or replace function public.trigger_fcf_sync()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select value into secret from public.app_secrets where name = 'cron_secret';
  perform net.http_post(
    url := 'https://wellness-europa.vercel.app/api/cron/fcf',   -- si canvieu d'adreça, canvieu-la aquí
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    timeout_milliseconds := 60000
  );
end $$;

-- LLIGA INTERNA ---------------------------------------------------------
-- Cada mes és una lliga nova. Promig = punts ÷ entrenaments assistits. Per classificar-se
-- calen com a mínim N entrenaments al mes (team_settings.league_min_trainings, per defecte 6).
-- Ordre: primer les classificades pel promig (empat: més punts); després la resta.
create or replace function public.league_month()
returns date language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'Europe/Madrid')::date;
$$;

create or replace function public.league_min()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select league_min_trainings from public.team_settings where id), 6);
$$;

-- Classificació d'un mes (per defecte, l'actual) per a tot l'equip: nom, punts, entrenaments
-- i promig; res més. "rank" només per a les classificades (empats = mateixa posició).
drop function if exists public.league_table(date);
create or replace function public.league_table(m date default null)
returns table (profile_id uuid, display_name text, points integer, trainings integer, average numeric,
               qualified boolean, rank integer, prev_rank integer, min_trainings integer)
language sql stable security definer set search_path = '' as $$
  with base as (
    select p.id, p.display_name, coalesce(l.points, 0) as points, coalesce(l.trainings, 0) as trainings, l.prev_rank,
           case when coalesce(l.trainings, 0) > 0 then round(coalesce(l.points, 0)::numeric / l.trainings, 4) end as average,
           coalesce(l.trainings, 0) >= public.league_min() as qualified
    from public.profiles p
    left join public.league_points l on l.profile_id = p.id and l.month = coalesce(m, public.league_month())
    where p.role = 'player' and ((select public.is_coach()) or (select public.is_player()))
  )
  select id, display_name, points, trainings, average, qualified,
         case when qualified then (rank() over (partition by qualified order by average desc nulls last, points desc))::integer end,
         prev_rank, public.league_min()
  from base
  order by qualified desc, average desc nulls last, points desc, display_name, id;
$$;

-- Guanyadores dels mesos anteriors: promig més alt entre les classificades (empat: totes).
drop function if exists public.league_winners();
create or replace function public.league_winners()
returns table (month date, display_name text, points integer, trainings integer, average numeric)
language sql stable security definer set search_path = '' as $$
  select r.month, r.display_name, r.points, r.trainings, r.average
  from (
    select l.month, p.display_name, l.points, l.trainings, round(l.points::numeric / l.trainings, 4) as average,
           rank() over (partition by l.month order by round(l.points::numeric / l.trainings, 4) desc, l.points desc) as rk
    from public.league_points l join public.profiles p on p.id = l.profile_id and p.role = 'player'
    where l.month < public.league_month() and l.trainings >= public.league_min() and l.points > 0
  ) r
  where r.rk = 1 and ((select public.is_coach()) or (select public.is_player()))
  order by r.month desc, r.display_name;
$$;

-- Sumar o restar punts o entrenaments al mes actual. Només el staff. Mai per sota de 0.
create or replace function public.league_change(pid uuid, field text, delta integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  result integer;
begin
  if not (select public.is_coach()) then
    raise exception 'Només el staff pot canviar la lliga' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = pid and role = 'player') then
    raise exception 'Jugadora no trobada';
  end if;
  if field = 'points' then
    insert into public.league_points (profile_id, month, points) values (pid, public.league_month(), greatest(0, delta))
    on conflict (profile_id, month) do update
      set points = greatest(0, public.league_points.points + delta), updated_at = now()
    returning points into result;
  elsif field = 'trainings' then
    insert into public.league_points (profile_id, month, trainings) values (pid, public.league_month(), least(100, greatest(0, delta)))
    on conflict (profile_id, month) do update
      set trainings = least(100, greatest(0, public.league_points.trainings + delta)), updated_at = now()
    returning trainings into result;
  else
    raise exception 'Camp no vàlid';
  end if;
  return result;
end $$;

-- Posar directament punts i entrenaments del mes actual (per carregar la classificació).
create or replace function public.league_set(pid uuid, new_points integer, new_trainings integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select public.is_coach()) then
    raise exception 'Només el staff pot canviar la lliga' using errcode = '42501';
  end if;
  if new_points < 0 or new_points > 100000 or new_trainings < 0 or new_trainings > 100 then
    raise exception 'Valors no vàlids';
  end if;
  if not exists (select 1 from public.profiles where id = pid and role = 'player') then
    raise exception 'Jugadora no trobada';
  end if;
  insert into public.league_points (profile_id, month, points, trainings) values (pid, public.league_month(), new_points, new_trainings)
  on conflict (profile_id, month) do update set points = new_points, trainings = new_trainings, updated_at = now();
end $$;
-- (versions anteriors, ja no es fan servir)
drop function if exists public.league_add(uuid, integer);
drop function if exists public.league_set(uuid, integer);

-- ASSISTÈNCIA -> LLIGA: cada "present" a un ENTRENAMENT suma 1 entrenament a la lliga
-- del mes d'aquell entrenament; si es treu (absent o esborrat), en resta 1.
-- Així els entrenaments que ja s'havien posat a mà es conserven i l'assistència hi suma.
create or replace function public.attendance_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.marked_by := (select auth.uid());
  new.updated_at := now();
  if new.present then new.reason := null; end if;   -- present: sense motiu
  if tg_op = 'UPDATE' then
    new.session_id := old.session_id;   -- no es pot moure a una altra sessió
    new.player_id := old.player_id;     -- ni a una altra jugadora
  end if;
  return new;
end $$;

-- (després de desar: així un "upsert" només compta una vegada)
create or replace function public.attendance_to_league()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was integer := case when tg_op in ('UPDATE', 'DELETE') and old.present then 1 else 0 end;
  now_ integer := case when tg_op in ('INSERT', 'UPDATE') and new.present then 1 else 0 end;
  pid uuid := case when tg_op = 'DELETE' then old.player_id else new.player_id end;
  s public.sessions;
begin
  select * into s from public.sessions where id = case when tg_op = 'DELETE' then old.session_id else new.session_id end;
  if now_ <> was and s.kind = 'Entrenament'
     and exists (select 1 from public.profiles where id = pid and role = 'player') then
    insert into public.league_points (profile_id, month, trainings)
    values (pid, date_trunc('month', s.session_date)::date, greatest(0, now_ - was))
    on conflict (profile_id, month) do update
      set trainings = least(100, greatest(0, public.league_points.trainings + (now_ - was))), updated_at = now();
  end if;
  return null;
end $$;

drop trigger if exists attendance_league_ins on public.attendance;
drop trigger if exists attendance_league_del on public.attendance;
drop trigger if exists attendance_stamp on public.attendance;
create trigger attendance_stamp before insert or update on public.attendance
  for each row execute function public.attendance_stamp();
drop trigger if exists attendance_league on public.attendance;
create trigger attendance_league after insert or update or delete on public.attendance
  for each row execute function public.attendance_to_league();

-- ABSENT -> SENSE MULTA DE L'RPE. Si el staff marca una jugadora com a absent, es treu la
-- multa automàtica de l'RPE d'aquella sessió (si encara no s'ha pagat). La del wellness es queda.
-- Si després es torna a marcar com a present, la multa es torna a revisar (cada 15 minuts).
create or replace function public.attendance_rpe_fine()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.present and (tg_op = 'INSERT' or old.present) then
    delete from public.fines
    where auto_session_id = new.session_id and person_id = new.player_id and auto_kind = 'rpe' and not paid;
  elsif tg_op = 'UPDATE' and new.present and not old.present then
    delete from public.auto_fine_log l
    where l.session_id = new.session_id and l.person_id = new.player_id and l.kind = 'rpe'
      and not exists (select 1 from public.fines f where f.auto_session_id = new.session_id and f.person_id = new.player_id and f.auto_kind = 'rpe');
  end if;
  return null;
end $$;
drop trigger if exists attendance_rpe_fine on public.attendance;
create trigger attendance_rpe_fine after insert or update on public.attendance
  for each row execute function public.attendance_rpe_fine();

-- CONVOCATÒRIES: hores que posa el servidor.
create or replace function public.stamp_convocation()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.notified_at := null;
    new.published_at := case when new.published then now() end;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    -- només la posa el servidor (sense usuari) quan envia l'avís
    if (select auth.uid()) is not null then new.notified_at := old.notified_at; end if;
    new.published_at := case when new.published then coalesce(old.published_at, now()) end;
  end if;
  return new;
end $$;
drop trigger if exists convocations_stamp on public.convocations;
create trigger convocations_stamp before insert or update on public.convocations
  for each row execute function public.stamp_convocation();

-- GRUPS: a quin grup és cada jugadora i què li toca la setmana que comença a p_week (staff i jugadores).
drop function if exists public.duty_week(date);
create or replace function public.duty_week(p_week date)
returns table (grp smallint, task text, player_id uuid, display_name text, label text)
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.duty_settings;
  k integer;
  mat smallint;
  gk smallint;
begin
  if not ((select public.is_coach()) or (select public.is_player()) or current_setting('role', true) = 'service_role') then return; end if;
  select * into cfg from public.duty_settings where id;
  if cfg.id is null then return; end if;
  k := ((date_trunc('week', p_week)::date - cfg.anchor_week) / 7);
  mat := (((cfg.anchor_material - 1 + k) % cfg.groups + cfg.groups) % cfg.groups) + 1;
  gk := (((cfg.anchor_goal - 1 + k) % cfg.groups + cfg.groups) % cfg.groups) + 1;
  return query
    select g.n::smallint,
           case when g.n = mat then 'material' when g.n = gk then 'porteria' end,
           p.id, p.display_name, nullif(cfg.labels ->> g.n::text, '')
    from generate_series(1, cfg.groups) as g(n)
    left join public.duty_groups d on d.grp = g.n
    left join public.profiles p on p.id = d.player_id and p.role = 'player'
    order by g.n, p.display_name nulls last, p.id;
end $$;

-- AVÍS DE BAIXA: es pot avisar (o desfer) d'un entreno no cancel·lat fins a l'hora que comença.
create or replace function public.notice_is_open(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sessions s
    where s.id = sid and s.kind = 'Entrenament' and not s.cancelled
      and (s.session_date > (now() at time zone 'Europe/Madrid')::date
           or (s.session_date = (now() at time zone 'Europe/Madrid')::date
               and (s.start_time is null or s.start_time > (now() at time zone 'Europe/Madrid')::time))));
$$;

create or replace function public.stamp_absence_notice()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
drop trigger if exists absence_notices_stamp on public.absence_notices;
create trigger absence_notices_stamp before insert or update on public.absence_notices
  for each row execute function public.stamp_absence_notice();

-- REUNIONS: ajudes per a les polítiques (sense passar per les polítiques de l'altra taula, que farien un bucle).
create or replace function public.has_meeting_in(p_round uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.meeting_slots m where m.round_id = p_round and m.player_id = (select auth.uid()));
$$;
create or replace function public.meeting_round_published(p_round uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.published from public.meeting_rounds r where r.id = p_round), false);
$$;

-- REUNIONS: intercanvia les jugadores de dues franges de la mateixa ronda (una pot estar buida). Només staff.
create or replace function public.swap_meeting_slots(p_a uuid, p_b uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.meeting_slots;
  b public.meeting_slots;
begin
  if not (select public.is_coach()) then raise exception 'Només el staff pot canviar les reunions.'; end if;
  select * into a from public.meeting_slots where id = p_a for update;
  select * into b from public.meeting_slots where id = p_b for update;
  if a.id is null or b.id is null or a.round_id <> b.round_id then raise exception 'Franges no vàlides.'; end if;
  if a.id = b.id then return; end if;
  update public.meeting_slots set player_id = null, updated_at = now() where id = a.id;
  update public.meeting_slots set player_id = a.player_id, done = false, updated_at = now() where id = b.id;
  update public.meeting_slots set player_id = b.player_id, done = false, updated_at = now() where id = a.id;
end $$;

-- MVP: la votació és oberta des de l'hora del partit fins l'endemà a les 12 h (hora de Barcelona).
create or replace function public.mvp_open(p_convo uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select c.published
       and (now() at time zone 'Europe/Madrid') >= c.match_date + coalesce(c.kickoff, time '00:00')
       and (now() at time zone 'Europe/Madrid') < (c.match_date + 1) + time '12:00'
    from public.convocations c where c.id = p_convo), false);
$$;
create or replace function public.called_in(p_convo uuid, p_player uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.convocation_players cp where cp.convocation_id = p_convo and cp.player_id = p_player and cp.called);
$$;
-- Les guanyadores (només quan la votació s'ha tancat; sense el nombre de vots). Empat: totes les que en tenen més.
create or replace function public.mvp_winners()
returns table (convocation_id uuid, match_date date, rival text, player_id uuid)
language sql stable security definer set search_path = '' as $$
  with t as (
    select v.convocation_id, v.candidate_id, count(*) as n
    from public.mvp_votes v join public.convocations c on c.id = v.convocation_id
    where (now() at time zone 'Europe/Madrid') >= (c.match_date + 1) + time '12:00'
    group by v.convocation_id, v.candidate_id
  ), m as (select convocation_id, max(n) as mx from t group by convocation_id)
  select t.convocation_id, c.match_date, c.rival, t.candidate_id
  from t join m on m.convocation_id = t.convocation_id and t.n = m.mx
  join public.convocations c on c.id = t.convocation_id
  where (select public.is_coach()) or (select public.is_player())
  order by c.match_date desc, t.candidate_id;
$$;

-- Respondre la dinàmica: només jugadores, només preguntes obertes. La resposta es desa sense nom.
create or replace function public.team_answer(p_question uuid, p_body text, p_score smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.team_questions;
begin
  if not public.is_player() then raise exception 'Només les jugadores poden respondre'; end if;
  select * into q from public.team_questions where id = p_question;
  if not found or not q.is_open then raise exception 'Aquesta pregunta està tancada'; end if;
  p_body := nullif(btrim(coalesce(p_body, '')), '');
  if q.kind = 'scale' then
    if p_score is null or p_body is not null then raise exception 'Tria un número de l''1 al 10'; end if;
    insert into public.team_answer_marks (question_id, player_id) values (p_question, auth.uid()) on conflict do nothing;
    if not found then raise exception 'Ja has respost aquesta pregunta'; end if;
  else
    if p_body is null or p_score is not null then raise exception 'Escriu la teva resposta'; end if;
    insert into public.team_answer_marks as m (question_id, player_id) values (p_question, auth.uid())
      on conflict (question_id, player_id) do update set n = m.n + 1 where m.n < 3;
    if not found then raise exception 'Ja has enviat 3 respostes a aquesta pregunta'; end if;
  end if;
  insert into public.team_answers (question_id, body, score) values (p_question, p_body, p_score);
end $$;

-- Enemic invisible: sorteig (només staff). Hi entren jugadores i staff, menys els que el staff ha tret.
-- Tots en una sola cadena a l'atzar: ningú es toca a si mateix.
create or replace function public.secret_santa_draw()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_coach() then raise exception 'Només el staff pot fer el sorteig'; end if;
  select count(*) into n from public.profiles p
  where p.role in ('player', 'coach') and not exists (select 1 from public.secret_santa_out o where o.profile_id = p.id);
  if n < 3 then raise exception 'Calen com a mínim 3 persones per fer el sorteig'; end if;
  delete from public.secret_santa where true;
  with p as (
    select id, row_number() over (order by random()) as rn from public.profiles x
    where x.role in ('player', 'coach') and not exists (select 1 from public.secret_santa_out o where o.profile_id = x.id)
  )
  insert into public.secret_santa (giver_id, receiver_id)
  select a.id, b.id from p a join p b on b.rn = a.rn % n + 1;
  update public.team_settings set santa_drawn_at = now(), updated_at = now() where id;
  return n;
end $$;

-- Enemic invisible: el staff veu quantes persones hi ha al sorteig (mai qui toca a qui).
create or replace function public.secret_santa_count()
returns integer language sql stable security definer set search_path = '' as $$
  select case when public.is_coach() then (select count(*)::integer from public.secret_santa) end;
$$;

-- Enemic invisible: el nom de la persona a qui fa el regal qui pregunta (només el seu).
create or replace function public.secret_santa_mine()
returns text language sql stable security definer set search_path = '' as $$
  select p.display_name from public.secret_santa s join public.profiles p on p.id = s.receiver_id
  where s.giver_id = auth.uid();
$$;

-- Enemic invisible: esborrar el sorteig (només staff).
create or replace function public.secret_santa_clear()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_coach() then raise exception 'Només el staff pot esborrar el sorteig'; end if;
  delete from public.secret_santa where true;
  update public.team_settings set santa_drawn_at = null, updated_at = now() where id;
end $$;

-- Brindis de Cap d'Any: l'any pel qual es brinda segons el dia (31/12 → l'any següent, 1/1 → aquest any; altres dies, cap).
create or replace function public.ny_toast_year(d date)
returns smallint language sql immutable set search_path = '' as $$
  select case to_char(d, 'MM-DD') when '12-31' then (extract(year from d) + 1)::smallint when '01-01' then extract(year from d)::smallint end;
$$;

-- Brindis de Cap d'Any: brindar (un cop per any, només el 31 de desembre i l'1 de gener, hora de Barcelona).
create or replace function public.ny_toast()
returns void language plpgsql security definer set search_path = '' as $$
declare y smallint := public.ny_toast_year((now() at time zone 'Europe/Madrid')::date);
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('player', 'coach')) then raise exception 'Només l''equip pot brindar'; end if;
  if y is null then raise exception 'Només es pot brindar el 31 de desembre i l''1 de gener'; end if;
  insert into public.ny_toasts (profile_id, year) values (auth.uid(), y) on conflict do nothing;
end $$;

-- Brindis de Cap d'Any: quants de l'equip han brindat, si jo ja ho he fet i, l'1 de gener, la llista de noms.
create or replace function public.ny_toast_state()
returns jsonb language sql stable security definer set search_path = '' as $$
  with d as (select (now() at time zone 'Europe/Madrid')::date as d),
  y as (select coalesce(public.ny_toast_year(d), (extract(year from d) + 1)::smallint) as y, to_char(d, 'MM-DD') = '01-01' as reveal from d),
  t as (select t.profile_id, t.created_at, p.display_name from public.ny_toasts t join public.profiles p on p.id = t.profile_id, y
        where t.year = y.y and p.role in ('player', 'coach'))
  select case when exists (select 1 from public.profiles where id = auth.uid() and role in ('player', 'coach')) then jsonb_build_object(
    'year', y.y,
    'total', (select count(*) from public.profiles where role in ('player', 'coach')),
    'done', (select count(*) from t),
    'mine', exists (select 1 from t where t.profile_id = auth.uid()),
    'names', case when y.reveal then coalesce((select jsonb_agg(t.display_name order by t.created_at) from t), '[]'::jsonb) else '[]'::jsonb end
  ) end from y;
$$;

-- PETOS: qui els porta cada dia (de p_from a p_to). Ho poden veure el staff i les jugadores.
create or replace function public.bib_schedule(p_from date, p_to date)
returns table (day date, player_id uuid, display_name text, dorsal smallint, manual boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.bib_settings;
  ids uuid[];
  names text[];
  dorsals smallint[];
  n integer;
  nxt integer := 1;
  d date;
  ov uuid;
  k integer;
  c integer;
  pos integer;
  found_i integer;
begin
  if not ((select public.is_coach()) or (select public.is_player()) or current_setting('role', true) = 'service_role') then return; end if;
  if p_to < p_from or p_to - p_from > 120 then return; end if;
  select * into cfg from public.bib_settings where id;
  if cfg.start_date is null then return; end if;
  select array_agg(x.id order by x.dorsal nulls last, x.display_name, x.id),
         array_agg(x.display_name order by x.dorsal nulls last, x.display_name, x.id),
         array_agg(x.dorsal order by x.dorsal nulls last, x.display_name, x.id)
    into ids, names, dorsals
  from (
    select p.id, p.display_name,
           coalesce(bn.dorsal, nn.dorsal, (select case when f.dorsal ~ '^[0-9]{1,2}$' then f.dorsal::smallint end
                                from public.fcf_players f where f.profile_id = p.id limit 1)) as dorsal
    from public.profiles p left join public.player_numbers nn on nn.profile_id = p.id
    left join public.bib_numbers bn on bn.player_id = p.id
    where p.role = 'player'
  ) x;
  n := coalesce(array_length(ids, 1), 0);
  if n = 0 then return; end if;
  pos := array_position(ids, cfg.start_player);
  nxt := coalesce(pos, 1);
  -- Dies d'entreno o partit (també els partits que només tenen la convocatòria publicada)
  for d in
    select x.dd from (
      select s.session_date as dd from public.sessions s
      where not s.cancelled and s.session_date between cfg.start_date and p_to
      union
      select c.match_date from public.convocations c
      where c.published and c.match_date between cfg.start_date and p_to
    ) x order by 1
  loop
    found_i := null;
    select o.player_id into ov from public.bib_overrides o where o.day = d;
    if ov is not null and array_position(ids, ov) is not null then
      found_i := array_position(ids, ov);
    else
      for k in 0 .. n - 1 loop
        c := ((nxt - 1 + k) % n) + 1;
        -- Se la salta si està lesionada, si ha avisat que no vindrà o si a la llista d'aquell dia consta absent (i no present).
        if public.is_injured_on(ids[c], d) then continue; end if;
        -- El dia de partit, si no està convocada, li toca a la següent.
        if exists (select 1 from public.convocations cv where cv.published and cv.match_date = d)
           and not exists (select 1 from public.convocations cv join public.convocation_players cp on cp.convocation_id = cv.id
                           where cv.published and cv.match_date = d and cp.player_id = ids[c] and cp.called) then continue; end if;
        if exists (select 1 from public.absence_notices an join public.sessions s on s.id = an.session_id
                   where an.player_id = ids[c] and s.session_date = d and not s.cancelled) then continue; end if;
        if exists (select 1 from public.attendance a join public.sessions s on s.id = a.session_id
                   where a.player_id = ids[c] and s.session_date = d and not a.present)
           and not exists (select 1 from public.attendance a join public.sessions s on s.id = a.session_id
                           where a.player_id = ids[c] and s.session_date = d and a.present) then continue; end if;
        found_i := c;
        exit;
      end loop;
    end if;
    if found_i is null then continue; end if;
    nxt := (found_i % n) + 1;
    if d >= p_from then
      day := d; player_id := ids[found_i]; display_name := names[found_i]; dorsal := dorsals[found_i]; manual := ov is not null;
      return next;
    end if;
    ov := null;
  end loop;
end $$;

-- DORSALS: el número de cada jugadora (el de l'app o, si no n'hi ha, el de la FCF) i si és portera,
-- per pintar la samarreta al costat del nom (la de portera per a les porteres). Ho poden veure el staff
-- i les jugadores (és el que porten a l'esquena). La posició només es diu si és portera.
drop function if exists public.team_dorsals();
create or replace function public.team_dorsals()
returns table (player_id uuid, dorsal smallint, goalkeeper boolean)
language sql stable security definer set search_path = '' as $$
  select p.id,
         coalesce(n.dorsal, (select case when f.dorsal ~ '^[0-9]{1,2}$' then f.dorsal::smallint end
                             from public.fcf_players f where f.profile_id = p.id limit 1)),
         coalesce(pp.position = 'PO', false)
  from public.profiles p
  left join public.player_numbers n on n.profile_id = p.id
  left join public.player_positions pp on pp.profile_id = p.id
  where p.role = 'player' and ((select public.is_coach()) or (select public.is_player()))
  order by p.id;
$$;

-- La plantilla: nom, dorsal i si és portera de cada jugadora (res més). La veu l'equip.
create or replace function public.team_roster()
returns table (player_id uuid, display_name text, dorsal smallint, goalkeeper boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name,
         coalesce(n.dorsal, (select case when f.dorsal ~ '^[0-9]{1,2}$' then f.dorsal::smallint end
                             from public.fcf_players f where f.profile_id = p.id limit 1)),
         coalesce(pp.position = 'PO', false)
  from public.profiles p
  left join public.player_numbers n on n.profile_id = p.id
  left join public.player_positions pp on pp.profile_id = p.id
  where p.role = 'player' and ((select public.is_coach()) or (select public.is_player()))
  order by 3 nulls last, p.display_name, p.id;
$$;

-- L'enllaç secret del calendari de qui ho demana (el crea el primer cop).
create or replace function public.my_calendar_token()
returns text language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not ((select public.is_coach()) or (select public.is_player())) then
    raise exception 'No autoritzat' using errcode = '42501';
  end if;
  select c.token into t from public.calendar_tokens c where c.profile_id = (select auth.uid());
  if t is null then
    insert into public.calendar_tokens (profile_id, token)
      values ((select auth.uid()), replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
      on conflict (profile_id) do nothing;
    select c.token into t from public.calendar_tokens c where c.profile_id = (select auth.uid());
  end if;
  return t;
end $$;

-- Llista de la convocatòria: totes les jugadores, amb el dorsal i si estan convocades.
-- El staff la veu sempre; una jugadora, només si la convocatòria està publicada.
create or replace function public.convo_roster(cid uuid)
returns table (player_id uuid, display_name text, dorsal smallint, called boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name,
         coalesce(n.dorsal, (select case when f.dorsal ~ '^[0-9]{1,2}$' then f.dorsal::smallint end
                             from public.fcf_players f where f.profile_id = p.id limit 1)),
         coalesce(cp.called, false)
  from public.profiles p
  left join public.player_numbers n on n.profile_id = p.id
  left join public.convocation_players cp on cp.convocation_id = cid and cp.player_id = p.id
  where p.role = 'player'
    and exists (select 1 from public.convocations c where c.id = cid
                and ((select public.is_coach()) or (c.published and (select public.is_player()))))
  order by coalesce(cp.called, false) desc, 3 nulls last, p.display_name, p.id;
$$;

-- És el responsable de l'app? (només ell veu l'Anàlisi i les Plantilles)
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (select auth.uid()) = coalesce(
    (select owner_id from public.team_settings where id),
    (select id from public.profiles where role = 'coach' order by created_at, id limit 1));
$$;

-- Està lesionada aquesta jugadora aquest dia?
create or replace function public.is_injured_on(pid uuid, d date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.injuries i
                 where i.player_id = pid and i.start_date <= d and (i.end_date is null or i.end_date >= d));
$$;

-- Entrenament a part: la jugadora el pot omplir avui (i l'RPE també l'endemà), només si està lesionada.
create or replace function public.rehab_is_open(pid uuid, d date)
returns boolean language sql stable security definer set search_path = '' as $$
  select pid = (select auth.uid()) and (select public.is_player())
     and d in ((now() at time zone 'Europe/Madrid')::date, (now() at time zone 'Europe/Madrid')::date - 1)
     and public.is_injured_on(pid, d);
$$;

-- Les hores les posa el servidor (no la jugadora).
create or replace function public.stamp_rehab()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.player_id := old.player_id;
    new.entry_date := old.entry_date;
    new.wellness_at := case when new.sleep is null then null else coalesce(old.wellness_at, now()) end;
    new.rpe_at := case when new.rpe is null then null else coalesce(old.rpe_at, now()) end;
  else
    new.wellness_at := case when new.sleep is not null then now() end;
    new.rpe_at := case when new.rpe is not null then now() end;
  end if;
  return new;
end $$;
drop trigger if exists rehab_stamp on public.rehab_entries;
create trigger rehab_stamp before insert or update on public.rehab_entries
  for each row execute function public.stamp_rehab();

-- Anàlisi: el propietari no es pot canviar; les marques sempre són del propietari del partit.
create or replace function public.stamp_analysis()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.owner_id := old.owner_id;
    if tg_table_name in ('analysis_matches', 'corrections', 'tactic_boards', 'scouting_targets') then new.created_at := old.created_at; end if;
    if tg_table_name in ('analysis_matches', 'corrections', 'rival_scouting', 'tactic_boards', 'scouting_targets') then new.updated_at := now(); end if;
    if tg_table_name = 'analysis_events' then new.match_id := old.match_id; end if;
  end if;
  return new;
end $$;
drop trigger if exists analysis_matches_stamp on public.analysis_matches;
create trigger analysis_matches_stamp before insert or update on public.analysis_matches
  for each row execute function public.stamp_analysis();
drop trigger if exists analysis_events_stamp on public.analysis_events;
create trigger analysis_events_stamp before insert or update on public.analysis_events
  for each row execute function public.stamp_analysis();
drop trigger if exists rival_scouting_stamp on public.rival_scouting;
create trigger rival_scouting_stamp before insert or update on public.rival_scouting
  for each row execute function public.stamp_analysis();
drop trigger if exists scouting_targets_stamp on public.scouting_targets;
create trigger scouting_targets_stamp before insert or update on public.scouting_targets
  for each row execute function public.stamp_analysis();
-- Planning: hores de publicació i d'actualització les posa el servidor.
create or replace function public.stamp_weekly_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if new.published and (tg_op = 'INSERT' or not old.published) then new.published_at := now();
  elsif not new.published then new.published_at := null;
  else new.published_at := old.published_at;
  end if;
  return new;
end $$;
drop trigger if exists weekly_plans_stamp on public.weekly_plans;
create trigger weekly_plans_stamp before insert or update on public.weekly_plans
  for each row execute function public.stamp_weekly_plan();

drop trigger if exists tactic_boards_stamp on public.tactic_boards;
create trigger tactic_boards_stamp before insert or update on public.tactic_boards
  for each row execute function public.stamp_analysis();
drop trigger if exists corrections_stamp on public.corrections;
create trigger corrections_stamp before insert or update on public.corrections
  for each row execute function public.stamp_analysis();
drop trigger if exists analysis_buttons_stamp on public.analysis_buttons;
create trigger analysis_buttons_stamp before insert or update on public.analysis_buttons
  for each row execute function public.stamp_analysis();

-- Plantilles d'entrenament: hores del servidor i propietari fix.
create or replace function public.stamp_training_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.owner_id := old.owner_id; new.created_at := old.created_at; end if;
  return new;
end $$;
-- Fotos: l'hora i qui l'ha pujada les posa el servidor.
create or replace function public.stamp_player_photo()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end $$;
drop trigger if exists player_photos_stamp on public.player_photos;
create trigger player_photos_stamp before insert or update on public.player_photos
  for each row execute function public.stamp_player_photo();

-- Minuts: l'hora i qui els ha apuntat les posa el servidor.
create or replace function public.stamp_match_minutes()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end $$;
drop trigger if exists match_minutes_stamp on public.match_minutes;
create trigger match_minutes_stamp before insert or update on public.match_minutes
  for each row execute function public.stamp_match_minutes();

-- Biblioteca: les dates les posa el servidor.
create or replace function public.stamp_task_library()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; new.owner_id := old.owner_id; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists task_library_stamp on public.task_library;
create trigger task_library_stamp before insert or update on public.task_library
  for each row execute function public.stamp_task_library();

drop trigger if exists training_plans_stamp on public.training_plans;
create trigger training_plans_stamp before insert or update on public.training_plans
  for each row execute function public.stamp_training_plan();

-- Si s'esborra una sessió, primer es treu la seva assistència (i es resta de la lliga).
create or replace function public.session_delete_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.attendance where session_id = old.id;
  return old;
end $$;
drop trigger if exists sessions_delete_attendance on public.sessions;
create trigger sessions_delete_attendance before delete on public.sessions
  for each row execute function public.session_delete_attendance();

-- Cada nit a les 00:05 (Barcelona): desa la posició de cada jugadora classificada, per
-- mostrar l'endemà qui ha pujat i qui ha baixat.
create or replace function public.snapshot_league()
returns void language sql security definer set search_path = '' as $$
  insert into public.league_points (profile_id, month)
  select id, public.league_month() from public.profiles where role = 'player'
  on conflict do nothing;
  update public.league_points l set prev_rank = r.rk
  from (
    select l2.profile_id,
           case when l2.trainings >= public.league_min() then
             (rank() over (partition by l2.trainings >= public.league_min()
                           order by round(l2.points::numeric / nullif(l2.trainings, 0), 4) desc nulls last, l2.points desc))::integer
           end as rk
    from public.league_points l2 join public.profiles p on p.id = l2.profile_id and p.role = 'player'
    where l2.month = public.league_month()
  ) r
  where r.profile_id = l.profile_id and l.month = public.league_month();
$$;

-- La tasca programada es crida a les 22:05 i 23:05 UTC; només actua a les 00 de Barcelona.
create or replace function public.snapshot_league_if_midnight()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if extract(hour from (now() at time zone 'Europe/Madrid')) = 0 then
    perform public.snapshot_league();
  end if;
end $$;

-- Quan es canvia, pausa o esborra una programació: treu les sessions futures que
-- encara no tenen cap resposta (les que en tenen es queden) i torna a generar.
create or replace function public.refresh_rule(rid uuid, remove_rule boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  removed integer;
begin
  if not (select public.is_coach()) then
    raise exception 'Només el staff pot canviar programacions' using errcode = '42501';
  end if;
  delete from public.sessions s
  where s.rule_id = rid and s.session_date >= today and (remove_rule or not s.cancelled)
    and not exists (select 1 from public.wellness w where w.session_id = s.id)
    and not exists (select 1 from public.rpe r where r.session_id = s.id)
    and not exists (select 1 from public.attendance a where a.session_id = s.id);
  get diagnostics removed = row_count;
  if remove_rule then
    delete from public.session_rules where id = rid;
  else
    perform public.generate_rule_sessions();
  end if;
  return removed;
end $$;

-- Tanca totes les sessions obertes d'un usuari (per anul·lar un enllaç antic).
-- Només la pot cridar el servidor de l'app (clau secreta), mai el navegador.
create or replace function public.revoke_user_sessions(uid uuid)
returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = uid;
$$;
revoke all on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (la seguretat de veritat, dins la base de dades)
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.player_links enable row level security;
alter table public.sessions     enable row level security;
alter table public.wellness     enable row level security;
alter table public.rpe          enable row level security;
alter table public.session_rules enable row level security;
alter table public.fine_rules   enable row level security;
alter table public.fines        enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.auto_fine_settings enable row level security;
alter table public.auto_fine_log      enable row level security;
alter table public.app_secrets        enable row level security;
alter table public.fcf_config         enable row level security;
alter table public.fcf_matches        enable row level security;
alter table public.fcf_players        enable row level security;
alter table public.fcf_appearances    enable row level security;
alter table public.team_settings      enable row level security;
alter table public.league_points      enable row level security;
alter table public.attendance         enable row level security;
alter table public.player_numbers     enable row level security;
alter table public.convocations       enable row level security;
alter table public.convocation_players enable row level security;
alter table public.convocation_lineups enable row level security;
alter table public.convocation_guests enable row level security;
alter table public.injuries           enable row level security;
alter table public.rehab_entries      enable row level security;
alter table public.player_positions   enable row level security;
alter table public.player_nicknames   enable row level security;
alter table public.staff_greetings    enable row level security;
alter table public.absence_notices    enable row level security;
alter table public.task_library       enable row level security;
alter table public.player_photos      enable row level security;
alter table public.calendar_tokens    enable row level security;
alter table public.google_drive_links enable row level security;
alter table public.rival_ref_actas    enable row level security;
alter table public.oauth_states       enable row level security;
alter table public.match_minutes      enable row level security;
alter table public.training_plans     enable row level security;
alter table public.analysis_matches   enable row level security;
alter table public.analysis_events    enable row level security;
alter table public.analysis_buttons   enable row level security;
alter table public.rival_scouting     enable row level security;
alter table public.tactic_boards      enable row level security;
alter table public.weekly_plans       enable row level security;
alter table public.fcf_cache          enable row level security;
alter table public.push_log           enable row level security;
alter table public.duty_groups        enable row level security;
alter table public.duty_settings      enable row level security;
alter table public.published_trainings enable row level security;
alter table public.bib_settings       enable row level security;
alter table public.bib_overrides      enable row level security;
alter table public.bib_numbers        enable row level security;
alter table public.team_crests        enable row level security;
alter table public.meeting_rounds     enable row level security;
alter table public.meeting_slots      enable row level security;
alter table public.convocation_views  enable row level security;
alter table public.mvp_votes          enable row level security;
alter table public.team_questions     enable row level security;
alter table public.team_answers       enable row level security;
alter table public.team_answer_marks  enable row level security;
alter table public.fcf_league_actas   enable row level security;
alter table public.scouting_targets   enable row level security;
alter table public.corrections        enable row level security;
alter table public.secret_santa       enable row level security;
alter table public.secret_santa_out   enable row level security;
alter table public.ny_toasts          enable row level security;

-- Permisos mínims, explícits (funciona tant si Supabase exposa les taules
-- automàticament com si no). Els visitants sense sessió iniciada no poden tocar res.
revoke all on public.profiles, public.player_links, public.sessions, public.wellness, public.rpe, public.session_rules, public.fine_rules, public.fines,
  public.push_subscriptions, public.auto_fine_settings, public.auto_fine_log, public.app_secrets,
  public.fcf_config, public.fcf_matches, public.fcf_players, public.fcf_appearances,
  public.team_settings, public.league_points, public.attendance,
  public.player_numbers, public.convocations, public.convocation_players, public.convocation_lineups, public.convocation_guests, public.convocation_views, public.mvp_votes,
  public.injuries, public.rehab_entries, public.player_positions, public.player_nicknames, public.staff_greetings, public.absence_notices, public.task_library, public.player_photos, public.calendar_tokens, public.google_drive_links, public.oauth_states, public.rival_ref_actas, public.match_minutes, public.training_plans,
  public.analysis_matches, public.analysis_events, public.analysis_buttons, public.rival_scouting, public.corrections, public.tactic_boards,
  public.weekly_plans, public.published_trainings, public.bib_settings, public.bib_overrides, public.bib_numbers, public.team_crests, public.meeting_rounds, public.meeting_slots, public.fcf_cache, public.push_log, public.duty_groups, public.duty_settings,
  public.fcf_league_actas, public.scouting_targets, public.team_questions, public.team_answers, public.team_answer_marks, public.secret_santa, public.secret_santa_out, public.ny_toasts from anon, authenticated;
grant select                         on public.profiles, public.player_links to authenticated;
grant select, insert, update, delete on public.sessions                      to authenticated;
grant select, insert, update         on public.wellness, public.rpe          to authenticated;
grant select, insert, update, delete on public.session_rules                 to authenticated;
grant select, insert, update, delete on public.fine_rules, public.fines      to authenticated;
grant select, insert, update, delete on public.push_subscriptions            to authenticated;
grant select, update                 on public.auto_fine_settings            to authenticated;
grant select                         on public.fcf_config, public.fcf_matches, public.fcf_appearances to authenticated;
grant select, update (profile_id)    on public.fcf_players                   to authenticated;
grant select, update (commitment_level, league_min_trainings, xmas_message, santa_note, updated_at) on public.team_settings to authenticated;
-- (league_points: sense permisos directes; tot passa per league_table/league_add/league_set)
grant all on public.profiles, public.player_links, public.sessions, public.wellness, public.rpe, public.session_rules, public.fine_rules, public.fines,
  public.push_subscriptions, public.auto_fine_settings, public.auto_fine_log, public.app_secrets,
  public.fcf_config, public.fcf_matches, public.fcf_players, public.fcf_appearances,
  public.team_settings, public.league_points, public.attendance to service_role;
grant select, insert, update, delete on public.attendance to authenticated;
grant all on public.player_numbers, public.convocations, public.convocation_players, public.convocation_lineups to service_role;
grant select, insert, update, delete on public.player_numbers, public.convocations, public.convocation_players, public.convocation_lineups to authenticated;
grant all on public.convocation_guests to service_role;
grant select, insert, update, delete on public.convocation_guests to authenticated;
grant all on public.injuries, public.rehab_entries, public.player_positions, public.player_nicknames, public.staff_greetings, public.training_plans to service_role;
grant select, insert, update, delete on public.staff_greetings to authenticated;
grant all on public.absence_notices to service_role;
grant select, insert, update, delete on public.absence_notices to authenticated;
grant all on public.task_library to service_role;
grant select, insert, update, delete on public.task_library to authenticated;
grant all on public.player_photos to service_role;
grant select, insert, update, delete on public.player_photos to authenticated;
grant all on public.google_drive_links, public.oauth_states, public.rival_ref_actas to service_role; -- només el servidor
grant all on public.calendar_tokens to service_role; -- les persones no hi accedeixen directament (només amb my_calendar_token)
grant all on public.match_minutes to service_role;
grant select, insert, update, delete on public.match_minutes to authenticated;
grant select, insert, update, delete on public.injuries, public.player_positions, public.player_nicknames, public.training_plans to authenticated;
grant all on public.analysis_matches, public.analysis_events, public.analysis_buttons, public.rival_scouting, public.corrections, public.tactic_boards to service_role;
grant select, insert, update, delete on public.analysis_matches, public.analysis_events, public.analysis_buttons, public.rival_scouting, public.corrections, public.tactic_boards to authenticated;
grant all on public.weekly_plans to service_role;
grant select, insert, update, delete on public.weekly_plans to authenticated;
grant all on public.published_trainings, public.bib_settings, public.bib_overrides, public.bib_numbers, public.team_crests, public.meeting_rounds, public.meeting_slots, public.fcf_cache, public.push_log, public.duty_groups, public.duty_settings to service_role;
grant select, insert, update, delete on public.duty_groups to authenticated;
grant select, update on public.duty_settings to authenticated;
grant select, insert, update, delete on public.published_trainings, public.bib_overrides, public.bib_numbers, public.team_crests, public.meeting_rounds, public.meeting_slots to authenticated;
grant select, insert on public.convocation_views to authenticated;
grant select, insert on public.mvp_votes to authenticated;
grant all on public.mvp_votes to service_role;
grant select, insert, update, delete on public.team_questions to authenticated;
grant select, delete on public.team_answers to authenticated;
grant select on public.team_answer_marks to authenticated;
grant all on public.team_questions, public.team_answers, public.team_answer_marks to service_role;
grant all on public.convocation_views to service_role;
grant select, update on public.bib_settings to authenticated;
grant all on public.fcf_league_actas, public.scouting_targets to service_role;
grant select, insert, update, delete on public.scouting_targets to authenticated;
grant select, insert, update on public.rehab_entries to authenticated;
revoke all on function public.is_injured_on(uuid, date), public.rehab_is_open(uuid, date) from public, anon;
grant execute on function public.is_injured_on(uuid, date), public.rehab_is_open(uuid, date) to authenticated;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;
revoke all on function public.duty_week(date) from public, anon;
grant execute on function public.duty_week(date) to authenticated, service_role;
revoke all on function public.has_meeting_in(uuid), public.meeting_round_published(uuid) from public, anon;
grant execute on function public.has_meeting_in(uuid), public.meeting_round_published(uuid) to authenticated, service_role;
revoke all on function public.mvp_open(uuid), public.called_in(uuid, uuid), public.mvp_winners() from public, anon;
revoke all on function public.secret_santa_draw(), public.secret_santa_count(), public.secret_santa_mine(), public.secret_santa_clear() from public, anon;
grant execute on function public.secret_santa_draw(), public.secret_santa_count(), public.secret_santa_mine(), public.secret_santa_clear() to authenticated, service_role;
grant all on public.secret_santa, public.secret_santa_out to service_role;
grant select, insert, delete on public.secret_santa_out to authenticated;
revoke all on function public.ny_toast_year(date), public.ny_toast(), public.ny_toast_state() from public, anon;
grant execute on function public.ny_toast_year(date), public.ny_toast(), public.ny_toast_state() to authenticated, service_role;
grant all on public.ny_toasts to service_role;
revoke all on function public.team_answer(uuid, text, smallint) from public, anon;
grant execute on function public.team_answer(uuid, text, smallint) to authenticated, service_role;
grant execute on function public.mvp_open(uuid), public.called_in(uuid, uuid), public.mvp_winners() to authenticated, service_role;
revoke all on function public.swap_meeting_slots(uuid, uuid) from public, anon;
grant execute on function public.swap_meeting_slots(uuid, uuid) to authenticated, service_role;
revoke all on function public.bib_schedule(date, date) from public, anon;
grant execute on function public.bib_schedule(date, date) to authenticated, service_role;
revoke all on function public.notice_is_open(uuid) from public, anon;
grant execute on function public.notice_is_open(uuid) to authenticated;
revoke all on function public.team_dorsals(), public.team_roster(), public.my_calendar_token() from public, anon;
grant execute on function public.team_dorsals(), public.team_roster(), public.my_calendar_token() to authenticated;
revoke all on function public.convo_roster(uuid) from public, anon;
grant execute on function public.convo_roster(uuid) to authenticated;
grant execute on function public.is_coach(), public.is_player(), public.session_is_open(uuid), public.wellness_is_open(uuid), public.rpe_is_open(uuid) to authenticated;
revoke all on function public.wellness_open_at(uuid, timestamp), public.rpe_open_at(uuid, timestamp), public.generate_rule_sessions_internal(),
  public.apply_auto_fines(), public.double_overdue_fines(), public.send_wellness_reminder(), public.trigger_fcf_sync(), public.trigger_auto_push(), public.attendance_to_league(), public.session_delete_attendance(), public.attendance_rpe_fine() from public, anon, authenticated;
revoke all on function public.generate_rule_sessions(), public.refresh_rule(uuid, boolean), public.fines_summary() from public, anon;
grant execute on function public.generate_rule_sessions(), public.refresh_rule(uuid, boolean), public.fines_summary() to authenticated;
revoke all on function public.league_table(date), public.league_winners(), public.league_change(uuid, text, integer),
  public.league_set(uuid, integer, integer), public.snapshot_league(), public.snapshot_league_if_midnight() from public, anon;
grant execute on function public.league_table(date), public.league_winners(), public.league_change(uuid, text, integer),
  public.league_set(uuid, integer, integer) to authenticated;
revoke all on function public.snapshot_league(), public.snapshot_league_if_midnight() from authenticated;

-- PROFILES: cadascú es veu a si mateix; el staff ho veu tot. Ningú en crea des del navegador.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_coach()));

-- PLAYER_LINKS: només staff.
drop policy if exists player_links_select on public.player_links;
create policy player_links_select on public.player_links for select to authenticated
  using ((select public.is_coach()));

-- SESSIONS: tothom de l'equip les veu (les jugadores, no les cancel·lades);
-- només el staff les crea, edita o esborra.
drop policy if exists sessions_select on public.sessions;
create policy sessions_select on public.sessions for select to authenticated
  using ((select public.is_coach()) or ((select public.is_player()) and not cancelled));
drop policy if exists sessions_insert on public.sessions;
create policy sessions_insert on public.sessions for insert to authenticated
  with check ((select public.is_coach()));
drop policy if exists sessions_update on public.sessions;
create policy sessions_update on public.sessions for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists sessions_delete on public.sessions;
create policy sessions_delete on public.sessions for delete to authenticated
  using ((select public.is_coach()));

-- PROGRAMACIONS: només el staff.
drop policy if exists session_rules_all on public.session_rules;
create policy session_rules_all on public.session_rules for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- NORMES DE MULTES: tot l'equip les pot llegir; només el staff les gestiona.
drop policy if exists fine_rules_select on public.fine_rules;
create policy fine_rules_select on public.fine_rules for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists fine_rules_write on public.fine_rules;
create policy fine_rules_write on public.fine_rules for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- MULTES: cadascú veu només les seves; el staff les veu i gestiona totes.
drop policy if exists fines_select on public.fines;
create policy fines_select on public.fines for select to authenticated
  using (person_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists fines_write on public.fines;
create policy fines_write on public.fines for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- RECORDATORIS: cada persona (jugadora o staff) gestiona només els seus mòbils.
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (player_id = (select auth.uid()))
  with check (player_id = (select auth.uid()) and ((select public.is_player()) or (select public.is_coach())));

-- CONFIGURACIÓ DE MULTES AUTOMÀTIQUES: només el staff.
drop policy if exists auto_fine_settings_coach on public.auto_fine_settings;
create policy auto_fine_settings_coach on public.auto_fine_settings for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
-- (auto_fine_log i app_secrets no tenen cap política: des del navegador no s'hi pot accedir.)

-- ESTADÍSTIQUES FCF: dades públiques; les veu tot l'equip. Només el staff pot canviar
-- a quina jugadora de l'app correspon cada fitxa de la FCF.
drop policy if exists fcf_config_read on public.fcf_config;
create policy fcf_config_read on public.fcf_config for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists fcf_matches_read on public.fcf_matches;
create policy fcf_matches_read on public.fcf_matches for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists fcf_appearances_read on public.fcf_appearances;
create policy fcf_appearances_read on public.fcf_appearances for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists fcf_players_read on public.fcf_players;
create policy fcf_players_read on public.fcf_players for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists fcf_players_link on public.fcf_players;
create policy fcf_players_link on public.fcf_players for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- NIVELL DE COMPROMÍS: tot l'equip el veu; només el staff el canvia.
-- ASSISTÈNCIA: només el staff passa llista; cada jugadora veu només la seva.
drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists attendance_insert on public.attendance;
create policy attendance_insert on public.attendance for insert to authenticated
  with check ((select public.is_coach()) and exists (select 1 from public.profiles where id = player_id and role = 'player'));
drop policy if exists attendance_update on public.attendance;
create policy attendance_update on public.attendance for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists attendance_delete on public.attendance;
create policy attendance_delete on public.attendance for delete to authenticated
  using ((select public.is_coach()));

-- DORSALS, CONVOCATÒRIES I ONZE: només el staff escriu. Les jugadores veuen les
-- convocatòries publicades (i la llista, amb convo_roster). L'onze és NOMÉS del staff.
drop policy if exists player_numbers_coach on public.player_numbers;
create policy player_numbers_coach on public.player_numbers for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists convocations_select on public.convocations;
create policy convocations_select on public.convocations for select to authenticated
  using ((select public.is_coach()) or (published and (select public.is_player())));
drop policy if exists convocations_write on public.convocations;
create policy convocations_write on public.convocations for insert to authenticated
  with check ((select public.is_coach()));
drop policy if exists convocations_update on public.convocations;
create policy convocations_update on public.convocations for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists convocations_delete on public.convocations;
create policy convocations_delete on public.convocations for delete to authenticated
  using ((select public.is_coach()));
drop policy if exists convocation_players_coach on public.convocation_players;
create policy convocation_players_coach on public.convocation_players for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()) and exists (select 1 from public.profiles where id = player_id and role = 'player'));
-- Afegides: el staff les gestiona; les jugadores les veuen només a les convocatòries publicades.
drop policy if exists convocation_guests_select on public.convocation_guests;
create policy convocation_guests_select on public.convocation_guests for select to authenticated
  using ((select public.is_coach()) or ((select public.is_player()) and exists (
    select 1 from public.convocations c where c.id = convocation_id and c.published)));
drop policy if exists convocation_guests_write on public.convocation_guests;
create policy convocation_guests_write on public.convocation_guests for insert to authenticated
  with check ((select public.is_coach()));
drop policy if exists convocation_guests_update on public.convocation_guests;
create policy convocation_guests_update on public.convocation_guests for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists convocation_guests_delete on public.convocation_guests;
create policy convocation_guests_delete on public.convocation_guests for delete to authenticated
  using ((select public.is_coach()));
drop policy if exists convocation_lineups_coach on public.convocation_lineups;
create policy convocation_lineups_coach on public.convocation_lineups for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- LESIONS: el staff les gestiona; cada jugadora veu només les seves.
drop policy if exists injuries_select on public.injuries;
create policy injuries_select on public.injuries for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists injuries_write on public.injuries;
create policy injuries_write on public.injuries for insert to authenticated
  with check ((select public.is_coach()) and exists (select 1 from public.profiles where id = player_id and role = 'player'));
drop policy if exists injuries_update on public.injuries;
create policy injuries_update on public.injuries for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists injuries_delete on public.injuries;
create policy injuries_delete on public.injuries for delete to authenticated
  using ((select public.is_coach()));

-- ENTRENAMENTS A PART: la jugadora lesionada escriu els seus (avui o ahir); el staff ho llegeix tot.
drop policy if exists rehab_select on public.rehab_entries;
create policy rehab_select on public.rehab_entries for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists rehab_insert on public.rehab_entries;
create policy rehab_insert on public.rehab_entries for insert to authenticated
  with check (public.rehab_is_open(player_id, entry_date));
drop policy if exists rehab_update on public.rehab_entries;
create policy rehab_update on public.rehab_entries for update to authenticated
  using (public.rehab_is_open(player_id, entry_date)) with check (public.rehab_is_open(player_id, entry_date));

-- POSICIONS: només el staff.
drop policy if exists player_positions_coach on public.player_positions;
create policy player_positions_coach on public.player_positions for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
-- AVÍS DE BAIXA: cadascuna veu i gestiona els seus (fins a l'hora de l'entreno); el staff els veu tots.
drop policy if exists absence_select on public.absence_notices;
create policy absence_select on public.absence_notices for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists absence_insert on public.absence_notices;
create policy absence_insert on public.absence_notices for insert to authenticated
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.notice_is_open(session_id));
drop policy if exists absence_update on public.absence_notices;
create policy absence_update on public.absence_notices for update to authenticated
  using (player_id = (select auth.uid()) and public.notice_is_open(session_id))
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.notice_is_open(session_id));
drop policy if exists absence_delete on public.absence_notices;
create policy absence_delete on public.absence_notices for delete to authenticated
  using ((player_id = (select auth.uid()) and public.notice_is_open(session_id)) or (select public.is_coach()));
drop policy if exists staff_greetings_own on public.staff_greetings;
create policy staff_greetings_own on public.staff_greetings for all to authenticated
  using (profile_id = (select auth.uid()) and (select public.is_coach()))
  with check (profile_id = (select auth.uid()) and (select public.is_coach()));
drop policy if exists player_nicknames_coach on public.player_nicknames;
create policy player_nicknames_coach on public.player_nicknames for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- ANÀLISI DE PARTITS: només qui l'ha feta (i ha de ser staff). Les marques, només dins dels seus partits.
drop policy if exists analysis_matches_owner on public.analysis_matches;
create policy analysis_matches_owner on public.analysis_matches for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));
drop policy if exists analysis_events_owner on public.analysis_events;
create policy analysis_events_owner on public.analysis_events for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner())
              and exists (select 1 from public.analysis_matches m where m.id = match_id and m.owner_id = (select auth.uid())));
drop policy if exists analysis_buttons_owner on public.analysis_buttons;
create policy analysis_buttons_owner on public.analysis_buttons for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));

drop policy if exists rival_scouting_owner on public.rival_scouting;
create policy rival_scouting_owner on public.rival_scouting for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));
drop policy if exists scouting_targets_owner on public.scouting_targets;
create policy scouting_targets_owner on public.scouting_targets for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));
-- PLANNING: el staff ho fa tot; les jugadores només llegeixen els publicats.
drop policy if exists weekly_plans_select on public.weekly_plans;
create policy weekly_plans_select on public.weekly_plans for select to authenticated
  using ((select public.is_coach()) or (published and (select public.is_player())));
drop policy if exists weekly_plans_coach on public.weekly_plans;
create policy weekly_plans_coach on public.weekly_plans for insert to authenticated
  with check ((select public.is_coach()));
drop policy if exists weekly_plans_update on public.weekly_plans;
create policy weekly_plans_update on public.weekly_plans for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists weekly_plans_delete on public.weekly_plans;
create policy weekly_plans_delete on public.weekly_plans for delete to authenticated
  using ((select public.is_coach()));

-- ENTRENO PENJAT: el veu tot l'equip; només el responsable (qui fa les plantilles) el penja o el treu.
drop policy if exists published_trainings_select on public.published_trainings;
create policy published_trainings_select on public.published_trainings for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists published_trainings_owner on public.published_trainings;
create policy published_trainings_owner on public.published_trainings for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
-- PETOS: la configuració i els canvis, només el staff (les jugadores ho veuen amb bib_schedule).
-- GRUPS: la configuració, només el staff (les jugadores ho veuen amb duty_week).
drop policy if exists duty_groups_coach on public.duty_groups;
create policy duty_groups_coach on public.duty_groups for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists duty_settings_coach on public.duty_settings;
create policy duty_settings_coach on public.duty_settings for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists bib_settings_coach on public.bib_settings;
create policy bib_settings_coach on public.bib_settings for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists bib_overrides_coach on public.bib_overrides;
create policy bib_overrides_coach on public.bib_overrides for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists mvp_votes_coach on public.mvp_votes;
create policy mvp_votes_coach on public.mvp_votes for select to authenticated using ((select public.is_coach()));
drop policy if exists mvp_votes_own on public.mvp_votes;
create policy mvp_votes_own on public.mvp_votes for select to authenticated using (voter_id = (select auth.uid()));
-- Vota una convocada, per una altra convocada, mentre la votació és oberta
drop policy if exists mvp_votes_insert on public.mvp_votes;
create policy mvp_votes_insert on public.mvp_votes for insert to authenticated
  with check (voter_id = (select auth.uid()) and (select public.is_player()) and public.mvp_open(convocation_id)
              and public.called_in(convocation_id, voter_id) and public.called_in(convocation_id, candidate_id));
-- Dinàmica: el staff fa les preguntes i llegeix (o amaga) les respostes; la jugadora només veu les preguntes obertes
-- i quantes n'ha enviat ella. Ningú no pot saber qui ha escrit cada resposta.
drop policy if exists team_questions_coach on public.team_questions;
create policy team_questions_coach on public.team_questions for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists team_questions_player on public.team_questions;
create policy team_questions_player on public.team_questions for select to authenticated using (is_open and (select public.is_player()));
drop policy if exists team_answers_coach_read on public.team_answers;
create policy team_answers_coach_read on public.team_answers for select to authenticated using ((select public.is_coach()));
drop policy if exists team_answers_coach_delete on public.team_answers;
create policy team_answers_coach_delete on public.team_answers for delete to authenticated using ((select public.is_coach()));
drop policy if exists team_answer_marks_own on public.team_answer_marks;
create policy team_answer_marks_own on public.team_answer_marks for select to authenticated using (player_id = (select auth.uid()));
drop policy if exists convocation_views_coach on public.convocation_views;
create policy convocation_views_coach on public.convocation_views for select to authenticated using ((select public.is_coach()));
drop policy if exists convocation_views_own on public.convocation_views;
create policy convocation_views_own on public.convocation_views for select to authenticated using (player_id = (select auth.uid()));
-- La jugadora apunta que l'ha vista (ella mateixa, i només si està publicada)
drop policy if exists convocation_views_insert on public.convocation_views;
create policy convocation_views_insert on public.convocation_views for insert to authenticated
  with check (player_id = (select auth.uid()) and (select public.is_player())
              and exists (select 1 from public.convocations c where c.id = convocation_id and c.published));
drop policy if exists meeting_rounds_coach on public.meeting_rounds;
create policy meeting_rounds_coach on public.meeting_rounds for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
-- La jugadora veu la ronda publicada només si hi té una reunió
drop policy if exists meeting_rounds_player on public.meeting_rounds;
create policy meeting_rounds_player on public.meeting_rounds for select to authenticated
  using (published and public.has_meeting_in(id));
drop policy if exists meeting_slots_coach on public.meeting_slots;
create policy meeting_slots_coach on public.meeting_slots for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists meeting_slots_player on public.meeting_slots;
create policy meeting_slots_player on public.meeting_slots for select to authenticated
  using (player_id = (select auth.uid()) and public.meeting_round_published(round_id));
drop policy if exists team_crests_coach on public.team_crests;
create policy team_crests_coach on public.team_crests for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists bib_numbers_coach on public.bib_numbers;
create policy bib_numbers_coach on public.bib_numbers for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

drop policy if exists tactic_boards_owner on public.tactic_boards;
create policy tactic_boards_owner on public.tactic_boards for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));
drop policy if exists corrections_owner on public.corrections;
create policy corrections_owner on public.corrections for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));

-- PLANTILLES D'ENTRENAMENT: només qui l'ha feta (i ha de ser staff).
drop policy if exists training_plans_owner on public.training_plans;
create policy training_plans_owner on public.training_plans for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));
-- FOTOS: les veu l'equip (staff i jugadores); només el staff les puja, canvia o treu.
drop policy if exists player_photos_read on public.player_photos;
create policy player_photos_read on public.player_photos for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists player_photos_write on public.player_photos;
create policy player_photos_write on public.player_photos for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()) and exists (select 1 from public.profiles p where p.id = profile_id and p.role = 'player'));
-- MINUTS: el staff els apunta; cada jugadora veu només els seus.
drop policy if exists match_minutes_staff on public.match_minutes;
create policy match_minutes_staff on public.match_minutes for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()) and exists (select 1 from public.profiles p where p.id = player_id and p.role = 'player'));
drop policy if exists match_minutes_own on public.match_minutes;
create policy match_minutes_own on public.match_minutes for select to authenticated
  using (player_id = (select auth.uid()) and (select public.is_player()));
drop policy if exists task_library_owner on public.task_library;
create policy task_library_owner on public.task_library for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_owner()))
  with check (owner_id = (select auth.uid()) and (select public.is_owner()));

drop policy if exists secret_santa_out_staff on public.secret_santa_out;
create policy secret_santa_out_staff on public.secret_santa_out for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

drop policy if exists team_settings_read on public.team_settings;
create policy team_settings_read on public.team_settings for select to authenticated
  using ((select public.is_coach()) or (select public.is_player()));
drop policy if exists team_settings_write on public.team_settings;
create policy team_settings_write on public.team_settings for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- WELLNESS: la jugadora només llegeix/escriu les seves files, i només el dia de la sessió
-- (l'RPE, també l'endemà).
-- El staff ho llegeix tot però no ho modifica. Ningú no pot esborrar des del navegador.
drop policy if exists wellness_select on public.wellness;
create policy wellness_select on public.wellness for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists wellness_insert on public.wellness;
create policy wellness_insert on public.wellness for insert to authenticated
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.wellness_is_open(session_id));
drop policy if exists wellness_update on public.wellness;
create policy wellness_update on public.wellness for update to authenticated
  using (player_id = (select auth.uid()) and public.wellness_is_open(session_id))
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.wellness_is_open(session_id));

-- RPE: mateixes regles.
drop policy if exists rpe_select on public.rpe;
create policy rpe_select on public.rpe for select to authenticated
  using (player_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists rpe_insert on public.rpe;
create policy rpe_insert on public.rpe for insert to authenticated
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.rpe_is_open(session_id));
drop policy if exists rpe_update on public.rpe;
create policy rpe_update on public.rpe for update to authenticated
  using (player_id = (select auth.uid()) and public.rpe_is_open(session_id))
  with check (player_id = (select auth.uid()) and (select public.is_player()) and public.rpe_is_open(session_id));

-- =====================================================================
-- 6. TASQUES PROGRAMADES (dins la mateixa base de dades)
--    · cada hora: multes no pagades al cap de 2 setmanes es dupliquen
--    · cada 15 minuts: multes automàtiques
--    · 5:30 i 6:30 UTC: recordatori de les 7:30 (només actua a les 7 de Barcelona)
--    · cada 6 hores: estadístiques de la Federació
--    · cada 15 minuts: avisos automàtics (petos, material, quedada i resum del staff)
--    · cada nit a les 00:05: posició de la lliga interna (per a les fletxes de pujada/baixada)
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('multes-automatiques', '*/15 * * * *', 'select public.apply_auto_fines()');
select cron.schedule('multes-duplicades', '7 * * * *', 'select public.double_overdue_fines()');
select cron.schedule('recordatori-wellness', '30 5,6 * * *', 'select public.send_wellness_reminder()');
select cron.schedule('estadistiques-fcf', '20 */6 * * *', 'select public.trigger_fcf_sync()');
select cron.schedule('avisos-automatics', '*/15 * * * *', 'select public.trigger_auto_push()');
select cron.schedule('lliga-cada-nit', '5 22,23 * * *', 'select public.snapshot_league_if_midnight()');

-- =====================================================================
-- 5. EL TEU COMPTE D'ENTRENADOR (només la primera vegada)
--    Abans: Authentication > Users > "Add user" > "Create new user"
--    amb el teu correu i una contrasenya (marca "Auto Confirm User").
--    Després canvia EL_TEU_CORREU@exemple.com pel teu correu i executa-ho.
--    (La resta del staff la podràs afegir des de l'app.)
-- =====================================================================
insert into public.profiles (id, role, display_name)
select id, 'coach', 'Entrenador'
from auth.users
where email = lower('EL_TEU_CORREU@exemple.com')
on conflict (id) do update set role = 'coach';

-- Responsable de l'app: el primer entrenador (només es posa si encara no n'hi ha).
update public.team_settings set owner_id = (select id from public.profiles where role = 'coach' order by created_at, id limit 1)
where id and owner_id is null;
