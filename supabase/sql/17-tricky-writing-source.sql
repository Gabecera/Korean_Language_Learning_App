-- Writing practice Part 3: words used wrongly in writing are tricky with source 'writing'
alter table public.user_tricky_words drop constraint user_tricky_words_source_check;
alter table public.user_tricky_words add constraint user_tricky_words_source_check
  check (source in ('homework', 'review', 'exam', 'prep', 'mastery', 'quiz', 'writing'));
