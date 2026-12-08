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
