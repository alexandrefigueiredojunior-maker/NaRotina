create table public.company_whatsapp_integrations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  instance_name text not null unique,
  status text not null default 'not_connected'
    check (status in ('not_connected','connecting','connected','disconnected','logged_out','error')),
  connected_phone text,
  last_connected_at timestamptz,
  last_status_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_whatsapp_integrations_instance_name_check
    check (length(btrim(instance_name)) between 1 and 120)
);

alter table public.company_whatsapp_integrations enable row level security;
revoke all on table public.company_whatsapp_integrations from public, anon, authenticated;
grant all on table public.company_whatsapp_integrations to service_role;

create index company_whatsapp_integrations_status_idx
  on public.company_whatsapp_integrations(status);
