create table public.part_a_brackets (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  season integer not null check (season = 2026),
  model text not null check (model in ('original','historical_logistic','seed_only')),
  schema_version integer not null check (schema_version = 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.part_a_brackets enable row level security;
revoke all on public.part_a_brackets from public, anon, authenticated;
grant all on public.part_a_brackets to service_role;
