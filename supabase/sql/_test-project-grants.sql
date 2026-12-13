-- TEST project only: run after _test-project-all.sql.
-- The real project gives new tables API access automatically, so the numbered scripts never grant it.
-- The test project was made without that, so signed-in users get "permission denied for table …".
-- This grants the tables to signed-in users (anonymous sign-ins too) and the server. RLS still decides
-- which rows each user sees, exactly as in the real project. Nothing is granted to anon (logged out).
-- Functions are left alone on purpose: claim_audio_jobs, claim_clip_jobs and count_dict_lookup stay server-only.

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Tables made later in this project get the same
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
