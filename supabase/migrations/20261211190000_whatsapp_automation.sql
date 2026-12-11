-- WhatsApp appointment notifications: transactional outbox, response state and scheduled worker.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

alter table public.appointments
  add column if not exists whatsapp_confirmation_status text not null default 'not_required',
  add column if not exists whatsapp_confirmation_sent_at timestamptz;

create table if not exists private.whatsapp_message_queue (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  message_type text not null check (message_type in ('booking_confirmation','booking_confirmed','reminder','cancellation')),
  scheduled_for timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (appointment_id, message_type)
);
alter table private.whatsapp_message_queue enable row level security;
revoke all on private.whatsapp_message_queue from public, anon, authenticated;
grant select, insert, update, delete on private.whatsapp_message_queue to service_role;
create index if not exists whatsapp_message_queue_due_idx
  on private.whatsapp_message_queue (next_attempt_at, scheduled_for)
  where status = 'pending';

create or replace function private.enqueue_whatsapp_message(
  p_company_id uuid,
  p_appointment_id uuid,
  p_message_type text,
  p_scheduled_for timestamptz
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.whatsapp_message_queue (
    company_id, appointment_id, message_type, scheduled_for, next_attempt_at
  )
  values (p_company_id, p_appointment_id, p_message_type, p_scheduled_for, p_scheduled_for)
  on conflict (appointment_id, message_type) do update
  set scheduled_for = excluded.scheduled_for,
      next_attempt_at = excluded.next_attempt_at,
      status = case
        when private.whatsapp_message_queue.status in ('sent','processing') then private.whatsapp_message_queue.status
        else 'pending'
      end,
      attempt_count = case
        when private.whatsapp_message_queue.status = 'sent' then private.whatsapp_message_queue.attempt_count
        else 0
      end,
      last_error = null,
      updated_at = pg_catalog.now();
$$;

create or replace function private.prepare_appointment_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_whatsapp jsonb := '{}'::jsonb;
begin
  select coalesce(cs.whatsapp, '{}'::jsonb)
    into v_whatsapp
  from public.company_settings cs
  where cs.company_id = new.company_id;

  if coalesce((v_whatsapp->>'enabled')::boolean, false) then
    if coalesce((v_whatsapp->>'sendConfirmationOnBooking')::boolean, true) then
      new.whatsapp_confirmation_status := 'pending';
    else
      new.whatsapp_confirmation_status := 'not_required';
    end if;
  else
    new.whatsapp_confirmation_status := 'disabled';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_prepare_whatsapp on public.appointments;
create trigger appointments_prepare_whatsapp
before insert on public.appointments
for each row execute function private.prepare_appointment_whatsapp();

create or replace function private.enqueue_appointment_whatsapp()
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
    return new;
  end if;

  v_reminder_minutes := greatest(0, coalesce((v_whatsapp->>'sendReminderBeforeMinutes')::integer, 60));

  if new.whatsapp_confirmation_status = 'pending' then
    perform private.enqueue_whatsapp_message(
      new.company_id, new.id, 'booking_confirmation', pg_catalog.now()
    );
  elsif new.whatsapp_confirmation_status = 'not_required' then
    perform private.enqueue_whatsapp_message(
      new.company_id, new.id, 'reminder',
      greatest(pg_catalog.now(), new.starts_at - pg_catalog.make_interval(mins => v_reminder_minutes))
    );
  end if;

  return new;
end;
$$;

drop trigger if exists appointments_enqueue_whatsapp on public.appointments;
create trigger appointments_enqueue_whatsapp
after insert on public.appointments
for each row execute function private.enqueue_appointment_whatsapp();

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
    elsif new.status not in ('scheduled','confirmed') then
      update private.whatsapp_message_queue
        set status = 'cancelled', updated_at = pg_catalog.now()
        where appointment_id = new.id and message_type = 'reminder'
          and status in ('pending','processing');
    end if;
  elsif old.starts_at is distinct from new.starts_at and new.status = 'confirmed' then
    perform private.enqueue_whatsapp_message(
      new.company_id, new.id, 'reminder',
      greatest(pg_catalog.now(), new.starts_at - pg_catalog.make_interval(mins => v_reminder_minutes))
    );
  end if;

  return new;
end;
$$;

drop trigger if exists appointments_sync_whatsapp on public.appointments;
create trigger appointments_sync_whatsapp
after update of status, starts_at on public.appointments
for each row execute function private.sync_appointment_whatsapp();

create or replace function public.claim_whatsapp_message_jobs(p_limit integer default 10)
returns table (
  id uuid,
  company_id uuid,
  appointment_id uuid,
  message_type text,
  attempt_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select q.id
    from private.whatsapp_message_queue q
    where q.status = 'pending'
      and q.scheduled_for <= pg_catalog.now()
      and q.next_attempt_at <= pg_catalog.now()
      and q.attempt_count < 5
    order by q.scheduled_for, q.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 10), 50))
  )
  update private.whatsapp_message_queue q
    set status = 'processing',
        attempt_count = q.attempt_count + 1,
        updated_at = pg_catalog.now()
  from candidates c
  where q.id = c.id
  returning q.id, q.company_id, q.appointment_id, q.message_type, q.attempt_count;
end;
$$;

create or replace function public.finish_whatsapp_message_job(
  p_job_id uuid,
  p_success boolean,
  p_error text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.whatsapp_message_queue
  set status = case
        when p_success then 'sent'
        when attempt_count >= 5 then 'failed'
        else 'pending'
      end,
      sent_at = case when p_success then pg_catalog.now() else sent_at end,
      next_attempt_at = case
        when p_success then next_attempt_at
        else pg_catalog.now() + pg_catalog.make_interval(mins => least(60, (2 ^ greatest(0, attempt_count - 1))::integer * 2))
      end,
      last_error = case when p_success then null else left(coalesce(p_error, 'Falha no envio'), 1000) end,
      updated_at = pg_catalog.now()
  where id = p_job_id and status = 'processing';
end;
$$;

revoke all on function public.claim_whatsapp_message_jobs(integer) from public, anon, authenticated;
revoke all on function public.finish_whatsapp_message_job(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_message_jobs(integer) to service_role;
grant execute on function public.finish_whatsapp_message_job(uuid, boolean, text) to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'whatsapp_project_url') then
    perform vault.create_secret('https://biecfcnvmyrmmglliwhj.supabase.co', 'whatsapp_project_url');
  end if;
end;
$$;

select cron.unschedule(jobid) from cron.job where jobname = 'whatsapp-message-worker';
select cron.schedule(
  'whatsapp-message-worker',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_project_url')
        || '/functions/v1/whatsapp-automation-worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-worker-token', (select decrypted_secret from vault.decrypted_secrets where name = 'dapi_webhook_token')
      ),
      body := '{}'::jsonb
    );
  $job$
);
