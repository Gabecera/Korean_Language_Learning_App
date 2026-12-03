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
