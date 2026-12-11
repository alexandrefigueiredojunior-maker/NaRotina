create or replace function private.validate_public_link_booking_window()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_timezone text;v_interval integer;v_min_notice integer;v_max_days integer;v_local_start timestamp without time zone;
begin
 if new.source<>'public_link' then return new;end if;
 select c.timezone,coalesce(cs.slot_interval_minutes,15),coalesce(cs.min_booking_notice_minutes,60),coalesce(cs.max_booking_days_ahead,60)
 into v_timezone,v_interval,v_min_notice,v_max_days
 from public.companies c left join public.company_settings cs on cs.company_id=c.id where c.id=new.company_id;
 if not found then raise exception 'Empresa não encontrada.';end if;
 v_local_start:=new.starts_at at time zone v_timezone;
 if v_interval not in(15,30,60) then raise exception 'Intervalo de agenda inválido.';end if;
 if mod(extract(hour from v_local_start)::integer*60+extract(minute from v_local_start)::integer,v_interval)<>0 then raise exception 'O horário não corresponde ao intervalo configurado.';end if;
 if new.starts_at<now()+pg_catalog.make_interval(mins=>v_min_notice) then raise exception 'Este horário não respeita a antecedência mínima.';end if;
 if v_local_start::date>(now() at time zone v_timezone)::date+v_max_days then raise exception 'A data ultrapassa o limite máximo de agendamento.';end if;
 return new;
end;$function$;
drop trigger if exists appointments_validate_public_link_window on public.appointments;
create trigger appointments_validate_public_link_window before insert on public.appointments for each row execute function private.validate_public_link_booking_window();
