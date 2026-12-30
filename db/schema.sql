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
-- 身高 / 體重 are 選填 (App Store 5.1.1): null when not filled in. New accounts start without them.
alter table users alter column height drop not null;
alter table users alter column height drop default;
alter table users alter column weight drop not null;
alter table users alter column weight drop default;
-- Sign in with Apple (iOS app).
alter table users drop constraint if exists users_provider_check;
alter table users add constraint users_provider_check check (provider in ('google', 'line', 'apple'));
-- For 刪除帳號 to revoke the app's access to their Apple ID (api/_lib/appleTokens.ts). Never sent to the app.
alter table users add column if not exists apple_refresh_token text;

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
-- 私人球局: only the host's friends find it on 球局地圖; a shared link, QR code or chat invite still lets anyone join.
alter table games add column if not exists is_private boolean not null default false;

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
-- when the request was accepted, for 通知 (null for friendships accepted before this column existed)
alter table friendships add column if not exists accepted_at timestamptz;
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

-- 球局歌單: playlists / albums a user imported by pasting a Spotify, Apple Music or YouTube Music link.
-- Title and cover are read from the service (oEmbed or page meta tags) when the link is added.
create table if not exists playlists (
  id          text primary key,
  user_id     text not null references users (id) on delete cascade,
  service     text not null,
  kind        text not null check (kind in ('playlist', 'album')),
  external_id text not null,
  url         text not null,
  title       text not null,
  cover_url   text,
  is_default  boolean not null default false,
  created_at  timestamptz not null default now()
);
-- Upgrade from the first, Spotify-only version (spotify_id, no service / url).
do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'playlists' and column_name = 'spotify_id') then
    alter table playlists rename column spotify_id to external_id;
  end if;
end $$;
alter table playlists add column if not exists service text not null default 'spotify';
alter table playlists alter column service drop default;
alter table playlists add column if not exists url text;
update playlists set url = 'https://open.spotify.com/' || kind || '/' || external_id where url is null and service = 'spotify';
alter table playlists alter column url set not null;
alter table playlists drop constraint if exists playlists_user_id_kind_spotify_id_key;
alter table playlists drop constraint if exists playlists_service_check;
alter table playlists add constraint playlists_service_check check (service in ('spotify', 'apple', 'youtube'));
create unique index if not exists playlists_user_item on playlists (user_id, service, external_id);
create index if not exists playlists_user on playlists (user_id, created_at);
-- at most one default per user
create unique index if not exists playlists_one_default on playlists (user_id) where is_default;

-- Courts players added themselves from Google Maps: the Google place id (one court per place) and who added it.
alter table courts add column if not exists place_id text;
alter table courts add column if not exists created_by text references users (id) on delete set null;
alter table courts add column if not exists created_at timestamptz not null default now();
create unique index if not exists courts_place_id on courts (place_id);

-- 收藏球場: courts a user saved. One of them can be the default (shown first).
create table if not exists favorite_courts (
  user_id    text not null references users (id) on delete cascade,
  court_id   text not null references courts (id) on delete cascade,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, court_id)
);
create index if not exists favorite_courts_user on favorite_courts (user_id, created_at);
-- at most one default per user
create unique index if not exists favorite_courts_one_default on favorite_courts (user_id) where is_default;

-- 實戰球鞋櫃: shoes a user plays in. Brand and model are free text (picked from suggestions or typed);
-- photo is the URL of the player's own photo in Vercel Blob; photo_v starts with 'cut-' for a cut-out photo.
create table if not exists shoes (
  id         text primary key,
  user_id    text not null references users (id) on delete cascade,
  brand      text not null,
  model      text not null,
  photo      text,
  photo_v    text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists shoes_user on shoes (user_id, created_at);
-- at most one default per user
create unique index if not exists shoes_one_default on shoes (user_id) where is_default;
-- Whether other players saw your whole 實戰球鞋櫃 on your Hooper Profile. Replaced by shoes.is_public (one pair at a time);
-- kept only to carry each player's choice over to their shoes, below.
alter table users add column if not exists show_shoes boolean not null default true;
-- 公開在我的 HOOPER 檔案, one pair at a time. Off for a new pair unless the player turns it on; pairs that were
-- already shown (users.show_shoes) stay shown.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'shoes' and column_name = 'is_public') then
    alter table shoes add column is_public boolean not null default false;
    update shoes s set is_public = u.show_shoes from users u where u.id = s.user_id;
  end if;
end $$;
-- 公開在我的 HOOPER 檔案, one playlist at a time. Playlists were never shown to others before, so all start private.
alter table playlists add column if not exists is_public boolean not null default false;
-- Last time the app was open on screen (updated by each GET /api/state poll): skip chat pushes while it is.
alter table users add column if not exists last_active_at timestamptz;
-- avatar_url is the URL of a photo the player uploaded (in Vercel Blob) or LINE / Google's.
-- users.avatar_v was the version of a photo once kept in the database; no longer used.
alter table users drop column if exists avatar_v;
-- Looking up the games and users concerning one player (/api/state).
create index if not exists games_host on games (host_id);
create index if not exists messages_game on messages (game_id) where game_id is not null;

-- Web Push / APNs: one row per browser or phone that turned on notifications, and per account signed in
-- on it (多帳號, below). Signing out of an account there drops its row. Dead endpoints are removed when a push fails.
create table if not exists push_subscriptions (
  endpoint   text primary key,
  user_id    text not null references users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on push_subscriptions (user_id);
-- 多帳號: every account signed in on a device gets that device's notifications, so one endpoint can
-- belong to several users. Older databases had the endpoint alone as the key.
do $$ begin
  if (select array_length(conkey, 1) from pg_constraint where conname = 'push_subscriptions_pkey') = 1 then
    alter table push_subscriptions drop constraint push_subscriptions_pkey;
    alter table push_subscriptions add primary key (endpoint, user_id);
  end if;
end $$;

-- 球員卡收藏: finished cards made in 球員卡生成器. Only the two pictures (front / back, JPEG in Vercel Blob),
-- never the photos or signature they were made from (those stay on the player's device).
-- is_public: shown on the player's HOOPER 檔案. hidden: taken down by an admin after a report.
create table if not exists player_cards (
  id         text primary key,
  user_id    text not null references users (id) on delete cascade,
  name       text not null default '',
  front      text not null,
  back       text not null,
  is_public  boolean not null default false,
  hidden     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists player_cards_user on player_cards (user_id, created_at);
-- the card's 隊名 and 背號, shown under its name when opened ('' on cards kept before they were saved)
alter table player_cards add column if not exists team text not null default '';
alter table player_cards add column if not exists number text not null default '';
-- 封鎖: blocker_id no longer sees blocked_id, and the other way round (chats, profiles, search, games
-- they host); neither can message, friend or join the other. Listed under 設定與動態 → 已封鎖的用戶.
create table if not exists blocks (
  blocker_id text not null references users (id) on delete cascade,
  blocked_id text not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
create index if not exists blocks_blocked on blocks (blocked_id);
-- 檢舉 of a public card: one per player per card.
create table if not exists card_reports (
  card_id     text not null references player_cards (id) on delete cascade,
  reporter_id text not null references users (id) on delete cascade,
  reason      text not null,
  created_at  timestamptz not null default now(),
  primary key (card_id, reporter_id)
);
-- 檢舉 a player (from their HOOPER 檔案) or one of their chat messages (App Store 1.2). Read in 管理後台.
-- reason: harassment / inappropriate / impersonation / scam / other. message_text: the reported message as it was,
-- kept even if the message goes. The reporter's id goes when they delete their account; the report stays.
create table if not exists user_reports (
  id           text primary key,
  reporter_id  text references users (id) on delete set null,
  reported_id  text not null references users (id) on delete cascade,
  message_id   text references messages (id) on delete set null,
  message_text text not null default '',
  reason       text not null,
  note         text not null default '',
  done         boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists user_reports_reported on user_reports (reported_id);
create index if not exists user_reports_reporter on user_reports (reporter_id, created_at);
-- 停權 by an admin after a report: the player can't host, join, message, friend or change what others see,
-- and their games and profile drop out of others' 球局地圖 and search. null: not suspended.
alter table users add column if not exists suspended_at timestamptz;

-- 分享球員卡: a 球員卡收藏 card sent in a chat (kind 'card'). The friend sees it whether or not it's public,
-- until it's deleted (card_id becomes null) or taken down after a 檢舉 (hidden): then it shows as 已刪除.
alter table messages add column if not exists card_id text references player_cards (id) on delete set null;
alter table messages drop constraint if exists messages_kind_check;
alter table messages add constraint messages_kind_check check (kind in ('text', 'game', 'card'));

-- 回覆: a chat message answering an earlier one of the same conversation. Becomes null when that one is 收回.
alter table messages add column if not exists reply_to_id text references messages (id) on delete set null;
-- 為自己刪除: a message one of the two no longer sees; the other still does.
create table if not exists message_hidden (
  user_id    text not null references users (id) on delete cascade,
  message_id text not null references messages (id) on delete cascade,
  primary key (user_id, message_id)
);
-- 聊天室設定, one row per player per conversation (other_id: the other player): 置頂 (pinned_at, the
-- latest pinned first) and 靜音 (no push for that conversation). 刪除對話 hides its messages (message_hidden).
create table if not exists thread_settings (
  user_id   text not null references users (id) on delete cascade,
  other_id  text not null references users (id) on delete cascade,
  pinned_at timestamptz,
  muted     boolean not null default false,
  primary key (user_id, other_id)
);
create index if not exists thread_settings_other on thread_settings (other_id) where muted;

-- 用戶回饋 (聯繫開發者, /me/feedback): what players tell the developer; read in 管理後台.
-- kind: idea (功能建議) / bug (問題回報) / other. device: the browser's user agent, to reproduce bugs.
create table if not exists feedback (
  id         text primary key,
  user_id    text not null references users (id) on delete cascade,
  kind       text not null,
  body       text not null,
  device     text not null default '',
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists feedback_user on feedback (user_id, created_at);

-- 賽事刊登 (Home「打個比賽？」, /events/new): a tournament's organizer asks for a card on Home; an admin approves it in 管理後台.
-- title: 主標題 (e.g. 2027 夏日街頭籃球賽). subtitle: 附標題 (e.g. Summer Hoops). tagline1/2: the two-line Slogan.
-- image: the 主視覺 (its URL in Vercel Blob). url: where 了解更多 goes. contact / note: for the admin only, never sent to others.
-- status: pending → approved (shown on Home) / rejected (退回修改: admin_note says what to change; the organizer edits it and it is
-- pending again); approved → ended (taken down). consented_at: when the organizer agreed to
-- let us show the title, Slogan and 主視覺 on Home (see public/privacy.html 第五條).
create table if not exists event_listings (
  id           text primary key,
  user_id      text not null references users (id) on delete cascade,
  title        text not null,
  subtitle     text not null default '',
  tagline1     text not null default '',
  tagline2     text not null default '',
  image        text not null,
  url          text not null,
  organizer    text not null,
  contact      text not null,
  starts_on    date,
  ends_on      date,
  note         text not null default '',
  status       text not null default 'pending',
  admin_note   text not null default '',
  consented_at timestamptz not null default now(),
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists event_listings_user on event_listings (user_id, created_at);
create index if not exists event_listings_status on event_listings (status, reviewed_at);

-- 球局倒數 (iOS Live Activity): the push token of each phone's countdown for a game its player is in,
-- so joining, leaving, editing or cancelling the game updates it (api/_lib/liveActivity.ts).
create table if not exists live_activities (
  token      text primary key,
  user_id    text not null references users (id) on delete cascade,
  game_id    text not null references games (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists live_activities_game on live_activities (game_id);

-- 球局評分: after a game ends, each of its players (the host too) rates it 1–5 (a basketball each). score null:
-- they closed it (✕) without rating, and aren't asked again. No edit once sent. host_id is kept with the row so
-- the host's average (users[].stats.rating, counting only others' scores, shown from 3 on) survives the game
-- being deleted. game_id has no foreign key for the same reason.
create table if not exists game_ratings (
  game_id    text not null,
  user_id    text not null references users (id) on delete cascade,
  host_id    text not null references users (id) on delete cascade,
  score      integer check (score between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index if not exists game_ratings_host on game_ratings (host_id) where score is not null;
create index if not exists game_ratings_user on game_ratings (user_id, created_at);
-- 通知 of a game that changed or is gone (src/lib/notifications.ts): 球局異動 (new day, time or place) and 球局已取消
-- (by the host, or as the host deleted their account). The rest of 通知 is worked out from the state the app has, but a
-- cancelled game leaves nothing behind, so these are kept here, for 30 days. kind: changed / cancelled / host_deleted.
-- title: the game's title then. detail: 異動 its new 日期與時間 (M/D HH:MM–HH:MM); 取消 when it was (M/D HH:MM).
-- game_id has no foreign key: the game may be gone.
create table if not exists game_notices (
  id         text primary key,
  user_id    text not null references users (id) on delete cascade,
  game_id    text not null,
  kind       text not null,
  title      text not null,
  detail     text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists game_notices_user on game_notices (user_id, created_at);
-- 評價我們 (Rate App): when the player was last asked and what they answered (up / down / dismiss). Asked after
-- their 3rd 球局評分, then again at most every 90 days, never again once they answered up.
alter table users add column if not exists app_review_at timestamptz;
alter table users add column if not exists app_review_answer text;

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
