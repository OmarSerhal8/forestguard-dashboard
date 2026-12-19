begin;
alter table public.devices drop constraint devices_location_source_check;
alter table public.devices add constraint devices_location_source_check check (location_source in ('MOCK','MEASURED','IP_APPROXIMATE'));
update public.devices set name='Mansourieh',latitude=33.861,longitude=35.557,location_source='MOCK' where id='FG-01';
create function public.set_prototype_location(p_name text,p_lat double precision,p_lon double precision,p_source text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_name is null or length(p_name) not between 1 and 100 or p_lat is null or p_lon is null or p_lat not between 33.4 and 34.6 or p_lon not between 35.0 and 36.7 or p_source is null or p_source not in ('MOCK','IP_APPROXIMATE') then raise exception 'invalid location'; end if;
  update public.devices set name=p_name,latitude=p_lat,longitude=p_lon,location_source=p_source where id='FG-01';
end $$;
revoke all on function public.set_prototype_location(text,double precision,double precision,text) from public,anon,authenticated;
grant execute on function public.set_prototype_location(text,double precision,double precision,text) to service_role;
commit;
