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
