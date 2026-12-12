-- Recover professional WhatsApp notifications missed because the phone number
-- was empty when an appointment changed status, and keep future updates covered.

create or replace function private.sync_professional_phone_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_whatsapp jsonb := '{}'::jsonb;
  v_appointment record;
begin
  if tg_op = 'UPDATE'
     and new.phone is not distinct from old.phone then
    return new;
  end if;

  if nullif(pg_catalog.btrim(new.phone), '') is null then
    return new;
  end if;

  select coalesce(cs.whatsapp, '{}'::jsonb)
    into v_whatsapp
  from public.company_settings cs
  where cs.company_id = new.company_id;

  if not coalesce((v_whatsapp->>'enabled')::boolean, false) then
    return new;
  end if;

  -- A professional may receive a late notification when their number is
  -- added after confirmation/cancellation. Only future appointments qualify.
  for v_appointment in
    select a.id, a.company_id, a.status
    from public.appointments a
    where a.professional_id = new.id
      and a.company_id = new.company_id
      and a.status in ('confirmed', 'cancelled')
      and a.starts_at > pg_catalog.now()
      and not exists (
        select 1
        from private.whatsapp_message_queue q
        where q.appointment_id = a.id
          and q.message_type = case
            when a.status = 'confirmed' then 'professional_booking_confirmed'
            else 'professional_cancellation'
          end
      )
    order by a.starts_at
  loop
    if v_appointment.status = 'confirmed' then
      perform private.enqueue_whatsapp_message(
        v_appointment.company_id,
        v_appointment.id,
        'professional_booking_confirmed',
        pg_catalog.now()
      );
    elsif v_appointment.status = 'cancelled' then
      perform private.enqueue_whatsapp_message(
        v_appointment.company_id,
        v_appointment.id,
        'professional_cancellation',
        pg_catalog.now()
      );
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists professionals_sync_whatsapp_on_phone on public.professionals;

create trigger professionals_sync_whatsapp_on_phone
after insert or update of phone on public.professionals
for each row
execute function private.sync_professional_phone_whatsapp();

-- One-time recovery for future appointments whose status changed before this
-- trigger existed or while the professional had no WhatsApp number.
do $$
declare
  v_appointment record;
begin
  for v_appointment in
    select a.id, a.company_id, a.status
    from public.appointments a
    join public.professionals p
      on p.id = a.professional_id
     and p.company_id = a.company_id
    join public.company_settings cs
      on cs.company_id = a.company_id
    where a.status in ('confirmed', 'cancelled')
      and a.starts_at > pg_catalog.now()
      and nullif(pg_catalog.btrim(p.phone), '') is not null
      and coalesce((cs.whatsapp->>'enabled')::boolean, false)
      and not exists (
        select 1
        from private.whatsapp_message_queue q
        where q.appointment_id = a.id
          and q.message_type = case
            when a.status = 'confirmed' then 'professional_booking_confirmed'
            else 'professional_cancellation'
          end
      )
    order by a.starts_at
  loop
    if v_appointment.status = 'confirmed' then
      perform private.enqueue_whatsapp_message(
        v_appointment.company_id,
        v_appointment.id,
        'professional_booking_confirmed',
        pg_catalog.now()
      );
    elsif v_appointment.status = 'cancelled' then
      perform private.enqueue_whatsapp_message(
        v_appointment.company_id,
        v_appointment.id,
        'professional_cancellation',
        pg_catalog.now()
      );
    end if;
  end loop;
end;
$$;
