create or replace function public.get_public_booking_page(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare v_company public.companies%rowtype; v_result jsonb;
begin
 if p_slug is null or length(pg_catalog.btrim(p_slug))<2 then return null; end if;
 select c.* into v_company from public.companies c where c.slug=pg_catalog.lower(pg_catalog.btrim(p_slug)) limit 1;
 if not found then return null; end if;
 select pg_catalog.jsonb_build_object(
  'company',pg_catalog.jsonb_build_object('id',v_company.id,'slug',v_company.slug,'name',v_company.name,'phone',coalesce(v_company.phone,''),'address',coalesce(v_company.address,''),'city_state',coalesce(v_company.city_state,''),'timezone',coalesce(v_company.timezone,'America/Sao_Paulo')),
  'services',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',s.id,'name',s.name,'description',coalesce(s.description,''),'price',s.price,'duration_minutes',s.duration_minutes) order by s.display_order,s.name) from public.services s where s.company_id=v_company.id and s.is_active),'[]'::jsonb),
  'professionals',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',p.id,'name',p.display_name,'color',coalesce(p.color,'#18181B')) order by p.display_name) from public.professionals p where p.company_id=v_company.id and p.is_active and exists(select 1 from public.professional_services ps where ps.company_id=v_company.id and ps.professional_id=p.id)),'[]'::jsonb),
  'professional_services',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('professional_id',ps.professional_id,'service_id',ps.service_id)) from public.professional_services ps join public.professionals p on p.id=ps.professional_id and p.company_id=ps.company_id and p.is_active join public.services s on s.id=ps.service_id and s.company_id=ps.company_id and s.is_active where ps.company_id=v_company.id),'[]'::jsonb),
  'business_hours',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('weekday',bh.weekday,'is_open',bh.is_open,'opens_at',bh.opens_at,'closes_at',bh.closes_at,'break_starts_at',bh.break_starts_at,'break_ends_at',bh.break_ends_at) order by bh.weekday) from public.business_hours bh where bh.company_id=v_company.id),'[]'::jsonb),
  'professional_hours',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('professional_id',ph.professional_id,'weekday',ph.weekday,'is_working',ph.is_working,'starts_at',ph.starts_at,'ends_at',ph.ends_at,'break_starts_at',ph.break_starts_at,'break_ends_at',ph.break_ends_at)) from public.professional_hours ph join public.professionals p on p.id=ph.professional_id and p.company_id=ph.company_id and p.is_active where ph.company_id=v_company.id),'[]'::jsonb),
  'settings',(select pg_catalog.jsonb_build_object('slot_interval_minutes',cs.slot_interval_minutes,'min_booking_notice_minutes',cs.min_booking_notice_minutes,'max_booking_days_ahead',cs.max_booking_days_ahead,'require_client_phone_confirmation',cs.require_client_phone_confirmation) from public.company_settings cs where cs.company_id=v_company.id)
 ) into v_result;
 return v_result;
end;$function$;
revoke all on function public.get_public_booking_page(text) from public;
grant execute on function public.get_public_booking_page(text) to anon,authenticated;
