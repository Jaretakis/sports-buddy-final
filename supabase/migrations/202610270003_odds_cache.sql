create table public.odds_cache (
  cache_key text primary key check (char_length(cache_key) between 1 and 160),
  data jsonb not null check (
    ((cache_key like 'board:%' and jsonb_typeof(data)='array') or (cache_key like 'prop:%' and jsonb_typeof(data)='object'))
    and octet_length(data::text)<=4194304
  ),
  fetched_at timestamptz not null,
  expires_at timestamptz not null
);

create table public.odds_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now()
);
create index odds_requests_user_time on public.odds_requests(user_id,requested_at desc);

create table public.odds_credit_reservations (
  id bigint generated always as identity primary key,
  cache_key text not null check (char_length(cache_key) between 1 and 160),
  credits integer not null check (credits between 1 and 3),
  reserved_at timestamptz not null default now()
);
create index odds_credit_reservations_time on public.odds_credit_reservations(reserved_at desc);

create table public.odds_cache_leases (
  cache_key text primary key check (char_length(cache_key) between 1 and 160),
  lease_id uuid not null,
  lease_until timestamptz not null
);

alter table public.odds_cache enable row level security;
alter table public.odds_requests enable row level security;
alter table public.odds_credit_reservations enable row level security;
alter table public.odds_cache_leases enable row level security;
revoke all on public.odds_cache,public.odds_requests,public.odds_credit_reservations,public.odds_cache_leases from public,anon,authenticated;
grant select,insert,update,delete on public.odds_cache,public.odds_requests,public.odds_credit_reservations,public.odds_cache_leases to service_role;
revoke all on sequence public.odds_requests_id_seq,public.odds_credit_reservations_id_seq from public,anon,authenticated;
grant usage,select on sequence public.odds_requests_id_seq,public.odds_credit_reservations_id_seq to service_role;

create function public.reserve_odds_request(p_user_id uuid,p_cache_key text,p_credit_cost integer)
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
  insert into public.odds_credit_reservations(cache_key,credits,reserved_at) values(p_cache_key,v_expected_cost,v_now);
  v_lease := gen_random_uuid();
  insert into public.odds_cache_leases(cache_key,lease_id,lease_until)
    values(p_cache_key,v_lease,v_now+interval '60 seconds');
  return jsonb_build_object('status','leased','leaseId',v_lease);
end $$;

create function public.complete_odds_request(p_cache_key text,p_lease_id uuid,p_data jsonb,p_fetched_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_cache_key is null or char_length(p_cache_key)>160 or p_data is null or octet_length(p_data::text)>4194304 or
    (p_cache_key like 'board:%' and jsonb_typeof(p_data)<>'array') or
    (p_cache_key like 'prop:%' and jsonb_typeof(p_data)<>'object') or
    (p_cache_key not like 'board:%' and p_cache_key not like 'prop:%') then
    raise exception 'Invalid odds cache response';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(803213,pg_catalog.hashtext(p_cache_key));
  if not exists(select 1 from public.odds_cache_leases l where l.cache_key=p_cache_key and l.lease_id=p_lease_id and l.lease_until>clock_timestamp()) then
    raise exception 'Odds cache lease is unavailable';
  end if;
  insert into public.odds_cache(cache_key,data,fetched_at,expires_at)
    values(p_cache_key,p_data,p_fetched_at,p_fetched_at+interval '15 minutes')
    on conflict(cache_key) do update set data=excluded.data,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at;
  delete from public.odds_cache_leases where cache_key=p_cache_key and lease_id=p_lease_id;
  return true;
end $$;

create function public.release_odds_lease(p_cache_key text,p_lease_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.odds_cache_leases where cache_key=p_cache_key and lease_id=p_lease_id;
  return found;
end $$;

create function public.read_odds_cache(p_cache_key text)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('data',c.data,'fetchedAt',c.fetched_at)
  from public.odds_cache c where c.cache_key=p_cache_key and c.expires_at>clock_timestamp()
$$;

revoke all on function public.reserve_odds_request(uuid,text,integer) from public,anon,authenticated;
revoke all on function public.complete_odds_request(text,uuid,jsonb,timestamptz) from public,anon,authenticated;
revoke all on function public.release_odds_lease(text,uuid) from public,anon,authenticated;
revoke all on function public.read_odds_cache(text) from public,anon,authenticated;
grant execute on function public.reserve_odds_request(uuid,text,integer) to service_role;
grant execute on function public.complete_odds_request(text,uuid,jsonb,timestamptz) to service_role;
grant execute on function public.release_odds_lease(text,uuid) to service_role;
grant execute on function public.read_odds_cache(text) to service_role;
