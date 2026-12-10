drop policy if exists appointments_select_team on public.appointments;
create policy appointments_select_by_schedule_access
on public.appointments for select to authenticated
using (
  private.has_company_permission(company_id, 'view_all_schedules')
  or exists (
    select 1
    from public.professionals p
    join public.company_members cm on cm.id = p.member_id
    where p.id = appointments.professional_id
      and p.company_id = appointments.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
);

drop policy if exists appointments_insert_team on public.appointments;
create policy appointments_insert_by_schedule_access
on public.appointments for insert to authenticated
with check (
  private.is_company_member(company_id)
  and created_by = (select auth.uid())
  and (
    private.has_company_permission(company_id, 'manage_schedule')
    or exists (
      select 1
      from public.professionals p
      join public.company_members cm on cm.id = p.member_id
      where p.id = appointments.professional_id
        and p.company_id = appointments.company_id
        and cm.user_id = (select auth.uid())
        and cm.is_active = true
    )
  )
);

drop policy if exists appointments_update_team on public.appointments;
create policy appointments_update_by_schedule_access
on public.appointments for update to authenticated
using (
  private.has_company_permission(company_id, 'manage_schedule')
  or exists (
    select 1
    from public.professionals p
    join public.company_members cm on cm.id = p.member_id
    where p.id = appointments.professional_id
      and p.company_id = appointments.company_id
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
      where p.id = appointments.professional_id
        and p.company_id = appointments.company_id
        and cm.user_id = (select auth.uid())
        and cm.is_active = true
    )
  )
);
