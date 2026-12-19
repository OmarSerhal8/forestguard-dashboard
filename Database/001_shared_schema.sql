-- Apply in a new, team-controlled Supabase project. This migration does not seed secrets.
begin;

create table public.project_members (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null check (role in ('admin', 'member'))
);

create table public.project_settings (
    id boolean primary key default true check (id),
    mode text not null default 'SIMULATION' check (mode in ('SIMULATION','REAL')),
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users(id)
);
insert into public.project_settings(id) values (true);

create table public.devices (
    id text primary key,
    name text not null,
    dev_eui text unique check (dev_eui ~ '^[0-9a-f]{16}$'),
    latitude double precision check (latitude between -90 and 90),
    longitude double precision check (longitude between -180 and 180),
    location_source text not null check (location_source in ('MOCK','MEASURED')),
    is_mock boolean not null default true
);
insert into public.devices(id,name,latitude,longitude,location_source,is_mock) values
 ('FG-01','ForestGuard prototype',33.6890,35.7040,'MOCK',false),
 ('FG-02','Shouf demo 2',33.6980,35.7160,'MOCK',true),
 ('FG-03','Shouf demo 3',33.6810,35.7170,'MOCK',true),
 ('FG-04','Shouf demo 4',33.7010,35.6940,'MOCK',true),
 ('FG-05','Ehden demo 1',34.3090,35.9920,'MOCK',true),
 ('FG-06','Ehden demo 2',34.3180,36.0040,'MOCK',true),
 ('FG-07','Ehden demo 3',34.3010,36.0050,'MOCK',true),
 ('FG-08','Tannourine demo 1',34.2230,35.9130,'MOCK',true),
 ('FG-09','Tannourine demo 2',34.2110,35.9230,'MOCK',true),
 ('FG-10','Tannourine demo 3',34.2200,35.9350,'MOCK',true),
 ('FG-11','Jabal Moussa demo 1',34.0590,35.7960,'MOCK',true),
 ('FG-12','Jabal Moussa demo 2',34.0790,35.7730,'MOCK',true);

create table public.incidents (
    transport text not null check (transport in ('SIMULATION','WEBHOOK_UNVERIFIED','LORAWAN')),
    device_id text not null references public.devices(id),
    incident_id text not null check (incident_id ~ '^[0-9a-f]{32}$'),
    source text not null check (source in ('SIMULATED','WAV replay','Microphone')),
    status text not null check (status in ('STARTED','ONGOING','ENDED','INTERRUPTED')),
    confidence smallint not null check (confidence between 0 and 100),
    started_at timestamptz not null,
    updated_at timestamptz not null check (updated_at >= started_at),
    received_at timestamptz not null default now(),
    primary key (transport, device_id, incident_id)
);

create table public.deliveries (
    transport text not null,
    device_id text not null,
    delivery_id text not null check (delivery_id ~ '^[0-9a-f]{16}$' and delivery_id <> '0000000000000000'),
    incident_id text not null,
    packet_base64 text not null,
    status text not null check (status in ('STARTED','ONGOING','ENDED','INTERRUPTED')),
    confidence smallint not null check (confidence between 0 and 100),
    event_at timestamptz not null,
    received_at timestamptz not null default now(),
    primary key (transport, device_id, delivery_id),
    foreign key (transport,device_id,incident_id) references public.incidents(transport,device_id,incident_id)
);
create index deliveries_incident on public.deliveries(transport, device_id, incident_id, event_at);

-- Membership checks run with the migration owner's rights, avoiding recursive RLS.
create function public.is_project_member() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.project_members where user_id = auth.uid()) $$;
revoke all on function public.is_project_member() from public;
grant execute on function public.is_project_member() to authenticated;

alter table public.project_members enable row level security;
alter table public.project_settings enable row level security;
alter table public.devices enable row level security;
alter table public.incidents enable row level security;
alter table public.deliveries enable row level security;
revoke all on public.project_members, public.project_settings, public.devices, public.incidents, public.deliveries from anon, authenticated;
grant select on public.project_members, public.project_settings, public.devices, public.incidents, public.deliveries to authenticated;
grant select on public.project_members, public.project_settings, public.devices, public.incidents, public.deliveries to service_role;
create policy self_membership on public.project_members for select to authenticated using (user_id = auth.uid());
create policy members_settings on public.project_settings for select to authenticated using (public.is_project_member());
create policy members_devices on public.devices for select to authenticated using (public.is_project_member());
create policy members_incidents on public.incidents for select to authenticated using (public.is_project_member());
create policy members_deliveries on public.deliveries for select to authenticated using (public.is_project_member());

-- Only team administrators can change the shared preferred mode. This is never a radio command.
create function public.set_project_mode(requested_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if requested_mode is null or requested_mode not in ('SIMULATION','REAL') then raise exception 'invalid mode'; end if;
  if not exists(select 1 from public.project_members where user_id=auth.uid() and role='admin') then
    raise exception 'administrator required' using errcode='42501';
  end if;
  update public.project_settings set mode=requested_mode, updated_at=now(), updated_by=auth.uid() where id=true;
end $$;
revoke all on function public.set_project_mode(text) from public;
grant execute on function public.set_project_mode(text) to authenticated;

-- Server-only transaction. Caller must authenticate the producer and decode FG3 before dispatch.
create function public.accept_fg3(p_transport text, p_device text, p_delivery text, p_incident text,
  p_source text, p_status text, p_confidence smallint, p_event_at timestamptz, p_packet text)
returns text language plpgsql security definer set search_path = '' as $$
declare old_packet text; current_mode text;
begin
  select mode into current_mode from public.project_settings where id=true for share;
  if (current_mode='SIMULATION' and p_transport<>'SIMULATION') or
     (current_mode='REAL' and p_transport not in ('WEBHOOK_UNVERIFIED','LORAWAN')) then
    return 'MODE_MISMATCH';
  end if;
  -- Serialize concurrent updates to a single producer; uniqueness is checked before incident mutation.
  perform pg_advisory_xact_lock(hashtextextended(p_transport||':'||p_device,0));
  select packet_base64 into old_packet from public.deliveries
    where transport=p_transport and device_id=p_device and delivery_id=p_delivery;
  if found then
    if old_packet=p_packet then return 'DUPLICATE'; else return 'CONFLICT'; end if;
  end if;
  if exists(select 1 from public.incidents where transport=p_transport and device_id=p_device
      and incident_id=p_incident and source<>p_source) then return 'CONFLICT'; end if;
  insert into public.incidents as i(transport,device_id,incident_id,source,status,confidence,started_at,updated_at)
    values(p_transport,p_device,p_incident,p_source,p_status,p_confidence,p_event_at,p_event_at)
    on conflict(transport,device_id,incident_id) do update set
      started_at=least(i.started_at,excluded.started_at),
      confidence=greatest(i.confidence,excluded.confidence),
      status=case when excluded.updated_at>=i.updated_at then excluded.status else i.status end,
      updated_at=greatest(i.updated_at,excluded.updated_at), received_at=now();
  insert into public.deliveries(transport,device_id,delivery_id,incident_id,packet_base64,status,confidence,event_at)
    values(p_transport,p_device,p_delivery,p_incident,p_packet,p_status,p_confidence,p_event_at);
  return 'STORED';
end $$;
revoke all on function public.accept_fg3(text,text,text,text,text,text,smallint,timestamptz,text) from public;
grant execute on function public.accept_fg3(text,text,text,text,text,text,smallint,timestamptz,text) to service_role;

commit;
