-- Mastery test, Part 1: run make-clip every minute, but only when a clip is waiting.
-- Run this AFTER make-clip is deployed (uses the same Vault secrets as 03-audio-cron.sql).

select cron.schedule('make-clip', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/make-clip',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  )
  where exists (
    select 1 from public.user_mastery_clips
    where status = 'waiting' and attempts < 3
  );
$$);

-- To stop it later:  select cron.unschedule('make-clip');
