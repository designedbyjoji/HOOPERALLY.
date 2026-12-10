-- HOOPERALLY. database schema (Postgres / Neon).
-- Idempotent: safe to run again with `npm run db:migrate`.

create table if not exists users (
  id               text primary key,
  provider         text not null check (provider in ('google', 'line')),
  provider_id      text not null,
  handle           text not null,
  display_name     text not null,
  email            text,
  avatar_url       text,
  profile_complete boolean not null default false,
  gender           text not null default 'other' check (gender in ('male', 'female', 'other')),
  height           integer not null default 175 check (height between 120 and 230),
  weight           integer not null default 70 check (weight between 30 and 200),
  positions        text[] not null default '{}',
  intensity        text not null default 'mid' check (intensity in ('high', 'mid', 'low')),
  show_basic_info  boolean not null default true,
  avatar_hue       integer not null default 20 check (avatar_hue between 0 and 359),
  created_at       timestamptz not null default now(),
  unique (provider, provider_id)
);
create unique index if not exists users_handle_lower on users (lower(handle));

create table if not exists courts (
  id      text primary key,
  name    text not null,
  address text not null,
  lat     double precision not null,
  lng     double precision not null,
  indoor  boolean not null,
  hue     integer not null
);

create table if not exists games (
  id         text primary key,
  title      text not null,
  host_id    text not null references users (id) on delete cascade,
  court_id   text not null references courts (id),
  date       text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time   text not null check (end_time ~ '^\d{2}:\d{2}$'),
  intensity  text not null check (intensity in ('high', 'mid', 'low')),
  capacity   integer not null check (capacity between 2 and 30),
  fee        integer not null default 0 check (fee between 0 and 5000),
  notes      text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists games_date on games (date);

create table if not exists game_players (
  game_id   text not null references games (id) on delete cascade,
  user_id   text not null references users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index if not exists game_players_user on game_players (user_id);

-- One row per pair of users; pair_key is the two ids sorted and joined with '|'.
create table if not exists friendships (
  pair_key   text primary key,
  from_id    text not null references users (id) on delete cascade,
  to_id      text not null references users (id) on delete cascade,
  status     text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now()
);
create index if not exists friendships_from on friendships (from_id);
create index if not exists friendships_to on friendships (to_id);

create table if not exists messages (
  id         text primary key,
  thread_key text not null,
  from_id    text not null references users (id) on delete cascade,
  to_id      text not null references users (id) on delete cascade,
  kind       text not null check (kind in ('text', 'game')),
  text       text not null default '',
  game_id    text references games (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists messages_from on messages (from_id, created_at);
create index if not exists messages_to on messages (to_id, created_at);

create table if not exists results (
  user_id text not null references users (id) on delete cascade,
  game_id text not null references games (id) on delete cascade,
  result  text not null check (result in ('win', 'loss')),
  primary key (user_id, game_id)
);

-- Courts (Taipei). Update with: insert … on conflict (id) do update.
insert into courts (id, name, address, lat, lng, indoor, hue) values
  ('c-daan', '大安運動中心', '台北市大安區辛亥路三段55號', 25.0207, 121.5456, true, 18),
  ('c-xinyi', '信義運動中心', '台北市信義區松勤街100號', 25.0313, 121.565, true, 210),
  ('c-nangang', '南港運動中心', '台北市南港區玉成街69號', 25.0469, 121.5847, true, 260),
  ('c-wenshan', '文山運動中心', '台北市文山區興隆路三段222號', 24.9993, 121.5576, true, 160),
  ('c-zhongshan', '中山運動中心', '台北市中山區中山北路二段44巷2號', 25.0548, 121.5226, true, 40),
  ('c-songshan', '松山運動中心', '台北市松山區敦化北路1號', 25.0486, 121.55, true, 330),
  ('c-ntu', '台大綜合體育館', '台北市大安區羅斯福路四段1號', 25.0213, 121.5354, true, 0),
  ('c-xinsheng', '新生公園籃球場', '台北市中山區新生北路三段', 25.07, 121.5303, false, 100),
  ('c-youth', '青年公園籃球場', '台北市萬華區水源路199號', 25.0228, 121.505, false, 190),
  ('c-dajia', '大佳河濱公園籃球場', '台北市中山區濱江街5號', 25.0756, 121.539, false, 140)
on conflict (id) do nothing;
