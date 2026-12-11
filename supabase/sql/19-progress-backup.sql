-- Study progress backup (sign-in + progress backup, Part 1):
-- each word's FSRS state, every answer, homework, app settings.
-- The phone stays the main copy; sync.ts sends changes here through the outbox.

create table public.user_cards (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  word_id text not null,
  fsrs jsonb not null,
  due timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, word_id)
);

create table public.user_review_log (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  device text not null,          -- which phone logged it (local ids restart on each phone)
  local_id bigint not null,
  word_id text not null,
  rating smallint not null check (rating between 1 and 4),
  was_new boolean not null,
  voice_id text,
  guess_off int,
  mode text not null,
  exam_id text,
  wave smallint,
  reviewed_at timestamptz not null,
  primary key (user_id, device, local_id)
);
create index on public.user_review_log (user_id, reviewed_at);

create table public.user_homework_sessions (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  group_id text not null,
  unit_id text not null,
  kind text not null,
  state jsonb not null,
  started_at timestamptz not null,
  updated_at timestamptz not null,
  finished_at timestamptz,
  primary key (user_id, id)
);

create table public.user_homework_done (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  word_id text not null,
  finished_at timestamptz not null,
  primary key (user_id, word_id)
);

create table public.user_app_settings (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,
  value text not null,
  primary key (user_id, key)
);

-- Owner-only, like every other table
alter table public.user_cards enable row level security;
alter table public.user_review_log enable row level security;
alter table public.user_homework_sessions enable row level security;
alter table public.user_homework_done enable row level security;
alter table public.user_app_settings enable row level security;

create policy "Own rows" on public.user_cards
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own rows" on public.user_review_log
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own rows" on public.user_homework_sessions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own rows" on public.user_homework_done
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own rows" on public.user_app_settings
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
