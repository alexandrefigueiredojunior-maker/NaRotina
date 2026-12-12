alter table public.commission_entries alter column appointment_id drop not null, alter column appointment_item_id drop not null, add column if not exists walk_in_queue_id uuid references public.walk_in_queue(id) on delete restrict;
create unique index if not exists commission_entries_walk_in_queue_unique on public.commission_entries(walk_in_queue_id) where walk_in_queue_id is not null;
alter table public.cash_entries add column if not exists walk_in_queue_id uuid references public.walk_in_queue(id) on delete restrict;
create table if not exists public.walk_in_payments (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 walk_in_queue_id uuid not null references public.walk_in_queue(id) on delete restrict,
 amount numeric(12,2) not null check(amount>0),
 method text not null check(method in ('cash','pix','debit_card','credit_card','bank_transfer','other')),
 status text not null default 'paid' check(status in ('paid','refunded')),
 paid_at timestamptz not null default now(),
 recorded_by uuid not null default auth.uid(),
 notes text,
 created_at timestamptz not null default now(),
 foreign key(walk_in_queue_id,company_id) references public.walk_in_queue(id,company_id) on delete restrict
);
create index if not exists walk_in_payments_company_queue_idx on public.walk_in_payments(company_id,walk_in_queue_id,paid_at);
alter table public.walk_in_payments enable row level security;
create policy walk_in_payments_financial_read on public.walk_in_payments for select to authenticated using(private.has_company_permission(company_id,'manage_cash'));
create policy walk_in_payments_financial_insert on public.walk_in_payments for insert to authenticated with check(private.has_company_permission(company_id,'manage_cash') and recorded_by=auth.uid());
create or replace function private.create_walk_in_commission_on_completion() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='completed' and old.status is distinct from 'completed' then
  if new.assigned_professional_id is null then raise exception 'Atribua um profissional antes de concluir o atendimento.'; end if;
  insert into public.commission_entries(company_id,walk_in_queue_id,professional_id,base_amount,commission_percent,amount,status)
  values(new.company_id,new.id,new.assigned_professional_id,round(coalesce(new.price_snapshot,0),2),greatest(0,least(100,coalesce(new.commission_percent_snapshot,0))),round(coalesce(new.price_snapshot,0)*greatest(0,least(100,coalesce(new.commission_percent_snapshot,0)))/100,2),'pending')
  on conflict(walk_in_queue_id) where walk_in_queue_id is not null do nothing;
 end if;
 return new;
end; $$;
drop trigger if exists walk_in_queue_create_commission on public.walk_in_queue;
create trigger walk_in_queue_create_commission after update of status on public.walk_in_queue for each row execute function private.create_walk_in_commission_on_completion();
create or replace function public.record_walk_in_payments(p_company_id uuid,p_walk_in_queue_id uuid,p_payments jsonb,p_notes text default null) returns integer language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_total numeric(12,2):=0; v_paid numeric(12,2):=0; v_item jsonb; v_amount numeric(12,2); v_method text; v_count integer:=0; v_payment_id uuid; v_price numeric(12,2);
begin
 if v_uid is null then raise exception 'Autenticação obrigatória.'; end if;
 if not private.has_company_permission(p_company_id,'manage_cash') then raise exception 'Sem permissão para registrar recebimentos.'; end if;
 if jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then raise exception 'Informe ao menos uma forma de pagamento.'; end if;
 select round(price_snapshot::numeric,2) into v_price from public.walk_in_queue where id=p_walk_in_queue_id and company_id=p_company_id and status='completed' for update;
 if not found then raise exception 'Atendimento presencial não encontrado ou ainda não concluído.'; end if;
 select coalesce(sum(amount),0)::numeric(12,2) into v_paid from public.walk_in_payments where walk_in_queue_id=p_walk_in_queue_id and company_id=p_company_id and status='paid';
 for v_item in select value from jsonb_array_elements(p_payments) loop
  v_method:=v_item->>'method'; begin v_amount:=(v_item->>'amount')::numeric(12,2); exception when others then raise exception 'Valor de pagamento inválido.'; end;
  if v_amount is null or v_amount<=0 then raise exception 'Todos os valores devem ser maiores que zero.'; end if;
  if v_method not in ('cash','pix','debit_card','credit_card','bank_transfer','other') then raise exception 'Forma de pagamento inválida.'; end if;
  v_total:=v_total+v_amount;
 end loop;
 if round(v_paid+v_total,2)>v_price then raise exception 'A soma dos pagamentos ultrapassa o saldo pendente.'; end if;
 for v_item in select value from jsonb_array_elements(p_payments) loop
  v_method:=v_item->>'method'; v_amount:=(v_item->>'amount')::numeric(12,2);
  insert into public.walk_in_payments(company_id,walk_in_queue_id,amount,method,recorded_by,notes) values(p_company_id,p_walk_in_queue_id,v_amount,v_method,v_uid,coalesce(nullif(btrim(p_notes),''),nullif(btrim(v_item->>'notes'),''))) returning id into v_payment_id;
  insert into public.cash_entries(company_id,entry_type,category,amount,payment_method,occurred_at,description,source,recorded_by,payment_id,walk_in_queue_id)
  values(p_company_id,'income','Atendimento presencial',v_amount,v_method,now(),'Recebimento - fila presencial','walk_in_payment',v_uid,v_payment_id,p_walk_in_queue_id);
  v_count:=v_count+1;
 end loop; return v_count;
end; $$;
revoke all on function public.record_walk_in_payments(uuid,uuid,jsonb,text) from public;
grant execute on function public.record_walk_in_payments(uuid,uuid,jsonb,text) to authenticated;