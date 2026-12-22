begin;
create table public.radio_observations (
  delivery_id text primary key check (delivery_id ~ '^[0-9a-f]{16}$' and delivery_id <> '0000000000000000'),
  device_id text not null references public.devices(id),
  observed_at timestamptz not null,
  observation jsonb not null check (jsonb_typeof(observation)='object' and observation->>'evidenceSource'='ARDUINO_USB' and observation->>'deliveryId'=delivery_id and observation->'networkAck'='true'::jsonb),
  received_at timestamptz not null default now(),
  constraint radio_observation_ids_check check (observation->>'incidentId' ~ '^[0-9a-f]{32}$' and observation->>'payloadHex' ~ '^[0-9a-f]{70}$')
);
alter table public.radio_observations enable row level security;
revoke all on public.radio_observations from anon, authenticated;
grant select on public.radio_observations to authenticated, service_role;
grant insert on public.radio_observations to service_role;
create policy members_radio_observations on public.radio_observations for select to authenticated using (public.is_project_member());
commit;
