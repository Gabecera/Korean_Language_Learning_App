-- Step 2, part 1: what the make-audio Edge Function needs.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run once.

-- 1. New columns on user_words (only the server fills these in)
alter table public.user_words
  add column sentence_en_auto text,                      -- machine translation (the app prefers sentence_en if you typed one)
  add column audio_attempts   int not null default 0,    -- how many times the server has tried
  add column audio_claimed_at timestamptz,               -- when a run picked this word up
  add column audio_ready_at   timestamptz,               -- when the 12 recordings were finished
  add column audio_error      text;                      -- last error, if any

-- 2. The app can't change the server's columns. Changing the word or the Korean
--    sentence starts over: back to 'waiting', and a new translation if the sentence changed.
create or replace function public.guard_user_word()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.audio_status     := 'waiting';
      new.sentence_en_auto := null;
      new.audio_attempts   := 0;
      new.audio_claimed_at := null;
      new.audio_ready_at   := null;
      new.audio_error      := null;
    elsif new.word is distinct from old.word or new.sentence_ko is distinct from old.sentence_ko then
      new.audio_status     := 'waiting';
      new.sentence_en_auto := case when new.sentence_ko is distinct from old.sentence_ko
                                   then null else old.sentence_en_auto end;
      new.audio_attempts   := 0;
      new.audio_claimed_at := null;
      new.audio_ready_at   := null;
      new.audio_error      := null;
    else
      new.audio_status     := old.audio_status;
      new.sentence_en_auto := old.sentence_en_auto;
      new.audio_attempts   := old.audio_attempts;
      new.audio_claimed_at := old.audio_claimed_at;
      new.audio_ready_at   := old.audio_ready_at;
      new.audio_error      := old.audio_error;
    end if;
  end if;
  return new;
end $$;

drop trigger user_words_guard on public.user_words;
create trigger user_words_guard before insert or update on public.user_words
  for each row execute function public.guard_user_word();

-- 3. Hands the function the next words to make (oldest first). Two runs at the same time
--    never get the same word. A word is retried after 10 minutes, at most 3 tries in total.
create or replace function public.claim_audio_jobs(max_words int)
returns setof public.user_words
language sql set search_path = '' as $$
  update public.user_words w
  set audio_claimed_at = now(), audio_attempts = w.audio_attempts + 1
  where (w.user_id, w.id) in (
    select user_id, id from public.user_words
    where audio_status = 'waiting'
      and audio_attempts < 3
      and (audio_claimed_at is null or audio_claimed_at < now() - interval '10 minutes')
    order by updated_at
    limit max_words
    for update skip locked
  )
  returning w.*;
$$;

-- Only the server (secret key) may call it, not the app
revoke execute on function public.claim_audio_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_audio_jobs(int) to service_role;

-- 4. Private bucket for the recordings: <user id>/<word id>/<voice>-word.mp3 and -sentence.mp3
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('word-audio', 'word-audio', false, 1048576, array['audio/mpeg'])
on conflict (id) do nothing;

-- Each person can only download files in their own folder. Only the server can upload.
create policy "Read own word audio" on storage.objects for select to authenticated
  using (bucket_id = 'word-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
