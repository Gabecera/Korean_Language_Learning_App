-- Step 2, part 2: run make-audio every minute, but only when a word is waiting.
-- Run this AFTER the function is deployed and the Vault secrets project_url and secret_key exist.
-- Needs the pg_cron and pg_net extensions (Database → Extensions).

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
    where audio_status = 'waiting' and audio_attempts < 3
  );
$$);

-- To stop it later:  select cron.unschedule('make-audio');
