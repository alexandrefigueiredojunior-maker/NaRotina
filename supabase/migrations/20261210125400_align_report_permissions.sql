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
          and p_permission in ('manage_team', 'manage_services', 'view_reports', 'view_all_schedules')
        )
        or coalesce((cm.permissions ->> p_permission)::boolean, false)
      )
  );
$function$;

drop policy if exists cash_entries_select_finance on public.cash_entries;
create policy cash_entries_select_finance_or_reports
on public.cash_entries for select to authenticated
using (
  private.has_company_permission(company_id, 'manage_cash')
  or private.has_company_permission(company_id, 'view_reports')
);

drop policy if exists payments_select_finance on public.payments;
create policy payments_select_finance_or_reports
on public.payments for select to authenticated
using (
  private.has_company_permission(company_id, 'manage_cash')
  or private.has_company_permission(company_id, 'view_reports')
);

drop policy if exists commission_entries_select_finance_or_self on public.commission_entries;
create policy commission_entries_select_finance_reports_or_self
on public.commission_entries for select to authenticated
using (
  private.has_company_permission(company_id, 'manage_cash')
  or private.has_company_permission(company_id, 'view_reports')
  or exists (
    select 1
    from public.professionals p
    join public.company_members cm on cm.id = p.member_id
    where p.id = commission_entries.professional_id
      and p.company_id = commission_entries.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
);

drop policy if exists commission_payout_items_select_finance on public.commission_payout_items;
create policy commission_payout_items_select_finance_or_reports
on public.commission_payout_items for select to authenticated
using (
  private.has_company_permission(company_id, 'manage_cash')
  or private.has_company_permission(company_id, 'view_reports')
);

drop policy if exists commission_payouts_select_finance on public.commission_payouts;
create policy commission_payouts_select_finance_or_reports
on public.commission_payouts for select to authenticated
using (
  private.has_company_permission(company_id, 'manage_cash')
  or private.has_company_permission(company_id, 'view_reports')
);
