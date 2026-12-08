-- Writing practice Part 2: one row per AI check (check-writing Edge Function).
-- The daily limit counts these rows; feedback is kept with them.
create table public.user_writing_checks (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entry_id text not null,
  created_at timestamptz not null default now(),
  input_chars int not null,
  model text not null,
  input_tokens int,
  output_tokens int,
  feedback jsonb
);
create index on public.user_writing_checks (user_id, created_at);
alter table public.user_writing_checks enable row level security;
-- You can read your own checks; only the Edge Function (secret key) can add them
create policy "Read own checks" on public.user_writing_checks
  for select to authenticated using (user_id = auth.uid());
