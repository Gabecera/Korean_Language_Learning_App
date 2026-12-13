-- Away days (bot findings, Batch 2): a course event of kind 'away' ("Sick", "Trip") covers the days
-- from event_date to end_date (local midnights in ms; null = one day). Away days don't break the
-- streak. Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_course_events drop constraint if exists user_course_events_kind_check;
alter table public.user_course_events
  add constraint user_course_events_kind_check check (kind in ('project', 'presentation', 'away'));
alter table public.user_course_events
  add column if not exists end_date bigint;
