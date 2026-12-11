alter table public.appointments alter column created_by drop not null;
alter table public.clients alter column created_by drop not null;

create or replace function private.prevent_appointment_overlap()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.professional_id::text,0));
 if new.status not in ('cancelled','no_show') and exists(
  select 1 from public.appointments a where a.professional_id=new.professional_id
   and a.company_id=new.company_id and a.id is distinct from new.id
   and a.status not in ('cancelled','no_show') and a.starts_at<new.ends_at and a.ends_at>new.starts_at
 ) then raise exception 'Este profissional já possui um agendamento nesse intervalo.' using errcode='23P01'; end if;
 return new;
end;$function$;

create or replace function public.get_public_booking_slots(p_slug text,p_service_id uuid,p_professional_id uuid,p_date date)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare v_company public.companies%rowtype; v_duration integer; v_interval integer; v_min_notice integer; v_max_days integer;
 v_weekday integer; v_business record; v_prof record; v_start timestamp without time zone; v_end timestamp without time zone;
 v_now_local timestamp without time zone; v_slots jsonb:='[]'::jsonb;
begin
 select * into v_company from public.companies where slug=pg_catalog.lower(pg_catalog.btrim(p_slug)) limit 1;
 if not found then return '[]'::jsonb; end if;
 select duration_minutes into v_duration from public.services where id=p_service_id and company_id=v_company.id and is_active;
 if not found then return '[]'::jsonb; end if;
 if not exists(select 1 from public.professional_services ps join public.professionals p on p.id=ps.professional_id and p.company_id=ps.company_id and p.is_active where ps.company_id=v_company.id and ps.professional_id=p_professional_id and ps.service_id=p_service_id) then return '[]'::jsonb; end if;
 select coalesce(slot_interval_minutes,15),coalesce(min_booking_notice_minutes,60),coalesce(max_booking_days_ahead,60) into v_interval,v_min_notice,v_max_days from public.company_settings where company_id=v_company.id;
 v_interval:=coalesce(v_interval,15);v_min_notice:=coalesce(v_min_notice,60);v_max_days:=coalesce(v_max_days,60);
 if v_interval not in(15,30,60) then v_interval:=15; end if;
 v_now_local:=now() at time zone v_company.timezone;
 if p_date<v_now_local::date or p_date>v_now_local::date+v_max_days then return '[]'::jsonb; end if;
 v_weekday:=extract(dow from p_date)::integer;
 select * into v_business from public.business_hours where company_id=v_company.id and weekday=v_weekday and is_open;
 if not found or v_business.opens_at is null or v_business.closes_at is null then return '[]'::jsonb; end if;
 select * into v_prof from public.professional_hours where company_id=v_company.id and professional_id=p_professional_id and weekday=v_weekday and is_working;
 if not found or v_prof.starts_at is null or v_prof.ends_at is null then return '[]'::jsonb; end if;
 v_start:=p_date+greatest(v_business.opens_at,v_prof.starts_at);v_end:=p_date+least(v_business.closes_at,v_prof.ends_at);
 while v_start+pg_catalog.make_interval(mins=>v_duration)<=v_end loop
  if (v_start at time zone v_company.timezone)>=now()+pg_catalog.make_interval(mins=>v_min_notice)
   and not(v_business.break_starts_at is not null and v_business.break_ends_at is not null and v_start::time<v_business.break_ends_at and (v_start+pg_catalog.make_interval(mins=>v_duration))::time>v_business.break_starts_at)
   and not(v_prof.break_starts_at is not null and v_prof.break_ends_at is not null and v_start::time<v_prof.break_ends_at and (v_start+pg_catalog.make_interval(mins=>v_duration))::time>v_prof.break_starts_at)
   and not exists(select 1 from public.schedule_exceptions e where e.company_id=v_company.id and(e.professional_id is null or e.professional_id=p_professional_id) and e.is_available=false and e.starts_at<((v_start+pg_catalog.make_interval(mins=>v_duration)) at time zone v_company.timezone) and e.ends_at>(v_start at time zone v_company.timezone))
   and not exists(select 1 from public.appointments a where a.company_id=v_company.id and a.professional_id=p_professional_id and a.status not in('cancelled','no_show') and a.starts_at<((v_start+pg_catalog.make_interval(mins=>v_duration)) at time zone v_company.timezone) and a.ends_at>(v_start at time zone v_company.timezone))
  then v_slots:=v_slots||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('starts_at',v_start at time zone v_company.timezone,'label',pg_catalog.to_char(v_start,'HH24:MI')));end if;
  v_start:=v_start+pg_catalog.make_interval(mins=>v_interval);
 end loop;
 return v_slots;
end;$function$;

create or replace function public.create_public_booking(p_slug text,p_service_id uuid,p_professional_id uuid,p_starts_at timestamptz,p_client_name text,p_client_phone text,p_notes text default null)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_company public.companies%rowtype;v_service public.services%rowtype;v_client_id uuid;v_appointment_id uuid;
 v_duration integer;v_local_start timestamp without time zone;v_local_end timestamp without time zone;v_weekday integer;
 v_business record;v_prof record;v_percent numeric(5,2);v_price numeric(12,2);v_phone text;
begin
 if p_client_name is null or length(pg_catalog.btrim(p_client_name))<2 then raise exception 'Informe seu nome.';end if;
 v_phone:=pg_catalog.regexp_replace(coalesce(p_client_phone,''),'[^0-9]','','g');
 if length(v_phone)<10 or length(v_phone)>13 then raise exception 'Informe um WhatsApp válido com DDD.';end if;
 select * into v_company from public.companies where slug=pg_catalog.lower(pg_catalog.btrim(p_slug)) limit 1;
 if not found then raise exception 'Barbearia não encontrada.';end if;
 select * into v_service from public.services where id=p_service_id and company_id=v_company.id and is_active;
 if not found then raise exception 'Serviço indisponível.';end if;
 if not exists(select 1 from public.professional_services ps join public.professionals p on p.id=ps.professional_id and p.company_id=ps.company_id and p.is_active where ps.company_id=v_company.id and ps.professional_id=p_professional_id and ps.service_id=p_service_id) then raise exception 'Profissional não realiza este serviço.';end if;
 v_duration:=v_service.duration_minutes;v_local_start:=p_starts_at at time zone v_company.timezone;v_local_end:=v_local_start+pg_catalog.make_interval(mins=>v_duration);v_weekday:=extract(dow from v_local_start)::integer;
 select * into v_business from public.business_hours where company_id=v_company.id and weekday=v_weekday and is_open;
 if not found or v_business.opens_at is null or v_business.closes_at is null or v_local_start::time<v_business.opens_at or v_local_end::time>v_business.closes_at then raise exception 'Horário fora do funcionamento.';end if;
 if v_business.break_starts_at is not null and v_business.break_ends_at is not null and v_local_start::time<v_business.break_ends_at and v_local_end::time>v_business.break_starts_at then raise exception 'Horário durante intervalo da barbearia.';end if;
 select * into v_prof from public.professional_hours where company_id=v_company.id and professional_id=p_professional_id and weekday=v_weekday and is_working;
 if not found or v_prof.starts_at is null or v_prof.ends_at is null or v_local_start::time<v_prof.starts_at or v_local_end::time>v_prof.ends_at then raise exception 'Horário fora da jornada do profissional.';end if;
 if v_prof.break_starts_at is not null and v_prof.break_ends_at is not null and v_local_start::time<v_prof.break_ends_at and v_local_end::time>v_prof.break_starts_at then raise exception 'Horário durante intervalo do profissional.';end if;
 if exists(select 1 from public.schedule_exceptions e where e.company_id=v_company.id and(e.professional_id is null or e.professional_id=p_professional_id) and e.is_available=false and e.starts_at<p_starts_at+pg_catalog.make_interval(mins=>v_duration) and e.ends_at>p_starts_at) then raise exception 'Este horário está bloqueado.';end if;
 select coalesce(ps.commission_percent,v_service.commission_percent,p.default_commission_percent,0) into v_percent from public.professionals p left join public.professional_services ps on ps.company_id=p.company_id and ps.professional_id=p.id and ps.service_id=p_service_id where p.id=p_professional_id and p.company_id=v_company.id and p.is_active;
 v_price:=v_service.price;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_professional_id::text,0));
 select id into v_client_id from public.clients where company_id=v_company.id and pg_catalog.regexp_replace(coalesce(phone,''),'[^0-9]','','g')=v_phone order by created_at limit 1;
 if v_client_id is null then insert into public.clients(company_id,full_name,phone,created_by) values(v_company.id,pg_catalog.btrim(p_client_name),v_phone,null) returning id into v_client_id;
 else update public.clients set full_name=pg_catalog.btrim(p_client_name),phone=v_phone,updated_at=now() where id=v_client_id and company_id=v_company.id;end if;
 insert into public.appointments(company_id,client_id,professional_id,starts_at,ends_at,status,source,notes,created_by)
 values(v_company.id,v_client_id,p_professional_id,p_starts_at,p_starts_at+pg_catalog.make_interval(mins=>v_duration),'scheduled','public_link',nullif(pg_catalog.btrim(p_notes),''),null) returning id into v_appointment_id;
 insert into public.appointment_items(company_id,appointment_id,service_id,service_name_snapshot,duration_minutes_snapshot,unit_price_snapshot,discount_amount,commission_percent_snapshot,commission_amount_snapshot)
 values(v_company.id,v_appointment_id,p_service_id,v_service.name,v_duration,v_price,0,v_percent,round(v_price*v_percent/100,2));
 update public.appointments set notes=notes where id=v_appointment_id;
 return pg_catalog.jsonb_build_object('appointment_id',v_appointment_id,'starts_at',p_starts_at,'ends_at',p_starts_at+pg_catalog.make_interval(mins=>v_duration),'company_name',v_company.name,'service_name',v_service.name,'professional_id',p_professional_id);
end;$function$;

revoke all on function public.get_public_booking_slots(text,uuid,uuid,date) from public;
grant execute on function public.get_public_booking_slots(text,uuid,uuid,date) to anon,authenticated;
revoke all on function public.create_public_booking(text,uuid,uuid,timestamptz,text,text,text) from public;
grant execute on function public.create_public_booking(text,uuid,uuid,timestamptz,text,text,text) to anon,authenticated;
