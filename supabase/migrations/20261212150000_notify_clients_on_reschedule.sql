-- Notify the client whenever a scheduled or confirmed appointment changes date/time.
alter table private.whatsapp_message_queue
  drop constraint if exists whatsapp_message_queue_message_type_check;

alter table private.whatsapp_message_queue
  add constraint whatsapp_message_queue_message_type_check
  check (message_type in (
    'booking_confirmation',
    'booking_confirmed',
    'reminder',
    'cancellation',
    'professional_booking_confirmed',
    'professional_cancellation',
    'appointment_rescheduled'
  ));

-- Allow a new reschedule notification after a previous one was already sent.
create or replace function private.enqueue_whatsapp_message(
  p_company_id uuid,
  p_appointment_id uuid,
  p_message_type text,
  p_scheduled_for timestamptz
)
returns void
language sql
security definer
set search_path = ''
as $function$
  insert into private.whatsapp_message_queue (
    company_id, appointment_id, message_type, scheduled_for, next_attempt_at
  )
  values (p_company_id, p_appointment_id, p_message_type, p_scheduled_for, p_scheduled_for)
  on conflict (appointment_id, message_type) do update
  set scheduled_for = excluded.scheduled_for,
      next_attempt_at = excluded.next_attempt_at,
      status = case
        when private.whatsapp_message_queue.status = 'processing' then 'processing'
        when private.whatsapp_message_queue.status = 'sent'
          and p_message_type <> 'appointment_rescheduled' then 'sent'
        else 'pending'
      end,
      attempt_count = case
        when private.whatsapp_message_queue.status = 'sent'
          and p_message_type <> 'appointment_rescheduled'
          then private.whatsapp_message_queue.attempt_count
        else 0
      end,
      last_error = null,
      updated_at = pg_catalog.now();
$function$;

create or replace function private.sync_appointment_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_whatsapp jsonb := '{}'::jsonb;
  v_reminder_minutes integer := 60;
begin
  select coalesce(cs.whatsapp, '{}'::jsonb)
    into v_whatsapp
  from public.company_settings cs
  where cs.company_id = new.company_id;

  if not coalesce((v_whatsapp->>'enabled')::boolean, false) then
    update private.whatsapp_message_queue
      set status = 'cancelled', updated_at = pg_catalog.now()
      where appointment_id = new.id and message_type <> 'cancellation'
        and status in ('pending','processing');
    return new;
  end if;

  v_reminder_minutes := greatest(0, coalesce((v_whatsapp->>'sendReminderBeforeMinutes')::integer, 60));

  if old.status is distinct from new.status then
    if new.status = 'confirmed' and old.status <> 'confirmed' then
      update public.appointments
        set whatsapp_confirmation_status = 'confirmed'
        where id = new.id and whatsapp_confirmation_status <> 'confirmed';

      perform private.enqueue_whatsapp_message(
        new.company_id, new.id, 'booking_confirmed', pg_catalog.now()
      );

      if exists (
        select 1
        from public.professionals p
        where p.id = new.professional_id
          and p.company_id = new.company_id
          and nullif(pg_catalog.btrim(p.phone), '') is not null
      ) then
        perform private.enqueue_whatsapp_message(
          new.company_id, new.id, 'professional_booking_confirmed', pg_catalog.now()
        );
      end if;

      perform private.enqueue_whatsapp_message(
        new.company_id, new.id, 'reminder',
        greatest(pg_catalog.now(), new.starts_at - pg_catalog.make_interval(mins => v_reminder_minutes))
      );

    elsif new.status = 'cancelled' and old.status <> 'cancelled' then
      update private.whatsapp_message_queue
        set status = 'cancelled', updated_at = pg_catalog.now()
        where appointment_id = new.id and message_type = 'reminder'
          and status in ('pending','processing');

      perform private.enqueue_whatsapp_message(
        new.company_id, new.id, 'cancellation', pg_catalog.now()
      );

      if exists (
        select 1
        from public.professionals p
        where p.id = new.professional_id
          and p.company_id = new.company_id
          and nullif(pg_catalog.btrim(p.phone), '') is not null
      ) then
        perform private.enqueue_whatsapp_message(
          new.company_id, new.id, 'professional_cancellation', pg_catalog.now()
        );
      end if;

    elsif new.status not in ('scheduled','confirmed') then
      update private.whatsapp_message_queue
        set status = 'cancelled', updated_at = pg_catalog.now()
        where appointment_id = new.id and message_type = 'reminder'
          and status in ('pending','processing');
    end if;
  elsif old.starts_at is distinct from new.starts_at
    and new.status in ('scheduled','confirmed') then
    perform private.enqueue_whatsapp_message(
      new.company_id, new.id, 'appointment_rescheduled', pg_catalog.now()
    );

    if new.status = 'confirmed' then
      perform private.enqueue_whatsapp_message(
        new.company_id, new.id, 'reminder',
        greatest(pg_catalog.now(), new.starts_at - pg_catalog.make_interval(mins => v_reminder_minutes))
      );
    end if;
  end if;

  return new;
end;
$$;
