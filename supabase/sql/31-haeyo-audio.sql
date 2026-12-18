-- Recordings of the 해요체 form (들어요): make-audio saves 2 of them, <user>/<word>/achernar-haeyo.mp3 and
-- charon-haeyo.mp3, next to the word's 12 voices and dictionary-word.mp3, which it never touches for this.
-- haeyo_audio = the form those 2 recordings say (null = none yet). When you fix a form it no longer matches
-- haeyo, so only those 2 are made again.
-- Run once in the dashboard's SQL Editor, BEFORE deploying make-audio; safe to run again.
alter table public.user_words
  add column if not exists haeyo_audio      text,
  add column if not exists haeyo_audio_at   timestamptz,
  add column if not exists haeyo_tries      int not null default 0,
  add column if not exists haeyo_claimed_at timestamptz;

-- The app never sets these; a new form starts the tries over
create or replace function public.guard_haeyo_audio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.haeyo_audio      := null;
      new.haeyo_audio_at   := null;
      new.haeyo_tries      := 0;
      new.haeyo_claimed_at := null;
    else
      new.haeyo_audio    := old.haeyo_audio;
      new.haeyo_audio_at := old.haeyo_audio_at;
      if new.haeyo is distinct from old.haeyo then
        new.haeyo_tries      := 0;
        new.haeyo_claimed_at := null;
      else
        new.haeyo_tries      := old.haeyo_tries;
        new.haeyo_claimed_at := old.haeyo_claimed_at;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists user_words_haeyo_guard on public.user_words;
create trigger user_words_haeyo_guard before insert or update on public.user_words
  for each row execute function public.guard_haeyo_audio();

-- Finished words whose saved form has no recordings yet, newest words first. Like claim_audio_jobs: two runs
-- never get the same word, a failed one is retried after 10 minutes, at most 3 tries.
create or replace function public.claim_haeyo_jobs(max_words int)
returns table (user_id uuid, id text, haeyo text)
language sql set search_path = '' as $$
  update public.user_words w
  set haeyo_claimed_at = now(), haeyo_tries = w.haeyo_tries + 1
  where (w.user_id, w.id) in (
    select u.user_id, u.id from public.user_words u
    where u.audio_status = 'ready'
      and u.haeyo <> '' and length(u.haeyo) <= 40
      and u.haeyo_audio is distinct from u.haeyo
      and u.haeyo_tries < 3
      and (u.haeyo_claimed_at is null or u.haeyo_claimed_at < now() - interval '10 minutes')
    order by u.created_at desc
    limit max_words
    for update skip locked
  )
  returning w.user_id, w.id, w.haeyo;
$$;
revoke execute on function public.claim_haeyo_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_haeyo_jobs(int) to service_role;

-- The make-audio job also runs while forms still need their recordings
-- (same job name: this replaces the schedule from 21-dictionary-voice.sql)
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
       or (audio_status = 'ready' and haeyo <> '' and haeyo_audio is distinct from haeyo and haeyo_tries < 3)
  );
$$);
