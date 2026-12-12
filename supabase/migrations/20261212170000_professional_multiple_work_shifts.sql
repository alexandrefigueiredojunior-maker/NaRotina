-- Store every professional work interval separately while preserving legacy professional_hours.
create table if not exists public.professional_work_shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  professional_id uuid not null,
  weekday integer not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint professional_work_shifts_time_check check (starts_at < ends_at),
  constraint professional_work_shifts_professional_fk
    foreign key (professional_id, company_id)
    references public.professionals(id, company_id) on delete cascade
);

create unique index if not exists professional_work_shifts_unique_interval
  on public.professional_work_shifts (professional_id, weekday, starts_at, ends_at);

create index if not exists professional_work_shifts_company_day_idx
  on public.professional_work_shifts (company_id, professional_id, weekday, starts_at);

alter table public.professional_work_shifts enable row level security;

create policy professional_work_shifts_select_members
  on public.professional_work_shifts for select
  using ((select private.is_company_member(company_id)));

create policy professional_work_shifts_insert_manage
  on public.professional_work_shifts for insert
  with check ((select private.has_company_permission(company_id, 'manage_schedule')));

create policy professional_work_shifts_update_manage
  on public.professional_work_shifts for update
  using ((select private.has_company_permission(company_id, 'manage_schedule')))
  with check ((select private.has_company_permission(company_id, 'manage_schedule')));

create policy professional_work_shifts_delete_manage
  on public.professional_work_shifts for delete
  using ((select private.has_company_permission(company_id, 'manage_schedule')));

grant select, insert, update, delete on public.professional_work_shifts to authenticated;
grant all on public.professional_work_shifts to service_role;

-- Copy the existing single interval for every weekday into the new schedule table.
insert into public.professional_work_shifts (company_id, professional_id, weekday, starts_at, ends_at)
select company_id, professional_id, weekday, starts_at, ends_at
from public.professional_hours
where is_working = true and starts_at is not null and ends_at is not null
on conflict (professional_id, weekday, starts_at, ends_at) do nothing;

-- Professional availability follows the professional's own shifts, not business opening hours.
-- If a professional has not yet been migrated to the new table, the legacy row remains usable.
create or replace function public.get_public_booking_slots(
  p_slug text,
  p_service_id uuid,
  p_professional_id uuid,
  p_date date
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_company public.companies%rowtype;
  v_duration integer;
  v_interval integer;
  v_min_notice integer;
  v_max_days integer;
  v_weekday integer;
  v_prof record;
  v_start timestamp without time zone;
  v_end timestamp without time zone;
  v_now_local timestamp without time zone;
  v_slots jsonb := '[]'::jsonb;
begin
  select * into v_company
  from public.companies
  where slug = pg_catalog.lower(pg_catalog.btrim(p_slug))
  limit 1;

  if not found then return '[]'::jsonb; end if;

  select duration_minutes into v_duration
  from public.services
  where id = p_service_id and company_id = v_company.id and is_active;

  if not found then return '[]'::jsonb; end if;

  if not exists (
    select 1
    from public.professional_services ps
    join public.professionals p
      on p.id = ps.professional_id and p.company_id = ps.company_id and p.is_active
    where ps.company_id = v_company.id
      and ps.professional_id = p_professional_id
      and ps.service_id = p_service_id
  ) then return '[]'::jsonb; end if;

  select
    coalesce(slot_interval_minutes, 15),
    coalesce(min_booking_notice_minutes, 60),
    coalesce(max_booking_days_ahead, 60)
  into v_interval, v_min_notice, v_max_days
  from public.company_settings
  where company_id = v_company.id;

  v_interval := coalesce(v_interval, 15);
  v_min_notice := coalesce(v_min_notice, 60);
  v_max_days := coalesce(v_max_days, 60);
  if v_interval not in (15, 30, 60) then v_interval := 15; end if;

  v_now_local := now() at time zone v_company.timezone;
  if p_date < v_now_local::date or p_date > v_now_local::date + v_max_days then
    return '[]'::jsonb;
  end if;

  v_weekday := extract(dow from p_date)::integer;

  for v_prof in
    select s.starts_at, s.ends_at, null::time as break_starts_at, null::time as break_ends_at
    from public.professional_work_shifts s
    where s.company_id = v_company.id
      and s.professional_id = p_professional_id
      and s.weekday = v_weekday
    union all
    select h.starts_at, h.ends_at, h.break_starts_at, h.break_ends_at
    from public.professional_hours h
    where h.company_id = v_company.id
      and h.professional_id = p_professional_id
      and h.weekday = v_weekday
      and h.is_working = true
      and h.starts_at is not null
      and h.ends_at is not null
      and not exists (
        select 1 from public.professional_work_shifts s
        where s.company_id = h.company_id
          and s.professional_id = h.professional_id
          and s.weekday = h.weekday
      )
    order by starts_at
  loop
    v_start := p_date + v_prof.starts_at;
    v_end := p_date + v_prof.ends_at;

    while v_start + pg_catalog.make_interval(mins => v_duration) <= v_end loop
      if (v_start at time zone v_company.timezone) >= now() + pg_catalog.make_interval(mins => v_min_notice)
        and not (
          v_prof.break_starts_at is not null
          and v_prof.break_ends_at is not null
          and v_start::time < v_prof.break_ends_at
          and (v_start + pg_catalog.make_interval(mins => v_duration))::time > v_prof.break_starts_at
        )
        and not exists (
          select 1 from public.schedule_exceptions e
          where e.company_id = v_company.id
            and (e.professional_id is null or e.professional_id = p_professional_id)
            and e.is_available = false
            and e.starts_at < ((v_start + pg_catalog.make_interval(mins => v_duration)) at time zone v_company.timezone)
            and e.ends_at > (v_start at time zone v_company.timezone)
        )
        and not exists (
          select 1 from public.appointments a
          where a.company_id = v_company.id
            and a.professional_id = p_professional_id
            and a.status not in ('cancelled', 'no_show')
            and a.starts_at < ((v_start + pg_catalog.make_interval(mins => v_duration)) at time zone v_company.timezone)
            and a.ends_at > (v_start at time zone v_company.timezone)
        )
      then
        v_slots := v_slots || pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'starts_at', v_start at time zone v_company.timezone,
            'label', pg_catalog.to_char(v_start, 'HH24:MI')
          )
        );
      end if;
      v_start := v_start + pg_catalog.make_interval(mins => v_interval);
    end loop;
  end loop;

  return v_slots;
end;
$function$;
