-- The 해요체 form of verbs and adjectives you added (듣다 → 들어요), shown on the card under the word.
-- null = not checked yet, '' = checked: not a verb or adjective, or the dictionary has no form.
-- Run once in the dashboard's SQL Editor (the real project and the TEST project); safe to run again.
alter table public.user_words
  add column if not exists haeyo text;
