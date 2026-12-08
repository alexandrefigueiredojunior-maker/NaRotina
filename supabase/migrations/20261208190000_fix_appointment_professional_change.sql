-- Keep commission snapshots in sync when an appointment changes professional.
-- The update runs inside a narrowly scoped SECURITY DEFINER trigger because
-- appointment_items intentionally has no direct UPDATE policy.

create or replace function private.refresh_appointment_item_commission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.appointment_items ai
  set commission_percent_snapshot = coalesce(
        ps.commission_percent,
        s.commission_percent,
        p.default_commission_percent,
        0
      ),
      commission_amount_snapshot = round(
        greatest(ai.unit_price_snapshot - ai.discount_amount, 0)
        * coalesce(ps.commission_percent, s.commission_percent, p.default_commission_percent, 0) / 100,
        2
      )
  from public.services s
  join public.professionals p
    on p.id = new.professional_id
   and p.company_id = new.company_id
  left join public.professional_services ps
    on ps.company_id = new.company_id
   and ps.professional_id = new.professional_id
   and ps.service_id = s.id
  where ai.appointment_id = new.id
    and ai.company_id = new.company_id
    and s.id = ai.service_id
    and s.company_id = ai.company_id;

  return new;
end;
$function$;

drop trigger if exists appointments_refresh_item_commission on public.appointments;
create trigger appointments_refresh_item_commission
after update of professional_id on public.appointments
for each row
when (old.professional_id is distinct from new.professional_id)
execute function private.refresh_appointment_item_commission();

-- The RPC now relies on the trigger above for commission snapshot updates.
do $block$
declare
  v_definition text;
  v_old text := $old$
  if p_professional_id is distinct from v_appointment.professional_id then
    select ps.commission_percent into v_override_commission
    from public.professional_services ps
    where ps.company_id = p_company_id
      and ps.professional_id = p_professional_id
      and ps.service_id = v_service_id;

    select s.commission_percent into v_service_commission
    from public.services s
    where s.id = v_service_id and s.company_id = p_company_id;

    select p.default_commission_percent into v_default_commission
    from public.professionals p
    where p.id = p_professional_id and p.company_id = p_company_id;

    v_service_commission := coalesce(
      v_override_commission,
      v_service_commission,
      v_default_commission,
      0
    );

    update public.appointment_items
    set commission_percent_snapshot = v_service_commission,
        commission_amount_snapshot = round(
          greatest(v_unit_price - v_discount, 0) * v_service_commission / 100,
          2
        )
    where appointment_id = p_appointment_id
      and company_id = p_company_id
      and service_id = v_service_id;
  end if;
$old$;
begin
  select pg_get_functiondef(
    'public.reschedule_appointment(uuid,uuid,uuid,timestamptz,text)'::regprocedure
  ) into v_definition;

  if position(v_old in v_definition) = 0 then
    raise exception 'Could not locate the previous commission update block.';
  end if;

  v_definition := replace(v_definition, v_old, '');
  execute v_definition;
end;
$block$;

revoke all on function private.refresh_appointment_item_commission() from public, anon, authenticated;
