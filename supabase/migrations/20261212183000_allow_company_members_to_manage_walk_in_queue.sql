drop policy if exists walk_in_queue_insert_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_insert_by_company_member
on public.walk_in_queue for insert to authenticated
with check (
  private.is_company_member(company_id)
  and created_by = (select auth.uid())
);
drop policy if exists walk_in_queue_select_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_select_by_company_member
on public.walk_in_queue for select to authenticated
using (private.is_company_member(company_id));
drop policy if exists walk_in_queue_update_by_schedule_access on public.walk_in_queue;
create policy walk_in_queue_update_by_company_member
on public.walk_in_queue for update to authenticated
using (private.is_company_member(company_id))
with check (private.is_company_member(company_id));
