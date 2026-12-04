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
