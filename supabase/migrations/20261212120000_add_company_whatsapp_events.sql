create table if not exists public.company_whatsapp_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  session_id text not null,
  provider_event_key text not null unique,
  provider_message_id text,
  event_type text not null,
  from_phone text,
  message_type text,
  message_text text,
  from_me boolean not null default false,
  is_group boolean not null default false,
  trace_id text,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists company_whatsapp_events_company_received_idx
  on public.company_whatsapp_events(company_id, received_at desc);

create index if not exists company_whatsapp_events_session_idx
  on public.company_whatsapp_events(session_id, received_at desc);

alter table public.company_whatsapp_events enable row level security;
revoke all on public.company_whatsapp_events from anon, authenticated, public;
grant all on public.company_whatsapp_events to service_role;
