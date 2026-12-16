-- School breaks (study schedule Batch 8): a course event of kind 'break' covers the days from
-- event_date to end_date (like 'away'). That course gets no new words and no homework.
-- Run once in the dashboard's SQL Editor; safe to run again.
alter table public.user_course_events drop constraint if exists user_course_events_kind_check;
alter table public.user_course_events
  add constraint user_course_events_kind_check check (kind in ('project', 'presentation', 'away', 'break'));
