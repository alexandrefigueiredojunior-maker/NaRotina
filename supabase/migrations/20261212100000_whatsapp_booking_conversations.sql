create table if not exists public.whatsapp_booking_conversations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  phone_key text not null,
  phone text not null,
  step text not null,
  context jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, phone_key)
);

create index if not exists whatsapp_booking_conversations_expires_at_idx
  on public.whatsapp_booking_conversations (expires_at);

alter table public.whatsapp_booking_conversations enable row level security;
revoke all on table public.whatsapp_booking_conversations from anon, authenticated;
grant all on table public.whatsapp_booking_conversations to service_role;

create or replace function public.create_whatsapp_booking(
  p_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_client_name text,
  p_client_phone text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_company_id uuid;
  v_duration integer;
  v_result jsonb;
  v_appointment_id uuid;
begin
  select c.id into v_company_id
  from public.companies c
  where c.slug = pg_catalog.lower(pg_catalog.btrim(p_slug))
  limit 1;

  if v_company_id is null then
    raise exception 'Barbearia não encontrada.';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id
    and s.company_id = v_company_id
    and s.is_active;

  if v_duration is null then
    raise exception 'Serviço indisponível.';
  end if;

  if p_professional_id is null then
    raise exception 'Selecione um profissional para o horário.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_professional_id::text, 0)
  );

  if exists (
    select 1
    from public.appointments a
    where a.company_id = v_company_id
      and a.professional_id = p_professional_id
      and a.status not in ('cancelled', 'no_show')
      and a.starts_at < p_starts_at + pg_catalog.make_interval(mins => v_duration)
      and a.ends_at > p_starts_at
  ) then
    raise exception 'Este horário acabou de ser reservado. Escolha outro horário.';
  end if;

  v_result := public.create_public_booking(
    p_slug,
    p_service_id,
    p_professional_id,
    p_starts_at,
    p_client_name,
    p_client_phone,
    p_notes
  );

  v_appointment_id := (v_result ->> 'appointment_id')::uuid;

  update public.appointments
  set source = 'whatsapp'
  where id = v_appointment_id
    and company_id = v_company_id;

  return v_result || pg_catalog.jsonb_build_object('source', 'whatsapp');
end;
$function$;

revoke all on function public.create_whatsapp_booking(text, uuid, uuid, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.create_whatsapp_booking(text, uuid, uuid, timestamptz, text, text, text) to service_role;
