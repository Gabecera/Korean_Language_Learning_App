-- Your real exam score (bot findings, Batch 4). Entered after a midterm, final or other exam (optional):
-- score = 0–100, score_expected = the expected score the app showed on exam day (0–1), saved next to it
-- so the forecast can be tuned later with real results; score_at = when it was entered.
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_exams
  add column if not exists score smallint check (score between 0 and 100);
alter table public.user_exams
  add column if not exists score_expected real;
alter table public.user_exams
  add column if not exists score_at timestamptz;
