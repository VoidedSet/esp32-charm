-- Run against a disposable local database as the schema owner after schema.sql.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
insert into public.charm_sightings (charm_id_hex, lat, lon, seen_at)
  values ('be:45:cb:26:05:bf', 1, 2, 'infinity');

set local role anon;
do $$
begin
  assert not has_function_privilege('public.claim_charm(text)', 'execute');
  assert not has_function_privilege(
    'public.report_sighting(text,double precision,double precision,integer,integer)', 'execute');
  assert not has_function_privilege(
    'public.report_sighting(text,double precision,double precision,integer,integer,double precision)', 'execute');
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  assert not has_table_privilege('public.charm_claims', 'insert');
  assert not has_table_privilege('public.charm_claims', 'update');
  assert not has_table_privilege('public.charm_claims', 'delete');
  assert not has_table_privilege('public.charm_report_limits', 'select');
  assert not has_function_privilege('public.prune_charm_data()', 'execute');
  assert not has_column_privilege('public.charm_sightings', 'reporter_id', 'select');
  begin
    perform public.claim_charm('not a secret');
    raise exception 'Accepted invalid claim';
  exception when invalid_parameter_value then null;
  end;
  perform public.report_sighting('be:45:cb:26:05:bf', 1, 2, null, 0);
  assert public.claim_charm('000102030405060708090A0B0C0D0E0F') = 'be:45:cb:26:05:bf';
  assert (select count(id) from public.charm_sightings) = 0;
  insert into public.charms(user_id, device_id) values (auth.uid(), 'be:45:cb:26:05:bf');
  insert into public.charms(user_id, device_id) values (auth.uid(), 'be:45:cb:26:05:bf')
    on conflict (user_id, device_id) do update set name = 'updated';
  perform set_config('test.charm_id', (select id::text from public.charms), true);
  insert into public.charm_events(user_id, charm_id, event_type)
    values (auth.uid(), current_setting('test.charm_id')::uuid, 'pose');
  insert into public.charm_places(user_id, charm_id, lat, lon, visit_count, last_seen_at)
    values (auth.uid(), current_setting('test.charm_id')::uuid, 12, 13, 100, 'infinity');
  update public.charm_places set visit_count = 200, area_name = 'home', last_seen_at = 'infinity';
  assert (select visit_count = 1 and area_name = 'home' and last_seen_at between now() and clock_timestamp()
          from public.charm_places);
  begin
    insert into public.charm_events(user_id, event_type) values (auth.uid(), 'pose');
    raise exception 'Accepted unattached event';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.charm_places(user_id, charm_id, lat, lon)
      values (auth.uid(), current_setting('test.charm_id')::uuid, 91, 0);
    raise exception 'Accepted out-of-range place';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.charms set device_id = 'ff:ff:ff:ff:ff:ff';
    raise exception 'Updated to unclaimed device';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert (select count(*) from public.charm_claims) = 0;
  assert (select count(*) from public.charms) = 0;
  assert (select count(*) from public.charm_events) = 0;
  assert (select count(*) from public.charm_places) = 0;
  begin
    insert into public.charm_events(user_id, charm_id, event_type)
      values (auth.uid(), current_setting('test.charm_id')::uuid, 'poke');
    raise exception 'Attached event to another account';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.charm_places(user_id, charm_id, lat, lon)
      values (auth.uid(), current_setting('test.charm_id')::uuid, 2, 1);
    raise exception 'Attached place to another account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.claim_charm('000102030405060708090a0b0c0d0e0f');
    raise exception 'Stole existing claim';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.charms(user_id, device_id) values (auth.uid(), 'be:45:cb:26:05:bf');
    raise exception 'Forged profile';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.charm_sightings(charm_id_hex, lat, lon) values ('be:45:cb:26:05:bf', 1, 2);
    raise exception 'Bypassed reporting RPC';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.report_sighting('be:45:cb:26:05:bf', 'NaN', 2, -50, 1);
    raise exception 'Accepted invalid coordinates';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.report_sighting('be:45:cb:26:05:bf', 10, 20, -50, 1, 1001);
    raise exception 'Accepted inaccurate fix';
  exception when invalid_parameter_value then null;
  end;
  perform public.report_sighting('be:45:cb:26:05:bf', 10, 20, -50, 1, 13.5);
  perform public.report_sighting('be:45:cb:26:05:bf', 11, 21, -60, 2);
  assert (select count(id) from public.charm_sightings) = 0;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  assert public.claim_charm('000102030405060708090a0b0c0d0e0f') = 'be:45:cb:26:05:bf';
  assert (select count(id) from public.charm_sightings) = 1;
  assert (select lat = 10 and lon = 20 and accuracy_m = 13.5 and seen_at between now() and clock_timestamp()
          from public.charm_sightings);
end;
$$;
reset role;

-- Simulate past observations without waiting for the retention window.
update public.charm_events set created_at = now() - interval '91 days'
  where charm_id = current_setting('test.charm_id')::uuid;
alter table public.charm_places disable trigger stamp_charm_place;
update public.charm_places set last_seen_at = now() - interval '31 days'
  where charm_id = current_setting('test.charm_id')::uuid;
alter table public.charm_places enable trigger stamp_charm_place;
update public.charm_claims set claimed_at = now() - interval '60 days' where device_id = 'be:45:cb:26:05:bf';
update public.charm_sightings set claimed_at = now() - interval '60 days'
  where charm_id_hex = 'be:45:cb:26:05:bf' and claimed_at is not null;
insert into public.charm_sightings(charm_id_hex, lat, lon, claimed_at, seen_at)
  values ('be:45:cb:26:05:bf', 5, 6, now() - interval '60 days', now() - interval '31 days');
set local role authenticated;
do $$
begin
  assert (select count(*) from public.charm_events) = 0;
  assert (select count(*) from public.charm_places) = 0;
  assert (select count(id) from public.charm_sightings) = 1;
end;
$$;
reset role;
select public.prune_charm_data();
do $$
begin
  assert not exists (select 1 from public.charm_events where charm_id = current_setting('test.charm_id')::uuid);
  assert not exists (select 1 from public.charm_places where charm_id = current_setting('test.charm_id')::uuid);
  assert (select count(*) from public.charm_sightings where charm_id_hex = 'be:45:cb:26:05:bf') = 1;
end;
$$;
rollback;
