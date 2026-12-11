-- Dictionary lookups per user per day (limit in the krdict Edge Function). Counts only, no words.
create table public.user_dict_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default current_date,
  lookups int not null default 0,
  primary key (user_id, day)
);
alter table public.user_dict_usage enable row level security;
create policy "Read own usage" on public.user_dict_usage
  for select to authenticated using (user_id = auth.uid());

-- Adds one lookup; false when the user is over the limit. Only the Edge Function (secret key) can call it.
create function public.count_dict_lookup(p_user uuid, p_max int) returns boolean
language sql security definer set search_path = public as $$
  insert into public.user_dict_usage as u (user_id, day, lookups) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set lookups = u.lookups + 1
  returning lookups <= p_max;
$$;
revoke execute on function public.count_dict_lookup(uuid, int) from public, anon, authenticated;
