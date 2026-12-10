create or replace function private.has_company_permission(p_company_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.company_members cm
    where cm.company_id = p_company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
      and (
        cm.role = 'owner'
        or (
          cm.role = 'manager'
          and p_permission in ('manage_team', 'manage_services')
        )
        or coalesce((cm.permissions ->> p_permission)::boolean, false)
      )
  );
$function$;
