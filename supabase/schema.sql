-- Starboy Wearable Charm — Supabase Schema & Row-Level Security
-- Apply as the database owner in the Supabase SQL Editor. Safe to rerun.
begin;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  charm_name text not null default 'charm',
  updated_at timestamptz not null default now()
);

create table if not exists public.charms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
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

-- Legacy profile rows are preserved but cannot confer ownership. Deleting
-- an account leaves a reserved device ID. There is no client transfer path.
alter table public.charms alter column device_id drop default;
create table if not exists public.charm_claims (
  device_id text primary key check (device_id ~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  owner_id uuid references auth.users (id) on delete set null,
  claimed_at timestamptz not null default clock_timestamp()
);

-- Old clients could choose seen_at, even a future date. Never expose these
-- historical records. Only the reporting function stamps the claim time.
alter table public.charm_sightings add column if not exists claimed_at timestamptz;
alter table public.charm_sightings add column if not exists accuracy_m double precision;
create table if not exists public.charm_report_limits (
  reporter_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null references public.charm_claims (device_id) on delete cascade,
  last_report timestamptz not null,
  primary key (reporter_id, device_id)
);
alter table public.charm_claims enable row level security;
alter table public.charm_report_limits enable row level security;
revoke all on public.charm_claims, public.charm_report_limits, public.charm_sightings
  from public, anon, authenticated;
grant select on public.charm_claims to authenticated;
grant select (id, charm_id_hex, lat, lon, rssi, flags, seen_at, accuracy_m)
  on public.charm_sightings to authenticated;
-- TRUNCATE bypasses row-level security. Remove broad Supabase defaults.
revoke all on public.profiles, public.charms from public, anon, authenticated;
grant select, insert, update, delete on public.profiles, public.charms to authenticated;
drop policy if exists "claims_own" on public.charm_claims;
create policy "claims_own" on public.charm_claims
  for select to authenticated using (owner_id = auth.uid());

alter table public.profiles enable row level security;
alter table public.charms enable row level security;
alter table public.charm_events enable row level security;
alter table public.charm_places enable row level security;
alter table public.charm_sightings enable row level security;

create index if not exists idx_charm_events_charm_time on public.charm_events (charm_id, created_at desc);
create index if not exists idx_charm_places_charm_time on public.charm_places (charm_id, last_seen_at desc);
create index if not exists idx_charm_sightings_expiry on public.charm_sightings (seen_at);

-- Clients can append events and revisit a place. Ownership, coordinates
-- and timestamps cannot be reassigned by PATCH.
revoke all on public.charm_events, public.charm_places from public, anon, authenticated;
grant select, delete on public.charm_events, public.charm_places to authenticated;
grant insert (user_id, charm_id, event_type, payload) on public.charm_events to authenticated;
grant insert (user_id, charm_id, lat, lon, area_name, visit_count, first_seen_at, last_seen_at),
      update (visit_count, area_name, last_seen_at) on public.charm_places to authenticated;

-- Accept legacy client timestamps and counters but use server values.
-- A continuously open map produces observations, not a visit per refresh.
create or replace function public.stamp_charm_place()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.last_seen_at := clock_timestamp();
  if tg_op = 'INSERT' then
    new.first_seen_at := new.last_seen_at;
    new.visit_count := 1;
  else
    new.visit_count := old.visit_count +
      case when new.last_seen_at >= old.last_seen_at + interval '15 minutes' then 1 else 0 end;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_charm_place() from public, anon, authenticated;
drop trigger if exists stamp_charm_place on public.charm_places;
create trigger stamp_charm_place before insert or update on public.charm_places
  for each row execute function public.stamp_charm_place();

drop policy if exists "profiles_own" on public.profiles;
create policy "profiles_own" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "charms_own" on public.charms;
create policy "charms_own" on public.charms
  for all to authenticated using (
    auth.uid() = user_id and exists (
      select 1 from public.charm_claims c
      where c.device_id = charms.device_id and c.owner_id = auth.uid()
    )
  );
-- PostgreSQL applies the same USING predicate as WITH CHECK for writes.

drop policy if exists "charm_events_own" on public.charm_events;
create policy "charm_events_own" on public.charm_events
  for all to authenticated using (
    user_id = auth.uid() and created_at between now() - interval '90 days' and now()
    and event_type ~ '^[a-z][a-z0-9_]{0,63}$'
    and jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 4096
    and exists (select 1 from public.charms c where c.id = charm_events.charm_id and c.user_id = auth.uid())
  );

drop policy if exists "charm_places_own" on public.charm_places;
create policy "charm_places_own" on public.charm_places
  for all to authenticated using (
    user_id = auth.uid() and last_seen_at between now() - interval '30 days' and clock_timestamp()
    and lat between -90 and 90 and lon between -180 and 180
    and char_length(btrim(area_name)) between 1 and 256
    and exists (select 1 from public.charms c where c.id = charm_places.charm_id and c.user_id = auth.uid())
  );

drop policy if exists "charm_sightings_read" on public.charm_sightings;
drop policy if exists "charm_sightings_insert" on public.charm_sightings;
create policy "charm_sightings_read" on public.charm_sightings
  for select to authenticated using (exists (
    select 1 from public.charm_claims c
    where c.owner_id = auth.uid() and c.device_id = charm_sightings.charm_id_hex
      and c.claimed_at = charm_sightings.claimed_at
      and charm_sightings.seen_at >= c.claimed_at
      and charm_sightings.seen_at >= now() - interval '30 days'
  ));

create or replace function public.claim_charm(p_secret text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  derived_id text;
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_secret is null or p_secret !~ '^[0-9a-fA-F]{32}$' then
    raise exception 'Invalid claim secret' using errcode = '22023';
  end if;
  derived_id := rtrim(regexp_replace(
    left(encode(sha256(decode(p_secret, 'hex')), 'hex'), 12), '..', '\&:', 'g'), ':');

  -- The unique index serializes concurrent claims. A retry never changes
  -- ownership or resets the beginning of the visible sightings history.
  insert into public.charm_claims (device_id, owner_id) values (derived_id, caller)
    on conflict (device_id) do nothing;
  if not exists (select 1 from public.charm_claims
                 where device_id = derived_id and owner_id = caller) then
    raise exception 'Charm already claimed' using errcode = '42501';
  end if;
  return derived_id;
end;
$$;

create or replace function public.report_sighting(
  p_device_id text, p_lat double precision, p_lon double precision,
  p_rssi integer, p_flags integer, p_accuracy_m double precision
) returns void language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  claim_time timestamptz;
  observed timestamptz := clock_timestamp();
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_device_id is null or p_device_id !~ '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'
     or p_lat is null or p_lat not between -90 and 90
     or p_lon is null or p_lon not between -180 and 180
     or p_rssi not between -127 and 20
     or p_accuracy_m not between 0 and 1000
     or p_flags is null or p_flags not between 0 and 7 then
    raise exception 'Invalid sighting' using errcode = '22023';
  end if;
  select claimed_at into claim_time from public.charm_claims
    where device_id = p_device_id and owner_id is not null and claimed_at <= observed;
  if not found then return; end if;

  -- Rate-limit concurrent submissions atomically. Keep the caller's identity
  -- out of the sighting and return no information about the device or owner.
  insert into public.charm_report_limits as lim (reporter_id, device_id, last_report)
    values (caller, p_device_id, observed)
    on conflict (reporter_id, device_id) do update set last_report = excluded.last_report
    where lim.last_report <= excluded.last_report - interval '30 seconds';
  if not found then return; end if;
  insert into public.charm_sightings (charm_id_hex, lat, lon, rssi, flags, seen_at, claimed_at, accuracy_m)
    values (p_device_id, p_lat, p_lon, p_rssi, p_flags, observed, claim_time, p_accuracy_m);
end;
$$;

-- Keep the original RPC for clients without accuracy. Both use the same
-- limits and validation. NULL means unknown, never an exact fix.
create or replace function public.report_sighting(
  p_device_id text, p_lat double precision, p_lon double precision,
  p_rssi integer, p_flags integer
) returns void language sql security invoker set search_path = '' as $$
  select public.report_sighting(p_device_id, p_lat, p_lon, p_rssi, p_flags, null);
$$;

revoke all on function public.claim_charm(text),
  public.report_sighting(text, double precision, double precision, integer, integer, double precision),
  public.report_sighting(text, double precision, double precision, integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_charm(text),
  public.report_sighting(text, double precision, double precision, integer, integer, double precision),
  public.report_sighting(text, double precision, double precision, integer, integer)
  to authenticated;

-- RLS hides expired records even without a scheduler. For physical removal,
-- schedule this as the database owner daily. Example with Supabase Cron:
-- select cron.schedule('prune-charm-data', '15 3 * * *', 'select public.prune_charm_data()');
create or replace function public.prune_charm_data()
returns void language sql security invoker set search_path = '' as $$
  delete from public.charm_report_limits where last_report < now() - interval '1 day';
  delete from public.charm_sightings where seen_at < now() - interval '30 days'
    or claimed_at is null;
  delete from public.charm_places where last_seen_at < now() - interval '30 days'
    or last_seen_at > clock_timestamp();
  delete from public.charm_events where created_at < now() - interval '90 days'
    or created_at > clock_timestamp();
$$;
revoke all on function public.prune_charm_data() from public, anon, authenticated;
commit;
