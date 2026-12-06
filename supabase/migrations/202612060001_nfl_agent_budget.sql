-- Each outbound Responses API call needs its own committed reservation.
create table public.nfl_agent_calls (
  user_id uuid references auth.users(id) on delete set null,
  reserved_at timestamptz not null default clock_timestamp()
);
create index nfl_agent_calls_time on public.nfl_agent_calls(reserved_at);
create index nfl_agent_calls_user_time on public.nfl_agent_calls(user_id,reserved_at);
alter table public.nfl_agent_calls enable row level security;
revoke all on public.nfl_agent_calls from public, anon, authenticated, service_role;

create function public.reserve_nfl_agent_call(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  at_time timestamptz;
  day_start timestamptz;
begin
  -- One short transaction serializes both limits across workers.
  perform pg_advisory_xact_lock(212, 20261206);
  at_time := clock_timestamp();
  day_start := date_trunc('day', at_time at time zone 'UTC') at time zone 'UTC';
  if p_user_id is null then return false; end if;
  delete from public.nfl_agent_calls where reserved_at < least(day_start, at_time - interval '1 hour');
  if (select count(*) from public.nfl_agent_calls where user_id=p_user_id and reserved_at > at_time - interval '1 hour') >= 10
     or (select count(*) from public.nfl_agent_calls where reserved_at >= day_start) >= 100 then
    return false;
  end if;
  insert into public.nfl_agent_calls(user_id,reserved_at) values (p_user_id,at_time);
  return true;
end;
$$;
revoke all on function public.reserve_nfl_agent_call(uuid) from public, anon, authenticated;
grant execute on function public.reserve_nfl_agent_call(uuid) to service_role;
