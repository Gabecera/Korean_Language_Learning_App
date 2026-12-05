-- Mastery test, Part 1: audio-only clips and the checks you've done.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.
-- Then deploy make-clip and run 11-clip-cron.sql.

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
