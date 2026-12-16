-- The third miss (study schedule Batch 7): after a word is missed on 3 different study days the app asks
-- "What's going on with this word?" and plans a short activity for it.
--   misses_since_ask = misses on different study days since the last question
--   reason           = the answer: hear | meaning | mixup | slow | unsure
--   asked_at         = when it was asked
--   activity_day     = the study day its activity is planned for (null = none waiting)
--   confused_with    = the word it gets mixed up with (word id)
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_tricky_words
  add column if not exists misses_since_ask int not null default 0;
alter table public.user_tricky_words
  add column if not exists reason text check (reason in ('hear', 'meaning', 'mixup', 'slow', 'unsure'));
alter table public.user_tricky_words
  add column if not exists asked_at timestamptz;
alter table public.user_tricky_words
  add column if not exists activity_day timestamptz;
alter table public.user_tricky_words
  add column if not exists confused_with text;
