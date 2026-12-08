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
