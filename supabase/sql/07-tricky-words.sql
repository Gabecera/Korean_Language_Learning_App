-- Phase 3 (part 2): tricky word history (never deleted, only updated).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

create table public.user_tricky_words (
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word_id         text not null,                 -- built-in (w…) or app-added (u…) word
  status          text not null default 'tricky'
                  check (status in ('tricky', 'improving', 'solid')),
  source          text not null                  -- where the last miss happened
                  check (source in ('homework', 'review', 'exam', 'prep')),
  miss_count      int  not null default 1,
  first_marked_at timestamptz not null,
  last_missed_at  timestamptz not null,
  correct_days    int  not null default 0,        -- right on this many days in a row since the last miss
  last_correct_at timestamptz,
  last_seen_at    timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (user_id, word_id)
);

alter table public.user_tricky_words enable row level security;
create policy "Own tricky words" on public.user_tricky_words for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Keeps updated_at fresh (function from step 1)
create trigger user_tricky_words_touch before update on public.user_tricky_words
  for each row execute function public.touch_updated_at();
