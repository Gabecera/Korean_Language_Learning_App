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
