-- Review waves Part 4: words marked as missed on a paper quiz are tricky with source 'quiz'
alter table public.user_tricky_words drop constraint user_tricky_words_source_check;
alter table public.user_tricky_words add constraint user_tricky_words_source_check
  check (source in ('homework', 'review', 'exam', 'prep', 'mastery', 'quiz'));
