-- Problem reports (Settings → PROBLEM REPORTS) with a status the developer sets.
-- Users can send reports and read their own; they can't change or delete them. The developer's account
-- (app_metadata.dev = true, SQL 22) can read every report and set its status and reply.
create table public.user_reports (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,                 -- made on the phone ("rp…")
  word_id text,
  word text,
  kind text not null,               -- audio | sentence | meaning | clip | suggestion | other
  detail text,
  voice_id text,
  created_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'looking', 'fixed', 'wont_fix')),
  reply text check (char_length(reply) <= 500),
  status_at timestamptz,
  primary key (user_id, id)
);
alter table public.user_reports enable row level security;

create function public.is_dev() returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'dev')::boolean, false)
$$;

create policy "Send own reports" on public.user_reports
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and reply is null and status_at is null);
create policy "Read own reports, developer reads all" on public.user_reports
  for select to authenticated using (user_id = auth.uid() or public.is_dev());
create policy "Developer sets status" on public.user_reports
  for update to authenticated using (public.is_dev()) with check (public.is_dev());

-- Status time is set by the server
create function public.user_reports_status_at() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status or new.reply is distinct from old.reply then
    new.status_at := now();
  end if;
  return new;
end $$;
create trigger user_reports_status_at before update on public.user_reports
  for each row execute function public.user_reports_status_at();

grant select, insert, update on public.user_reports to authenticated;
