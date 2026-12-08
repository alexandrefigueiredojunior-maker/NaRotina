-- Persist manual cash entries and support atomic split payments for completed appointments.

create or replace function private.record_appointment_payments_internal(
  p_company_id uuid,
  p_appointment_id uuid,
  p_payments jsonb,
  p_notes text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_net_amount numeric(12,2);
  v_paid numeric(12,2);
  v_total numeric(12,2) := 0;
  v_payment_count integer := 0;
  v_payment jsonb;
  v_amount numeric(12,2);
  v_method text;
  v_payment_id uuid;
begin
  if v_uid is null then raise exception 'Autenticação obrigatória.'; end if;
  if not private.has_company_permission(p_company_id, 'manage_cash') then
    raise exception 'Sem permissão para registrar recebimentos.';
  end if;
  if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Informe ao menos uma forma de pagamento.';
  end if;

  select round((a.total_amount - a.total_discount)::numeric, 2)
    into v_net_amount
  from public.appointments a
  where a.id = p_appointment_id
    and a.company_id = p_company_id
    and a.status = 'completed'
  for update;

  if not found then raise exception 'Atendimento não encontrado ou ainda não concluído.'; end if;

  select coalesce(sum(p.amount), 0)::numeric(12,2)
    into v_paid
  from public.payments p
  where p.appointment_id = p_appointment_id
    and p.company_id = p_company_id
    and p.status = 'paid';

  for v_payment in select value from jsonb_array_elements(p_payments)
  loop
    v_method := v_payment->>'method';
    begin
      v_amount := (v_payment->>'amount')::numeric(12,2);
    exception when others then
      raise exception 'Valor de pagamento inválido.';
    end;
    if v_amount is null or v_amount <= 0 then raise exception 'Todos os valores devem ser maiores que zero.'; end if;
    if v_method is null or v_method not in ('cash','pix','debit_card','credit_card','bank_transfer','other') then raise exception 'Forma de pagamento inválida.'; end if;
    v_total := v_total + v_amount;
  end loop;

  if round(v_paid + v_total, 2) > v_net_amount then
    raise exception 'A soma dos pagamentos ultrapassa o saldo pendente do atendimento.';
  end if;

  for v_payment in select value from jsonb_array_elements(p_payments)
  loop
    v_method := v_payment->>'method';
    v_amount := (v_payment->>'amount')::numeric(12,2);
    insert into public.payments(company_id, appointment_id, amount, method, status, paid_at, recorded_by, notes)
    values (p_company_id, p_appointment_id, v_amount, v_method, 'paid', now(), v_uid,
      coalesce(nullif(btrim(p_notes), ''), nullif(btrim(v_payment->>'notes'), '')))
    returning id into v_payment_id;

    insert into public.cash_entries(company_id, entry_type, category, amount, payment_method, appointment_id, occurred_at, description, source, recorded_by, payment_id)
    values (p_company_id, 'income', 'Atendimento', v_amount, v_method, p_appointment_id, now(),
      'Recebimento de atendimento', 'appointment_payment', v_uid, v_payment_id);
    v_payment_count := v_payment_count + 1;
  end loop;
  return v_payment_count;
end;
$function$;

revoke all on function private.record_appointment_payments_internal(uuid, uuid, jsonb, text) from public, anon;
grant execute on function private.record_appointment_payments_internal(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.record_appointment_payments(
  p_company_id uuid, p_appointment_id uuid, p_payments jsonb, p_notes text default null
)
returns integer
language sql
security invoker
set search_path = ''
as $function$
  select private.record_appointment_payments_internal(p_company_id, p_appointment_id, p_payments, p_notes);
$function$;

revoke all on function public.record_appointment_payments(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.record_appointment_payments(uuid, uuid, jsonb, text) to authenticated;

-- The older single-payment helper remains callable only through its permission-checked public wrapper.
revoke all on function private.record_appointment_payment_internal(uuid, uuid, numeric, text, text) from public, anon;
grant execute on function private.record_appointment_payment_internal(uuid, uuid, numeric, text, text) to authenticated;
