-- Phase 4: each word's track (Keep / Quiz only / Already know). Run once in the SQL Editor.
alter table public.user_words
  add column track text not null default 'keep'
  check (track in ('keep', 'quiz', 'known'));
