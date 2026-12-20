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
