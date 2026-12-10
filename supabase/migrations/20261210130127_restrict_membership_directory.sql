drop policy if exists company_members_select_same_company on public.company_members;
create policy company_members_select_self_or_team_managers
on public.company_members for select to authenticated
using (
  user_id = (select auth.uid())
  or private.has_company_permission(company_id, 'manage_team')
);
