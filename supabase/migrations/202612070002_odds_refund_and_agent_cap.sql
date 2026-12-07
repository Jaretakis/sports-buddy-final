-- H2: give back a credit when the provider certainly did not charge for the request.
-- Each reservation records the lease it was made under, and refund_odds_request removes both the
-- lease and that reservation while the lease is still held. The Edge Function calls it only when
-- The Odds API answered with an error or the connection failed before any answer; a timeout or an
-- invalid successful answer keeps the credit, because the provider may have counted it.
alter table public.odds_credit_reservations add column lease_id uuid;
create index odds_credit_reservations_lease on public.odds_credit_reservations(lease_id);

create or replace function public.reserve_odds_request(p_user_id uuid,p_cache_key text,p_credit_cost integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day_start timestamptz := date_trunc('day',v_now at time zone 'UTC') at time zone 'UTC';
  v_month_start timestamptz := date_trunc('month',v_now at time zone 'UTC') at time zone 'UTC';
  v_kind text;
  v_lease uuid;
  v_existing public.odds_cache_leases%rowtype;
  v_daily integer;
  v_monthly integer;
  v_expected_cost integer;
  v_user_daily integer;
begin
  if p_user_id is null or p_cache_key is null or char_length(p_cache_key)>160 then
    return jsonb_build_object('status','invalid');
  end if;
  if p_cache_key ~ '^board:(basketball|nfl|nhl|mlb|cfb):(all|h2h|spreads|totals)$' then
    v_kind := 'board'; v_expected_cost := 3;
  elsif p_cache_key ~ '^prop:basketball:[0-9a-f]{32}:(player_points|player_rebounds|player_assists)$' or
    p_cache_key ~ '^prop:nfl:[0-9a-f]{32}:(player_pass_yds|player_rush_yds|player_reception_yds|player_receptions)$' or
    p_cache_key ~ '^prop:nhl:[0-9a-f]{32}:(player_shots_on_goal|player_points|player_total_saves)$' or
    p_cache_key ~ '^prop:mlb:[0-9a-f]{32}:(pitcher_strikeouts|batter_hits|batter_total_bases)$' or
    p_cache_key ~ '^prop:cfb:[0-9a-f]{32}:(player_pass_yds|player_rush_yds|player_reception_yds)$' then
    v_kind := 'prop'; v_expected_cost := 1;
  else
    return jsonb_build_object('status','invalid');
  end if;
  if p_credit_cost <> v_expected_cost then return jsonb_build_object('status','invalid'); end if;

  perform pg_catalog.pg_advisory_xact_lock(803212,pg_catalog.hashtext(p_user_id::text));
  delete from public.odds_requests where user_id=p_user_id and requested_at<v_now-interval '1 minute';
  if (select count(*) from public.odds_requests r where r.user_id=p_user_id and r.requested_at>v_now-interval '1 minute') >= 10 then
    return jsonb_build_object('status','rate_limited');
  end if;
  insert into public.odds_requests(user_id,requested_at) values(p_user_id,v_now);

  perform pg_catalog.pg_advisory_xact_lock(803213,pg_catalog.hashtext(p_cache_key));
  if exists(select 1 from public.odds_cache c where c.cache_key=p_cache_key and c.expires_at>v_now) then
    return (select jsonb_build_object('status','cached','data',c.data,'fetchedAt',c.fetched_at)
      from public.odds_cache c where c.cache_key=p_cache_key and c.expires_at>v_now);
  end if;

  if v_kind='prop' and not exists(
    select 1 from public.odds_cache c, pg_catalog.jsonb_array_elements(c.data) e
    where c.cache_key like 'board:'||pg_catalog.split_part(p_cache_key,':',2)||':%'
      and c.fetched_at>v_now-interval '2 days'
      and pg_catalog.lower(e->>'id')=pg_catalog.split_part(p_cache_key,':',3)) then
    return jsonb_build_object('status','unknown_event');
  end if;

  select * into v_existing from public.odds_cache_leases l where l.cache_key=p_cache_key for update;
  if found and v_existing.lease_until>v_now then return jsonb_build_object('status','pending'); end if;
  if found then delete from public.odds_cache_leases where cache_key=p_cache_key; end if;

  perform pg_catalog.pg_advisory_xact_lock(803214,1);
  delete from public.odds_credit_reservations where reserved_at<v_month_start;
  select coalesce(sum(credits),0)::integer into v_daily
    from public.odds_credit_reservations where reserved_at>=v_day_start;
  select coalesce(sum(credits),0)::integer into v_monthly
    from public.odds_credit_reservations where reserved_at>=v_month_start;
  if v_daily+v_expected_cost>12 or v_monthly+v_expected_cost>450 then
    return jsonb_build_object('status','budget_exceeded');
  end if;
  select coalesce(sum(credits),0)::integer into v_user_daily
    from public.odds_credit_reservations where user_id=p_user_id and reserved_at>=v_day_start;
  if v_user_daily+v_expected_cost>6 then
    return jsonb_build_object('status','user_budget_exceeded');
  end if;
  v_lease := gen_random_uuid();
  insert into public.odds_credit_reservations(cache_key,credits,reserved_at,user_id,lease_id) values(p_cache_key,v_expected_cost,v_now,p_user_id,v_lease);
  insert into public.odds_cache_leases(cache_key,lease_id,lease_until)
    values(p_cache_key,v_lease,v_now+interval '60 seconds');
  return jsonb_build_object('status','leased','leaseId',v_lease);
end $$;

revoke all on function public.reserve_odds_request(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.reserve_odds_request(uuid,text,integer) to service_role;

create function public.refund_odds_request(p_cache_key text,p_lease_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(803214,1);
  delete from public.odds_cache_leases where cache_key=p_cache_key and lease_id=p_lease_id;
  if not found then return false; end if;
  delete from public.odds_credit_reservations where cache_key=p_cache_key and lease_id=p_lease_id;
  return true;
end $$;
revoke all on function public.refund_odds_request(text,uuid) from public,anon,authenticated;
grant execute on function public.refund_odds_request(text,uuid) to service_role;

-- H3: one account may make at most 30 explanation calls per UTC day (about ten analyses), under the
-- existing 10-per-hour account limit and the shared 100-per-day limit.
create or replace function public.reserve_nfl_agent_call(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  at_time timestamptz;
  day_start timestamptz;
begin
  -- One short transaction serializes every limit across workers.
  perform pg_advisory_xact_lock(212, 20261206);
  at_time := clock_timestamp();
  day_start := date_trunc('day', at_time at time zone 'UTC') at time zone 'UTC';
  if p_user_id is null then return false; end if;
  delete from public.nfl_agent_calls where reserved_at < least(day_start, at_time - interval '1 hour');
  if (select count(*) from public.nfl_agent_calls where user_id=p_user_id and reserved_at > at_time - interval '1 hour') >= 10
     or (select count(*) from public.nfl_agent_calls where user_id=p_user_id and reserved_at >= day_start) >= 30
     or (select count(*) from public.nfl_agent_calls where reserved_at >= day_start) >= 100 then
    return false;
  end if;
  insert into public.nfl_agent_calls(user_id,reserved_at) values (p_user_id,at_time);
  return true;
end;
$$;
revoke all on function public.reserve_nfl_agent_call(uuid) from public, anon, authenticated;
grant execute on function public.reserve_nfl_agent_call(uuid) to service_role;
