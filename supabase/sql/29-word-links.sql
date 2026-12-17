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
