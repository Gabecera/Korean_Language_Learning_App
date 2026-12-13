-- An exam's optional time of day (bot findings, Batch 1). Minutes after midnight on the exam day,
-- e.g. 7:00 PM = 1140; null = no time. Home asks about missed words from that time (without one,
-- from 4 AM the next day). Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_exams
  add column if not exists exam_time smallint check (exam_time between 0 and 1439);
