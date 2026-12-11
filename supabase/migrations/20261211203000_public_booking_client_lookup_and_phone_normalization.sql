create or replace function private.normalize_public_phone(p_phone text)
returns text language sql immutable set search_path = ''
as $function$
  select case when pg_catalog.length(digits) in (12,13) and pg_catalog.left(digits,2)='55'
    then pg_catalog.substr(digits,3) else digits end
  from (select pg_catalog.regexp_replace(coalesce(p_phone,''),'[^0-9]','','g') as digits) normalized;
$function$;

revoke all on function private.normalize_public_phone(text) from public, anon, authenticated;

create or replace function public.get_public_booking_client(p_slug text,p_phone text)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare v_company_id uuid; v_phone text; v_name text;
begin
  v_phone:=private.normalize_public_phone(p_phone);
  if pg_catalog.length(v_phone) not in (10,11) then
    return pg_catalog.jsonb_build_object('found',false);
  end if;
  select id into v_company_id from public.companies
  where slug=pg_catalog.lower(pg_catalog.btrim(p_slug)) limit 1;
  if v_company_id is null then return pg_catalog.jsonb_build_object('found',false); end if;
  select c.full_name into v_name from public.clients c
  where c.company_id=v_company_id
    and private.normalize_public_phone(c.phone)=v_phone
  order by c.created_at limit 1;
  if v_name is null then return pg_catalog.jsonb_build_object('found',false); end if;
  return pg_catalog.jsonb_build_object('found',true,'full_name',v_name);
end;
$function$;

revoke all on function public.get_public_booking_client(text,text) from public;
grant execute on function public.get_public_booking_client(text,text) to anon,authenticated;

create or replace function public.create_public_booking(
  p_slug text,p_service_id uuid,p_professional_id uuid,p_starts_at timestamptz,
  p_client_name text,p_client_phone text,p_notes text default null
)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_company public.companies%rowtype;
  v_service public.services%rowtype;
  v_client_id uuid;
  v_appointment_id uuid;
  v_duration integer;
  v_local_start timestamp without time zone;
  v_local_end timestamp without time zone;
  v_weekday integer;
  v_business record;
  v_prof record;
  v_percent numeric(5,2);
  v_price numeric(12,2);
  v_phone text;
begin
  if p_client_name is null or length(pg_catalog.btrim(p_client_name))<2 then
    raise exception 'Informe seu nome.';
  end if;
  v_phone:=private.normalize_public_phone(p_client_phone);
  if pg_catalog.length(v_phone) not in (10,11) then
    raise exception 'Informe um WhatsApp válido com DDD.';
  end if;

  select * into v_company from public.companies
  where slug=pg_catalog.lower(pg_catalog.btrim(p_slug)) limit 1;
  if not found then raise exception 'Barbearia não encontrada.'; end if;

  select * into v_service from public.services
  where id=p_service_id and company_id=v_company.id and is_active;
  if not found then raise exception 'Serviço indisponível.'; end if;

  if not exists(
    select 1 from public.professional_services ps
    join public.professionals p on p.id=ps.professional_id and p.company_id=ps.company_id and p.is_active
    where ps.company_id=v_company.id and ps.professional_id=p_professional_id and ps.service_id=p_service_id
  ) then raise exception 'Profissional não realiza este serviço.'; end if;

  v_duration:=v_service.duration_minutes;
  v_local_start:=p_starts_at at time zone v_company.timezone;
  v_local_end:=v_local_start+pg_catalog.make_interval(mins=>v_duration);
  v_weekday:=extract(dow from v_local_start)::integer;

  select * into v_business from public.business_hours
  where company_id=v_company.id and weekday=v_weekday and is_open;
  if not found or v_business.opens_at is null or v_business.closes_at is null
    or v_local_start::time<v_business.opens_at or v_local_end::time>v_business.closes_at then
    raise exception 'Horário fora do funcionamento.';
  end if;
  if v_business.break_starts_at is not null and v_business.break_ends_at is not null
    and v_local_start::time<v_business.break_ends_at and v_local_end::time>v_business.break_starts_at then
    raise exception 'Horário durante intervalo da barbearia.';
  end if;

  select * into v_prof from public.professional_hours
  where company_id=v_company.id and professional_id=p_professional_id and weekday=v_weekday and is_working;
  if not found or v_prof.starts_at is null or v_prof.ends_at is null
    or v_local_start::time<v_prof.starts_at or v_local_end::time>v_prof.ends_at then
    raise exception 'Horário fora da jornada do profissional.';
  end if;
  if v_prof.break_starts_at is not null and v_prof.break_ends_at is not null
    and v_local_start::time<v_prof.break_ends_at and v_local_end::time>v_prof.break_starts_at then
    raise exception 'Horário durante intervalo do profissional.';
  end if;

  if exists(
    select 1 from public.schedule_exceptions e
    where e.company_id=v_company.id and(e.professional_id is null or e.professional_id=p_professional_id)
      and e.is_available=false
      and e.starts_at<p_starts_at+pg_catalog.make_interval(mins=>v_duration)
      and e.ends_at>p_starts_at
  ) then raise exception 'Este horário está bloqueado.'; end if;

  select coalesce(ps.commission_percent,v_service.commission_percent,p.default_commission_percent,0)
  into v_percent
  from public.professionals p
  left join public.professional_services ps
    on ps.company_id=p.company_id and ps.professional_id=p.id and ps.service_id=p_service_id
  where p.id=p_professional_id and p.company_id=v_company.id and p.is_active;
  v_price:=v_service.price;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_professional_id::text,0));

  select id into v_client_id from public.clients
  where company_id=v_company.id and private.normalize_public_phone(phone)=v_phone
  order by created_at limit 1;

  if v_client_id is null then
    insert into public.clients(company_id,full_name,phone,created_by)
    values(v_company.id,pg_catalog.btrim(p_client_name),v_phone,null)
    returning id into v_client_id;
  else
    -- Mantém o nome do cadastro existente; apenas padroniza o telefone.
    update public.clients set phone=v_phone,updated_at=now()
    where id=v_client_id and company_id=v_company.id;
  end if;

  insert into public.appointments(
    company_id,client_id,professional_id,starts_at,ends_at,status,source,notes,created_by
  ) values(
    v_company.id,v_client_id,p_professional_id,p_starts_at,
    p_starts_at+pg_catalog.make_interval(mins=>v_duration),
    'scheduled','public_link',nullif(pg_catalog.btrim(p_notes),''),null
  ) returning id into v_appointment_id;

  insert into public.appointment_items(
    company_id,appointment_id,service_id,service_name_snapshot,duration_minutes_snapshot,
    unit_price_snapshot,discount_amount,commission_percent_snapshot,commission_amount_snapshot
  ) values(
    v_company.id,v_appointment_id,p_service_id,v_service.name,v_duration,v_price,0,
    v_percent,round(v_price*v_percent/100,2)
  );

  update public.appointments set notes=notes where id=v_appointment_id;

  return pg_catalog.jsonb_build_object(
    'appointment_id',v_appointment_id,'starts_at',p_starts_at,
    'ends_at',p_starts_at+pg_catalog.make_interval(mins=>v_duration),
    'company_name',v_company.name,'service_name',v_service.name,'professional_id',p_professional_id
  );
end;
$function$;

revoke all on function public.create_public_booking(text,uuid,uuid,timestamptz,text,text,text) from public;
grant execute on function public.create_public_booking(text,uuid,uuid,timestamptz,text,text,text) to anon,authenticated;
