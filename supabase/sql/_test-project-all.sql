-- All schema scripts 01–31 for the TEST project, in number order.
-- Made from the files in supabase/sql. Left out: 03 and 11 (the background job scripts),
-- 22-dev-account.sql (test accounts must never get the developer flag), the make-audio job
-- at the end of 21-dictionary-voice.sql, and one comment in 10 about running script 11.
-- Don't edit this file: change the numbered file and rebuild it.


-- ============================================================
-- 01-user-tables.sql
-- ============================================================

-- Step 1 (already run on 2026-11-29): tables for words and groups added in the app, with RLS.
-- Kept here as a record; don't run it again.

-- Groups you create in the app
create table public.user_groups (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,               -- app id, e.g. ug + base36
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Words you add in the app (group_id can be one of your groups or a built-in group)
create table public.user_words (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null,             -- app id, e.g. u + base36
  group_id     text not null,
  word         text not null,
  meaning      text not null default '',
  sentence_ko  text not null default '',
  sentence_en  text not null default '',
  level        text,
  audio_status text not null default 'waiting' check (audio_status in ('waiting', 'ready')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, id)
);

-- Your edits/deletions of built-in words (null = unchanged)
create table public.word_edits (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word_id      text not null,             -- built-in id, e.g. w74119b
  word         text,
  meaning      text,
  sentence_ko  text,
  sentence_en  text,
  deleted      boolean not null default false,
  audio_status text not null default 'waiting' check (audio_status in ('waiting', 'ready')),
  updated_at   timestamptz not null default now(),
  primary key (user_id, word_id)
);

-- Each user can only see and change their own rows
alter table public.user_groups enable row level security;
alter table public.user_words  enable row level security;
alter table public.word_edits  enable row level security;

create policy "Own groups" on public.user_groups for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own words" on public.user_words for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own edits" on public.word_edits for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh, and stops the app from marking audio "ready"
create or replace function public.guard_audio_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT'
       or new.word is distinct from old.word
       or new.sentence_ko is distinct from old.sentence_ko then
      new.audio_status := 'waiting';
    else
      new.audio_status := old.audio_status;
    end if;
  end if;
  return new;
end $$;

create trigger user_words_guard before insert or update on public.user_words
  for each row execute function public.guard_audio_status();
create trigger word_edits_guard before insert or update on public.word_edits
  for each row execute function public.guard_audio_status();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger user_groups_touch before update on public.user_groups
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 02-audio-jobs.sql
-- ============================================================

-- Step 2, part 1: what the make-audio Edge Function needs.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

-- 1. New columns on user_words (only the server fills these in)
alter table public.user_words
  add column sentence_en_auto text,                      -- machine translation (the app prefers sentence_en if you typed one)
  add column audio_attempts   int not null default 0,    -- how many times the server has tried
  add column audio_claimed_at timestamptz,               -- when a run picked this word up
  add column audio_ready_at   timestamptz,               -- when the 12 recordings were finished
  add column audio_error      text;                      -- last error, if any

-- 2. The app can't change the server's columns. Changing the word or the Korean
--    sentence starts over: back to 'waiting', and a new translation if the sentence changed.
create or replace function public.guard_user_word()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.audio_status     := 'waiting';
      new.sentence_en_auto := null;
      new.audio_attempts   := 0;
      new.audio_claimed_at := null;
      new.audio_ready_at   := null;
      new.audio_error      := null;
    elsif new.word is distinct from old.word or new.sentence_ko is distinct from old.sentence_ko then
      new.audio_status     := 'waiting';
      new.sentence_en_auto := case when new.sentence_ko is distinct from old.sentence_ko
                                   then null else old.sentence_en_auto end;
      new.audio_attempts   := 0;
      new.audio_claimed_at := null;
      new.audio_ready_at   := null;
      new.audio_error      := null;
    else
      new.audio_status     := old.audio_status;
      new.sentence_en_auto := old.sentence_en_auto;
      new.audio_attempts   := old.audio_attempts;
      new.audio_claimed_at := old.audio_claimed_at;
      new.audio_ready_at   := old.audio_ready_at;
      new.audio_error      := old.audio_error;
    end if;
  end if;
  return new;
end $$;

drop trigger user_words_guard on public.user_words;
create trigger user_words_guard before insert or update on public.user_words
  for each row execute function public.guard_user_word();

-- 3. Hands the function the next words to make (oldest first). Two runs at the same time
--    never get the same word. A word is retried after 10 minutes, at most 3 tries in total.
create or replace function public.claim_audio_jobs(max_words int)
returns setof public.user_words
language sql set search_path = '' as $$
  update public.user_words w
  set audio_claimed_at = now(), audio_attempts = w.audio_attempts + 1
  where (w.user_id, w.id) in (
    select user_id, id from public.user_words
    where audio_status = 'waiting'
      and audio_attempts < 3
      and (audio_claimed_at is null or audio_claimed_at < now() - interval '10 minutes')
    order by updated_at
    limit max_words
    for update skip locked
  )
  returning w.*;
$$;

-- Only the server (secret key) may call it, not the app
revoke execute on function public.claim_audio_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_audio_jobs(int) to service_role;

-- 4. Private bucket for the recordings: <user id>/<word id>/<voice>-word.mp3 and -sentence.mp3
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('word-audio', 'word-audio', false, 1048576, array['audio/mpeg'])
on conflict (id) do nothing;

-- Each person can only download files in their own folder. Only the server can upload.
create policy "Read own word audio" on storage.objects for select to authenticated
  using (bucket_id = 'word-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);


-- ============================================================
-- 04-units.sql
-- ============================================================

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


-- ============================================================
-- 05-course-settings.sql
-- ============================================================

-- Phase 2: per-course settings (homework numbers), only for groups made in the app.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

create table public.user_course_settings (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  group_id   text not null,               -- a group from user_groups
  settings   jsonb not null default '{}', -- only the values you changed; missing = default
  updated_at timestamptz not null default now(),
  primary key (user_id, group_id)
);

alter table public.user_course_settings enable row level security;
create policy "Own course settings" on public.user_course_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh (function from step 1)
create trigger user_course_settings_touch before update on public.user_course_settings
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 06-exams.sql
-- ============================================================

-- Phase 3 (part 1): books on units, and exams (quiz / midterm / final).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

-- Which book a unit belongs to, e.g. '4A' (null = no book)
alter table public.user_units add column book text;
-- user_units.quiz_date is no longer used: dates now live in user_exams.

create table public.user_exams (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,                       -- app id: ex + base36 + random
  group_id   text not null,                       -- a group from user_groups
  name       text not null,                       -- "Quiz 3", "Midterm"
  kind       text not null default 'other'
             check (kind in ('quiz', 'midterm', 'final', 'other')),
  exam_date  timestamptz,                         -- optional
  unit_ids   jsonb not null default '[]',         -- chosen units
  books      jsonb not null default '[]',         -- chosen books ('4A'); both empty = all units
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.user_exams enable row level security;
create policy "Own exams" on public.user_exams for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh (function from step 1)
create trigger user_exams_touch before update on public.user_exams
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 07-tricky-words.sql
-- ============================================================

-- Phase 3 (part 2): tricky word history (never deleted, only updated).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

create table public.user_tricky_words (
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word_id         text not null,                 -- built-in (w…) or app-added (u…) word
  status          text not null default 'tricky'
                  check (status in ('tricky', 'improving', 'solid')),
  source          text not null                  -- where the last miss happened
                  check (source in ('homework', 'review', 'exam', 'prep')),
  miss_count      int  not null default 1,
  first_marked_at timestamptz not null,
  last_missed_at  timestamptz not null,
  correct_days    int  not null default 0,        -- right on this many days in a row since the last miss
  last_correct_at timestamptz,
  last_seen_at    timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (user_id, word_id)
);

alter table public.user_tricky_words enable row level security;
create policy "Own tricky words" on public.user_tricky_words for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh (function from step 1)
create trigger user_tricky_words_touch before update on public.user_tricky_words
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 08-homework-sets.sql
-- ============================================================

-- Phase 4a: homework sets (Group → Book → Unit → Set → words). Run once in the SQL Editor.
create table public.user_homework_sets (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  group_id text not null,
  unit_id text not null,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.user_homework_sets enable row level security;
create policy "Own homework sets" on public.user_homework_sets
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create trigger user_homework_sets_touch before update on public.user_homework_sets
  for each row execute function public.touch_updated_at();

alter table public.user_words add column set_id text;


-- ============================================================
-- 09-word-track.sql
-- ============================================================

-- Phase 4: each word's track (Keep / Quiz only / Already know). Run once in the SQL Editor.
alter table public.user_words
  add column track text not null default 'keep'
  check (track in ('keep', 'quiz', 'known'));


-- ============================================================
-- 10-mastery.sql
-- ============================================================

-- Mastery test, Part 1: audio-only clips and the checks you've done.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

-- 1. Tricky history: a missed mastery check is a new source
alter table public.user_tricky_words drop constraint user_tricky_words_source_check;
alter table public.user_tricky_words add constraint user_tricky_words_source_check
  check (source in ('homework', 'review', 'exam', 'prep', 'mastery'));

-- 2. Clips the app asks for; the server makes the voices and the translation
create table public.user_mastery_clips (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          text not null,                        -- mc…
  word_id     text not null,
  lines       jsonb not null,                       -- ["가 line", "나 line"] (1–4 lines)
  voices      text[] not null,                      -- Chirp voice per speaker, e.g. {Zephyr,Charon}
  clip_ref    text not null,                        -- dictionary entry + which example
  status      text not null default 'waiting' check (status in ('waiting', 'ready', 'failed')),
  text_en     text,                                 -- English translation (server)
  attempts    int  not null default 0,
  claimed_at  timestamptz,
  ready_at    timestamptz,
  error       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, id),
  check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 4),
  check (cardinality(voices) between 1 and 2)
);
alter table public.user_mastery_clips enable row level security;
create policy "Own mastery clips" on public.user_mastery_clips for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- The app can't set the server's columns; a new request always starts as 'waiting'
create or replace function public.guard_mastery_clip()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.status := 'waiting'; new.text_en := null; new.attempts := 0;
      new.claimed_at := null; new.ready_at := null; new.error := null;
    else
      new.lines := old.lines; new.voices := old.voices;   -- a clip's text never changes
      new.status := old.status; new.text_en := old.text_en; new.attempts := old.attempts;
      new.claimed_at := old.claimed_at; new.ready_at := old.ready_at; new.error := old.error;
    end if;
  end if;
  return new;
end $$;
create trigger user_mastery_clips_guard before insert or update on public.user_mastery_clips
  for each row execute function public.guard_mastery_clip();

-- Hands make-clip the next clips (oldest first), never the same one twice at once; 3 tries max
create or replace function public.claim_clip_jobs(max_clips int)
returns setof public.user_mastery_clips
language sql set search_path = '' as $$
  update public.user_mastery_clips c
  set claimed_at = now(), attempts = c.attempts + 1
  where (c.user_id, c.id) in (
    select user_id, id from public.user_mastery_clips
    where status = 'waiting' and attempts < 3
      and (claimed_at is null or claimed_at < now() - interval '10 minutes')
    order by created_at
    limit max_clips
    for update skip locked
  )
  returning c.*;
$$;
revoke execute on function public.claim_clip_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_clip_jobs(int) to service_role;

-- 3. Every mastery check you've done (never deleted)
create table public.user_mastery_checks (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,                         -- mk…
  word_id    text not null,
  at         timestamptz not null,
  layout     text not null check (layout in ('audio', 'video')),
  clip_ref   text not null,
  gist       text not null default '',              -- what you wrote ('' = Didn't catch it)
  result     text not null check (result in ('got', 'partly', 'missed')),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.user_mastery_checks enable row level security;
create policy "Own mastery checks" on public.user_mastery_checks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create trigger user_mastery_checks_touch before update on public.user_mastery_checks
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 12-writing.sql
-- ============================================================

-- Writing practice, Part 1: pieces you write with your words (app: lib/writing.ts, outbox kind 'writing').
-- Drafts are backed up when you leave the writing screen, finished pieces right away.
-- ai_feedback is for Part 2 (filled by the server); the app never sends it.
create table public.user_writing (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null, group_id text not null, unit_id text, set_id text, scope text not null,
  format text not null check (format in ('sentences', 'paragraph', 'topik54')),
  style text not null check (style in ('haeyo', 'handa')),
  prompt text not null default '', words jsonb not null default '[]',
  text text not null default '' check (char_length(text) <= 10000),
  offline_checks jsonb, ai_feedback jsonb,
  status text not null default 'draft' check (status in ('draft', 'finished', 'waiting', 'checked')),
  seconds_spent int not null default 0, created_at timestamptz not null,
  updated_at timestamptz not null default now(), primary key (user_id, id));
alter table public.user_writing enable row level security;
create policy "Own writing" on public.user_writing for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create trigger user_writing_touch before update on public.user_writing
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 13-course-events.sql
-- ============================================================

-- Review waves Part 5: projects and presentations on a course's calendar (busy nights).
-- (As first run; 14-course-events-key.sql fixes the key to match the other tables.)
create table public.user_course_events (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  group_id text not null,
  kind text not null check (kind in ('project', 'presentation')),
  name text not null,
  event_date bigint not null,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);
alter table public.user_course_events enable row level security;
create policy "own events" on public.user_course_events
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());


-- ============================================================
-- 14-course-events-key.sql
-- ============================================================

-- Fix for 13: the app saves rows by (user_id, id) like every other table, and updated_at
-- should refresh on every change. The table is empty, so this is safe to run.
alter table public.user_course_events drop constraint user_course_events_pkey;
alter table public.user_course_events add primary key (user_id, id);
create trigger user_course_events_touch before update on public.user_course_events
  for each row execute function public.touch_updated_at();


-- ============================================================
-- 15-tricky-quiz-source.sql
-- ============================================================

-- Review waves Part 4: words marked as missed on a paper quiz are tricky with source 'quiz'
alter table public.user_tricky_words drop constraint user_tricky_words_source_check;
alter table public.user_tricky_words add constraint user_tricky_words_source_check
  check (source in ('homework', 'review', 'exam', 'prep', 'mastery', 'quiz'));


-- ============================================================
-- 16-writing-checks.sql
-- ============================================================

-- Writing practice Part 2: one row per AI check (check-writing Edge Function).
-- The daily limit counts these rows; feedback is kept with them.
create table public.user_writing_checks (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entry_id text not null,
  created_at timestamptz not null default now(),
  input_chars int not null,
  model text not null,
  input_tokens int,
  output_tokens int,
  feedback jsonb
);
create index on public.user_writing_checks (user_id, created_at);
alter table public.user_writing_checks enable row level security;
-- You can read your own checks; only the Edge Function (secret key) can add them
create policy "Read own checks" on public.user_writing_checks
  for select to authenticated using (user_id = auth.uid());


-- ============================================================
-- 17-tricky-writing-source.sql
-- ============================================================

-- Writing practice Part 3: words used wrongly in writing are tricky with source 'writing'
alter table public.user_tricky_words drop constraint user_tricky_words_source_check;
alter table public.user_tricky_words add constraint user_tricky_words_source_check
  check (source in ('homework', 'review', 'exam', 'prep', 'mastery', 'quiz', 'writing'));


-- ============================================================
-- 18-word-lookups.sql
-- ============================================================

-- Add words: AI meaning + example for phrases and grammar patterns krdict doesn't have
-- (explain-word Edge Function). The daily limit counts these rows.
create table public.user_word_lookups (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  word text not null,
  created_at timestamptz not null default now(),
  model text not null
);
create index on public.user_word_lookups (user_id, created_at);
alter table public.user_word_lookups enable row level security;
-- You can read your own lookups; only the Edge Function (secret key) can add them
create policy "Read own lookups" on public.user_word_lookups
  for select to authenticated using (user_id = auth.uid());


-- ============================================================
-- 19-progress-backup.sql
-- ============================================================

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


-- ============================================================
-- 20-dict-usage.sql
-- ============================================================

-- Dictionary lookups per user per day (limit in the krdict Edge Function). Counts only, no words.
create table public.user_dict_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default current_date,
  lookups int not null default 0,
  primary key (user_id, day)
);
alter table public.user_dict_usage enable row level security;
create policy "Read own usage" on public.user_dict_usage
  for select to authenticated using (user_id = auth.uid());

-- Adds one lookup; false when the user is over the limit. Only the Edge Function (secret key) can call it.
create function public.count_dict_lookup(p_user uuid, p_max int) returns boolean
language sql security definer set search_path = public as $$
  insert into public.user_dict_usage as u (user_id, day, lookups) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set lookups = u.lookups + 1
  returning lookups <= p_max;
$$;
revoke execute on function public.count_dict_lookup(uuid, int) from public, anon, authenticated;


-- ============================================================
-- 21-dictionary-voice.sql
-- ============================================================

-- Dictionary voice: a real person saying the word, from 한국어기초사전 (국립국어원, CC BY-SA 2.0 KR).
-- make-audio saves it as <user>/<word>/dictionary-word.mp3 next to the 12 Chirp files.
-- dict_audio: null = not looked up yet, 'yes' = file saved, 'none' = the dictionary has no recording.

alter table public.user_words
  add column dict_audio text check (dict_audio in ('yes', 'none')),
  add column dict_tries int not null default 0;

-- The app never sets these; when it changes the word, the recording is looked up again
create or replace function public.guard_dict_audio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' or new.word is distinct from old.word then
      new.dict_audio := null;
      new.dict_tries := 0;
    else
      new.dict_audio := old.dict_audio;
      new.dict_tries := old.dict_tries;
    end if;
  end if;
  return new;
end $$;

create trigger user_words_dict_guard before insert or update on public.user_words
  for each row execute function public.guard_dict_audio();


-- ============================================================
-- 23-problem-reports.sql
-- ============================================================

-- Problem reports (Settings → PROBLEM REPORTS) with a status the developer sets.
-- Users can send reports and read their own; they can't change or delete them. The developer's account
-- (app_metadata.dev = true, SQL 22) can read every report and set its status and reply.
create table public.user_reports (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,                 -- made on the phone ("rp…")
  word_id text,
  word text,
  kind text not null,               -- audio | sentence | meaning | clip | suggestion | other
  detail text,
  voice_id text,
  created_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'looking', 'fixed', 'wont_fix')),
  reply text check (char_length(reply) <= 500),
  status_at timestamptz,
  primary key (user_id, id)
);
alter table public.user_reports enable row level security;

create function public.is_dev() returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'dev')::boolean, false)
$$;

create policy "Send own reports" on public.user_reports
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and reply is null and status_at is null);
create policy "Read own reports, developer reads all" on public.user_reports
  for select to authenticated using (user_id = auth.uid() or public.is_dev());
create policy "Developer sets status" on public.user_reports
  for update to authenticated using (public.is_dev()) with check (public.is_dev());

-- Status time is set by the server
create function public.user_reports_status_at() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status or new.reply is distinct from old.reply then
    new.status_at := now();
  end if;
  return new;
end $$;
create trigger user_reports_status_at before update on public.user_reports
  for each row execute function public.user_reports_status_at();

grant select, insert, update on public.user_reports to authenticated;


-- ============================================================
-- 24-exam-time.sql
-- ============================================================

-- An exam's optional time of day (bot findings, Batch 1). Minutes after midnight on the exam day,
-- e.g. 7:00 PM = 1140; null = no time. Home asks about missed words from that time (without one,
-- from 4 AM the next day). Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_exams
  add column if not exists exam_time smallint check (exam_time between 0 and 1439);


-- ============================================================
-- 25-away-events.sql
-- ============================================================

-- Away days (bot findings, Batch 2): a course event of kind 'away' ("Sick", "Trip") covers the days
-- from event_date to end_date (local midnights in ms; null = one day). Away days don't break the
-- streak. Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_course_events drop constraint if exists user_course_events_kind_check;
alter table public.user_course_events
  add constraint user_course_events_kind_check check (kind in ('project', 'presentation', 'away'));
alter table public.user_course_events
  add column if not exists end_date bigint;


-- ============================================================
-- 26-exam-score.sql
-- ============================================================

-- Your real exam score (bot findings, Batch 4). Entered after a midterm, final or other exam (optional):
-- score = 0–100, score_expected = the expected score the app showed on exam day (0–1), saved next to it
-- so the forecast can be tuned later with real results; score_at = when it was entered.
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_exams
  add column if not exists score smallint check (score between 0 and 100);
alter table public.user_exams
  add column if not exists score_expected real;
alter table public.user_exams
  add column if not exists score_at timestamptz;

-- ============================================================
-- 27-third-miss.sql
-- ============================================================

-- The third miss (study schedule Batch 7): after a word is missed on 3 different study days the app asks
-- "What's going on with this word?" and plans a short activity for it.
--   misses_since_ask = misses on different study days since the last question
--   reason           = the answer: hear | meaning | mixup | slow | unsure
--   asked_at         = when it was asked
--   activity_day     = the study day its activity is planned for (null = none waiting)
--   confused_with    = the word it gets mixed up with (word id)
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_tricky_words
  add column if not exists misses_since_ask int not null default 0;
alter table public.user_tricky_words
  add column if not exists reason text check (reason in ('hear', 'meaning', 'mixup', 'slow', 'unsure'));
alter table public.user_tricky_words
  add column if not exists asked_at timestamptz;
alter table public.user_tricky_words
  add column if not exists activity_day timestamptz;
alter table public.user_tricky_words
  add column if not exists confused_with text;

-- School breaks (study schedule Batch 8): a course event of kind 'break' covers the days from
-- event_date to end_date (like 'away'). That course gets no new words and no homework.
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_course_events drop constraint if exists user_course_events_kind_check;
alter table public.user_course_events
  add constraint user_course_events_kind_check check (kind in ('project', 'presentation', 'away', 'break'));

-- ============================================================
-- 29-word-links.sql
-- ============================================================

-- One word in two units (docs/plans/word-in-two-units.md, Part 3): each extra place of a word you added.
-- The word's home stays in user_words; a link only adds a place (unit_id null = the course's "No unit").
-- Run once in the dashboard's SQL Editor (the real project and the TEST project); safe to run again.
create table if not exists public.user_word_links (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  word_id text not null,
  group_id text not null,
  unit_id text,
  set_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.user_word_links enable row level security;
drop policy if exists "Own word links" on public.user_word_links;
create policy "Own word links" on public.user_word_links
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop trigger if exists user_word_links_touch on public.user_word_links;
create trigger user_word_links_touch before update on public.user_word_links
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 30-haeyo.sql
-- ============================================================

-- The 해요체 form of verbs and adjectives you added (듣다 → 들어요), shown on the card under the word.
-- null = not checked yet, '' = checked: not a verb or adjective, or the dictionary has no form.
-- Run once in the dashboard's SQL Editor (the real project and the TEST project); safe to run again.
alter table public.user_words
  add column if not exists haeyo text;

-- ============================================================
-- 31-haeyo-audio.sql (without its background job)
-- ============================================================

-- Recordings of the 해요체 form (들어요): make-audio saves 2 of them, <user>/<word>/achernar-haeyo.mp3 and
-- charon-haeyo.mp3, next to the word's 12 voices and dictionary-word.mp3, which it never touches for this.
-- haeyo_audio = the form those 2 recordings say (null = none yet). When you fix a form it no longer matches
-- haeyo, so only those 2 are made again.
-- Run once in the dashboard's SQL Editor, BEFORE deploying make-audio; safe to run again.
alter table public.user_words
  add column if not exists haeyo_audio      text,
  add column if not exists haeyo_audio_at   timestamptz,
  add column if not exists haeyo_tries      int not null default 0,
  add column if not exists haeyo_claimed_at timestamptz;

-- The app never sets these; a new form starts the tries over
create or replace function public.guard_haeyo_audio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.haeyo_audio      := null;
      new.haeyo_audio_at   := null;
      new.haeyo_tries      := 0;
      new.haeyo_claimed_at := null;
    else
      new.haeyo_audio    := old.haeyo_audio;
      new.haeyo_audio_at := old.haeyo_audio_at;
      if new.haeyo is distinct from old.haeyo then
        new.haeyo_tries      := 0;
        new.haeyo_claimed_at := null;
      else
        new.haeyo_tries      := old.haeyo_tries;
        new.haeyo_claimed_at := old.haeyo_claimed_at;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists user_words_haeyo_guard on public.user_words;
create trigger user_words_haeyo_guard before insert or update on public.user_words
  for each row execute function public.guard_haeyo_audio();

-- Finished words whose saved form has no recordings yet, newest words first. Like claim_audio_jobs: two runs
-- never get the same word, a failed one is retried after 10 minutes, at most 3 tries.
create or replace function public.claim_haeyo_jobs(max_words int)
returns table (user_id uuid, id text, haeyo text)
language sql set search_path = '' as $$
  update public.user_words w
  set haeyo_claimed_at = now(), haeyo_tries = w.haeyo_tries + 1
  where (w.user_id, w.id) in (
    select u.user_id, u.id from public.user_words u
    where u.audio_status = 'ready'
      and u.haeyo <> '' and length(u.haeyo) <= 40
      and u.haeyo_audio is distinct from u.haeyo
      and u.haeyo_tries < 3
      and (u.haeyo_claimed_at is null or u.haeyo_claimed_at < now() - interval '10 minutes')
    order by u.created_at desc
    limit max_words
    for update skip locked
  )
  returning w.user_id, w.id, w.haeyo;
$$;
revoke execute on function public.claim_haeyo_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_haeyo_jobs(int) to service_role;

-- ============================================================
-- 32-textbook-plans.sql
-- ============================================================

-- A textbook course's plan (Developer tools → Start Sogang Level 4): one row per course, and one row per class
-- day with that day's words, which wait until their day comes. Only backed up here; the phone uses its own copy.
-- Run once in the dashboard's SQL Editor (the real project and the TEST project); safe to run again.
create table if not exists public.user_textbook_plans (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  group_id text not null,
  plan_id text not null,
  start_date text not null,
  weekdays jsonb not null default '[]',
  days_off jsonb not null default '[]',
  created_at timestamptz not null default now(),
  primary key (user_id, group_id)
);
create table if not exists public.user_textbook_days (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  group_id text not null,
  day int not null,
  kind text not null check (kind in ('homework', 'review', 'midterm', 'final')),
  unit_id text,
  name text not null default '',
  words jsonb not null default '[]',
  set_id text,
  on_date text,
  finished_on text,
  exam_id text,
  planned text,
  moved jsonb,
  primary key (user_id, id)
);

-- Owner-only, like every other table
alter table public.user_textbook_plans enable row level security;
alter table public.user_textbook_days enable row level security;
drop policy if exists "Own textbook plans" on public.user_textbook_plans;
create policy "Own textbook plans" on public.user_textbook_plans
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Own textbook days" on public.user_textbook_days;
create policy "Own textbook days" on public.user_textbook_days
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
