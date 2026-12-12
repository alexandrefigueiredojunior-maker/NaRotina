-- Fila presencial independente dos agendamentos.
create table if not exists public.walk_in_queue (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  client_id uuid,
  service_id uuid not null,
  service_name_snapshot text not null,
  duration_minutes_snapshot integer not null check (duration_minutes_snapshot between 1 and 1440),
  price_snapshot numeric(12,2) not null default 0 check (price_snapshot >= 0),
  commission_percent_snapshot numeric(5,2) not null default 0 check (commission_percent_snapshot between 0 and 100),
  preferred_professional_id uuid,
  assigned_professional_id uuid,
  status text not null default 'waiting'
    check (status in ('waiting','called','in_progress','completed','left','cancelled')),
  checked_in_at timestamptz not null default now(),
  called_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint walk_in_queue_id_company_unique unique (id, company_id),
  constraint walk_in_queue_client_company_fkey
    foreign key (client_id, company_id) references public.clients(id, company_id) on delete restrict,
  constraint walk_in_queue_service_company_fkey
    foreign key (service_id, company_id) references public.services(id, company_id) on delete restrict,
  constraint walk_in_queue_preferred_professional_company_fkey
    foreign key (preferred_professional_id, company_id) references public.professionals(id, company_id) on delete restrict,
  constraint walk_in_queue_assigned_professional_company_fkey
    foreign key (assigned_professional_id, company_id) references public.professionals(id, company_id) on delete restrict
);

create index if not exists walk_in_queue_company_status_time_idx
  on public.walk_in_queue (company_id, status, checked_in_at, id);
create index if not exists walk_in_queue_company_assigned_status_idx
  on public.walk_in_queue (company_id, assigned_professional_id, status);
create index if not exists walk_in_queue_company_client_idx
  on public.walk_in_queue (company_id, client_id) where client_id is not null;

create table if not exists public.walk_in_queue_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  queue_entry_id uuid not null,
  event_type text not null check (event_type in ('created','called','started','completed','left','cancelled','reassigned','updated')),
  from_status text,
  to_status text,
  performed_by uuid references auth.users(id),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint walk_in_queue_events_entry_company_fkey
    foreign key (queue_entry_id, company_id)
    references public.walk_in_queue(id, company_id) on delete cascade
);
create index if not exists walk_in_queue_events_entry_time_idx
  on public.walk_in_queue_events (queue_entry_id, created_at desc);

alter table public.walk_in_queue enable row level security;
alter table public.walk_in_queue_events enable row level security;

drop policy if exists walk_in_queue_select_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_select_by_schedule_access
on public.walk_in_queue for select to authenticated
using (
  private.has_company_permission(company_id, 'view_all_schedules')
  or private.has_company_permission(company_id, 'manage_schedule')
  or exists (
    select 1
    from public.professionals p
    join public.company_members cm on cm.id = p.member_id
    where p.id = walk_in_queue.assigned_professional_id
      and p.company_id = walk_in_queue.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
);

drop policy if exists walk_in_queue_insert_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_insert_by_schedule_access
on public.walk_in_queue for insert to authenticated
with check (
  private.is_company_member(company_id)
  and created_by = (select auth.uid())
  and (
    private.has_company_permission(company_id, 'manage_schedule')
    or exists (
      select 1
      from public.professionals p
      join public.company_members cm on cm.id = p.member_id
      where p.id = walk_in_queue.assigned_professional_id
        and p.company_id = walk_in_queue.company_id
        and cm.user_id = (select auth.uid())
        and cm.is_active = true
    )
  )
);

drop policy if exists walk_in_queue_update_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_update_by_schedule_access
on public.walk_in_queue for update to authenticated
using (
  private.has_company_permission(company_id, 'manage_schedule')
  or exists (
    select 1
    from public.professionals p
    join public.company_members cm on cm.id = p.member_id
    where p.id = walk_in_queue.assigned_professional_id
      and p.company_id = walk_in_queue.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
)
with check (
  private.is_company_member(company_id)
  and (
    private.has_company_permission(company_id, 'manage_schedule')
    or exists (
      select 1
      from public.professionals p
      join public.company_members cm on cm.id = p.member_id
      where p.id = walk_in_queue.assigned_professional_id
        and p.company_id = walk_in_queue.company_id
        and cm.user_id = (select auth.uid())
        and cm.is_active = true
    )
  )
);

drop policy if exists walk_in_queue_events_select_by_schedule_access on public.walk_in_queue_events;
create policy walk_in_queue_events_select_by_schedule_access
on public.walk_in_queue_events for select to authenticated
using (
  private.has_company_permission(company_id, 'view_all_schedules')
  or private.has_company_permission(company_id, 'manage_schedule')
  or exists (
    select 1
    from public.walk_in_queue q
    join public.professionals p on p.id = q.assigned_professional_id and p.company_id = q.company_id
    join public.company_members cm on cm.id = p.member_id
    where q.id = walk_in_queue_events.queue_entry_id
      and q.company_id = walk_in_queue_events.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
);

create or replace function public.log_walk_in_queue_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
begin
  if tg_op = 'INSERT' then
    insert into public.walk_in_queue_events
      (company_id, queue_entry_id, event_type, to_status, performed_by)
    values
      (new.company_id, new.id, 'created', new.status, auth.uid());
    return new;
  end if;

  if new.status is distinct from old.status then
    v_event := case new.status
      when 'called' then 'called'
      when 'in_progress' then 'started'
      when 'completed' then 'completed'
      when 'left' then 'left'
      when 'cancelled' then 'cancelled'
      else 'updated'
    end;
    insert into public.walk_in_queue_events
      (company_id, queue_entry_id, event_type, from_status, to_status, performed_by)
    values
      (new.company_id, new.id, v_event, old.status, new.status, auth.uid());
  elsif new.assigned_professional_id is distinct from old.assigned_professional_id then
    insert into public.walk_in_queue_events
      (company_id, queue_entry_id, event_type, from_status, to_status, performed_by, metadata)
    values
      (new.company_id, new.id, 'reassigned', old.status, new.status, auth.uid(),
       jsonb_build_object('previous_professional_id', old.assigned_professional_id,
                          'new_professional_id', new.assigned_professional_id));
  elsif row(new.client_id, new.service_id, new.notes)
        is distinct from row(old.client_id, old.service_id, old.notes) then
    insert into public.walk_in_queue_events
      (company_id, queue_entry_id, event_type, from_status, to_status, performed_by)
    values
      (new.company_id, new.id, 'updated', old.status, new.status, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_log_walk_in_queue_event on public.walk_in_queue;
create trigger trg_log_walk_in_queue_event
after insert or update on public.walk_in_queue
for each row execute function public.log_walk_in_queue_event();

create or replace function public.get_public_walk_in_queue_summary(p_company_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with target_company as (
    select c.id
    from public.companies c
    where c.slug = p_company_slug
    limit 1
  ),
  waiting as (
    select q.service_name_snapshot, q.duration_minutes_snapshot
    from public.walk_in_queue q
    join target_company c on c.id = q.company_id
    where q.status in ('waiting','called')
  ),
  active_work as (
    select greatest(
      q.duration_minutes_snapshot -
      greatest(0, floor(extract(epoch from (now() - coalesce(q.started_at, q.called_at, q.checked_in_at))) / 60)::integer),
      0
    ) as remaining_minutes
    from public.walk_in_queue q
    join target_company c on c.id = q.company_id
    where q.status = 'in_progress'
  ),
  capacity as (
    select count(*)::integer as active_professionals
    from public.professionals p
    join target_company c on c.id = p.company_id
    where p.is_active = true
  )
  select jsonb_build_object(
    'waiting_count', (select count(*) from waiting),
    'in_service_count', (select count(*) from active_work),
    'active_professionals', (select active_professionals from capacity),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('service', grouped.service_name_snapshot, 'people', grouped.people)
                       order by grouped.service_name_snapshot)
      from (
        select service_name_snapshot, count(*)::integer as people
        from waiting
        group by service_name_snapshot
      ) grouped
    ), '[]'::jsonb),
    'estimated_wait_minutes', case
      when (select count(*) from waiting) = 0 then 0
      when (select active_professionals from capacity) = 0 then null
      else ceil((
        coalesce((select sum(duration_minutes_snapshot) from waiting), 0)
        + coalesce((select sum(remaining_minutes) from active_work), 0)
      )::numeric / greatest((select active_professionals from capacity), 1))::integer
    end
  );
$$;

revoke all on function public.get_public_walk_in_queue_summary(text) from public;
grant execute on function public.get_public_walk_in_queue_summary(text) to anon, authenticated;
revoke all on function public.log_walk_in_queue_event() from public, anon, authenticated;

comment on table public.walk_in_queue is
  'Atendimentos presenciais por ordem de chegada; independente de appointments.';
comment on table public.walk_in_queue_events is
  'Histórico auditável das mudanças de status e atribuição da fila presencial.';
comment on function public.get_public_walk_in_queue_summary(text) is
  'Retorna apenas contagens, serviços agrupados e estimativa de espera; não expõe dados pessoais.';
