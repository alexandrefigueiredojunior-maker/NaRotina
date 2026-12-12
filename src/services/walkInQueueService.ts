import { supabase } from './supabaseClient';
export type WalkStatus = 'waiting'|'called'|'in_progress'|'completed'|'left'|'cancelled';
export interface WalkItem { id:string; company_id:string; client_id:string|null; customer_name_snapshot:string; service_id:string; service_name_snapshot:string; duration_minutes_snapshot:number; price_snapshot:number; preferred_professional_id:string|null; assigned_professional_id:string|null; status:WalkStatus; checked_in_at:string; }
const db=()=>{if(!supabase)throw new Error('Supabase não configurado.');return supabase;};
export const walkInQueueService={
 async list(companyId:string):Promise<WalkItem[]>{const {data,error}=await db().from('walk_in_queue').select('*').eq('company_id',companyId).in('status',['waiting','called','in_progress']).order('checked_in_at');if(error)throw error;return (data??[]) as WalkItem[];},
 async add(input:{companyId:string;userId:string;name:string;clientId:string|null;serviceId:string;preferredId:string|null}){const c=db();const {data:s,error:se}=await c.from('services').select('id,name,duration_minutes,price,commission_percent,is_active').eq('id',input.serviceId).eq('company_id',input.companyId).single();if(se)throw se;if(!s.is_active)throw new Error('Serviço inativo.');const {error}=await c.from('walk_in_queue').insert({company_id:input.companyId,created_by:input.userId,customer_name_snapshot:input.name,client_id:input.clientId,service_id:s.id,service_name_snapshot:s.name,duration_minutes_snapshot:s.duration_minutes,price_snapshot:s.price,commission_percent_snapshot:s.commission_percent??0,preferred_professional_id:input.preferredId});if(error)throw error;},
 async assign(companyId:string,serviceId:string,preferredId:string|null,items:WalkItem[]){const c=db();const {data:links,error}=await c.from('professional_services').select('professional_id').eq('company_id',companyId).eq('service_id',serviceId);if(error)throw error;const {data:pros,error:pe}=await c.from('professionals').select('id').eq('company_id',companyId).eq('is_active',true);if(pe)throw pe;const eligible=(links??[]).map(x=>x.professional_id).filter(id=>(pros??[]).some(p=>p.id===id));if(preferredId&&eligible.includes(preferredId))return preferredId;if(!eligible.length)throw new Error('Nenhum profissional ativo atende este serviço.');return eligible.sort((a,b)=>items.filter(x=>x.assigned_professional_id===a&&['called','in_progress'].includes(x.status)).length-items.filter(x=>x.assigned_professional_id===b&&['called','in_progress'].includes(x.status)).length)[0];},
 async update(id:string,status:WalkStatus,professionalId?:string){const patch:any={status};if(professionalId)patch.assigned_professional_id=professionalId;const {error}=await db().from('walk_in_queue').update(patch).eq('id',id);if(error)throw error;},
 async listPendingPayments(companyId:string){
  const c=db();
  const {data:items,error}=await c.from('walk_in_queue')
    .select('id,customer_name_snapshot,service_name_snapshot,price_snapshot,completed_at')
    .eq('company_id',companyId).eq('status','completed')
    .order('completed_at',{ascending:false});
  if(error)throw error;
  if(!items?.length)return [];
  const ids=items.map((item:any)=>item.id);
  const {data:payments,error:paymentError}=await c.from('walk_in_payments')
    .select('walk_in_queue_id,amount,status')
    .eq('company_id',companyId).in('walk_in_queue_id',ids);
  if(paymentError)throw paymentError;
  const paidByQueue=new Map<string,number>();
  (payments??[]).filter((p:any)=>p.status==='paid').forEach((p:any)=>{
    paidByQueue.set(p.walk_in_queue_id,(paidByQueue.get(p.walk_in_queue_id)??0)+Number(p.amount));
  });
  return (items??[]).map((item:any)=>{
    const paid=paidByQueue.get(item.id)??0;
    return {...item,paid_amount:paid,remaining_amount:Math.max(0,Number(item.price_snapshot)-paid)};
  }).filter((item:any)=>item.remaining_amount>0.009);
 },
 async recordPayments(companyId:string,queueId:string,payments:{amount:number;method:'cash'|'pix'|'debit_card'|'credit_card'|'bank_transfer'|'other'}[]){const {data,error}=await db().rpc('record_walk_in_payments',{p_company_id:companyId,p_walk_in_queue_id:queueId,p_payments:payments,p_notes:null});if(error)throw error;if(!data)throw new Error('O recebimento não foi confirmado pelo banco.');}
};
