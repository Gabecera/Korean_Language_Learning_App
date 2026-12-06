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
