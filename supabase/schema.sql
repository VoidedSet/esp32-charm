-- Starboy Wearable Charm — Supabase Schema & Row-Level Security
-- Run once in the Supabase SQL Editor (idempotent).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  charm_name text not null default 'charm',
  updated_at timestamptz not null default now()
);

create table if not exists public.charms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null default 'primary',
  name text not null default 'charm',
  config jsonb not null default '{}'::jsonb,
  traits jsonb not null default '{"playfulness":50,"musicAffinity":50,"explorer":20,"interactionCount":0,"suggestedEnergy":1}'::jsonb,
  last_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create table if not exists public.charm_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  charm_id uuid references public.charms (id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.charm_places (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  charm_id uuid references public.charms (id) on delete cascade,
  lat double precision not null,
  lon double precision not null,
  area_name text not null default 'unknown',
  visit_count integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_charm_events_user_time
  on public.charm_events (user_id, created_at desc);

create index if not exists idx_charm_places_user_time
  on public.charm_places (user_id, last_seen_at desc);

create table if not exists public.charm_sightings (
  id bigint generated always as identity primary key,
  charm_id_hex text not null,
  lat double precision not null,
  lon double precision not null,
  rssi integer,
  flags integer not null default 0,
  reporter_id uuid references auth.users (id) on delete set null,
  seen_at timestamptz not null default now()
);

create index if not exists idx_charm_sightings_id_time
  on public.charm_sightings (charm_id_hex, seen_at desc);

alter table public.profiles enable row level security;
alter table public.charms enable row level security;
alter table public.charm_events enable row level security;
alter table public.charm_places enable row level security;
alter table public.charm_sightings enable row level security;

drop policy if exists "profiles_own" on public.profiles;
create policy "profiles_own" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "charms_own" on public.charms;
create policy "charms_own" on public.charms
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "charm_events_own" on public.charm_events;
create policy "charm_events_own" on public.charm_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "charm_places_own" on public.charm_places;
create policy "charm_places_own" on public.charm_places
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "charm_sightings_read" on public.charm_sightings;
create policy "charm_sightings_read" on public.charm_sightings
  for select using (auth.role() = 'authenticated');

drop policy if exists "charm_sightings_insert" on public.charm_sightings;
create policy "charm_sightings_insert" on public.charm_sightings
  for insert with check (auth.role() = 'authenticated');
