-- Add private account storage without changing or claiming the Part A shared rows.
create table public.saved_brackets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  season integer not null check (season = 2026),
  model text not null check (model in ('original','historical_logistic','seed_only')),
  schema_version integer not null check (schema_version = 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index saved_brackets_user_created on public.saved_brackets(user_id,created_at desc);
create table public.app_owners (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.featured_brackets (
  id uuid primary key default gen_random_uuid(),
  published_by uuid not null references auth.users(id),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  season integer not null check (season = 2026),
  model text not null check (model in ('original','historical_logistic','seed_only')),
  schema_version integer not null check (schema_version = 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.saved_brackets enable row level security;
alter table public.featured_brackets enable row level security;
alter table public.app_owners enable row level security;
revoke all on public.saved_brackets,public.featured_brackets,public.app_owners from public,anon,authenticated;
grant select,insert,update,delete on public.saved_brackets,public.featured_brackets to authenticated;

create function public.is_app_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.app_owners where user_id = auth.uid()) $$;
revoke all on function public.is_app_owner() from public,anon;
grant execute on function public.is_app_owner() to authenticated;

create policy saved_select on public.saved_brackets for select to authenticated using (user_id = (select auth.uid()));
create policy saved_insert on public.saved_brackets for insert to authenticated with check (user_id = (select auth.uid()));
create policy saved_update on public.saved_brackets for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy saved_delete on public.saved_brackets for delete to authenticated using (user_id = (select auth.uid()));
create policy featured_select on public.featured_brackets for select to authenticated using (true);
create policy featured_insert on public.featured_brackets for insert to authenticated with check ((select public.is_app_owner()) and published_by = (select auth.uid()));
create policy featured_update on public.featured_brackets for update to authenticated using ((select public.is_app_owner()) and published_by = (select auth.uid())) with check ((select public.is_app_owner()) and published_by = (select auth.uid()));
create policy featured_delete on public.featured_brackets for delete to authenticated using ((select public.is_app_owner()) and published_by = (select auth.uid()));

create function public.keep_bracket_ownership() returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_TABLE_NAME = 'saved_brackets' then
    if new.user_id is distinct from old.user_id then raise exception 'Ownership cannot change'; end if;
  else
    if new.published_by is distinct from old.published_by then raise exception 'Publisher cannot change'; end if;
  end if;
  return new;
end $$;
revoke all on function public.keep_bracket_ownership() from public,anon,authenticated;
create trigger saved_ownership before update on public.saved_brackets for each row execute function public.keep_bracket_ownership();
create trigger featured_ownership before update on public.featured_brackets for each row execute function public.keep_bracket_ownership();
