-- Phase 1: units (Group → Unit → words), only for groups made in the app.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

create table public.user_units (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,              -- app id: un + base36 + random
  group_id   text not null,              -- a group from user_groups
  name       text not null,
  position   int  not null default 0,    -- order within the group
  quiz_date  timestamptz,                -- optional
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.user_units enable row level security;
create policy "Own units" on public.user_units for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh (function from step 1)
create trigger user_units_touch before update on public.user_units
  for each row execute function public.touch_updated_at();

-- Which unit a word is in (null = "No unit").
-- Moving a word between units doesn't reset its voices: guard_user_word (02-audio-jobs.sql)
-- only resets audio_status when the word or Korean sentence changes.
alter table public.user_words add column unit_id text;
