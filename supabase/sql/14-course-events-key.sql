-- Fix for 13: the app saves rows by (user_id, id) like every other table, and updated_at
-- should refresh on every change. The table is empty, so this is safe to run.
alter table public.user_course_events drop constraint user_course_events_pkey;
alter table public.user_course_events add primary key (user_id, id);
create trigger user_course_events_touch before update on public.user_course_events
  for each row execute function public.touch_updated_at();
