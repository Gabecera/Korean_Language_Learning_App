-- Developer tools in the app (Settings → Developer tools) only for the developer's account.
-- app_metadata can only be changed here (server side), never by the app, so other users can't turn it on.
-- Run in the dashboard's SQL Editor. Replace the email with the account's email (the one shown in
-- Settings → "Backed up to …"). The app picks it up at its next launch.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"dev": true}'::jsonb
where email = 'YOUR-EMAIL-HERE';

-- Check: should list one row with dev = true
select email, raw_app_meta_data->'dev' as dev from auth.users where raw_app_meta_data ? 'dev';

-- To take it away again:
-- update auth.users set raw_app_meta_data = raw_app_meta_data - 'dev' where email = 'YOUR-EMAIL-HERE';
