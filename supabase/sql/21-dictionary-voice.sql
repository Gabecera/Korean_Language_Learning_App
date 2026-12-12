-- Dictionary voice: a real person saying the word, from 한국어기초사전 (국립국어원, CC BY-SA 2.0 KR).
-- make-audio saves it as <user>/<word>/dictionary-word.mp3 next to the 12 Chirp files.
-- dict_audio: null = not looked up yet, 'yes' = file saved, 'none' = the dictionary has no recording.

alter table public.user_words
  add column dict_audio text check (dict_audio in ('yes', 'none')),
  add column dict_tries int not null default 0;

-- The app never sets these; when it changes the word, the recording is looked up again
create or replace function public.guard_dict_audio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' or new.word is distinct from old.word then
      new.dict_audio := null;
      new.dict_tries := 0;
    else
      new.dict_audio := old.dict_audio;
      new.dict_tries := old.dict_tries;
    end if;
  end if;
  return new;
end $$;

create trigger user_words_dict_guard before insert or update on public.user_words
  for each row execute function public.guard_dict_audio();

-- The make-audio job also runs while finished words still need their dictionary recording looked up
-- (same job name: this replaces the schedule from 03-audio-cron.sql)
select cron.schedule('make-audio', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/make-audio',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  )
  where exists (
    select 1 from public.user_words
    where (audio_status = 'waiting' and audio_attempts < 3)
       or (audio_status = 'ready' and dict_audio is null and dict_tries < 3)
  );
$$);
