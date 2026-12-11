import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock3, MapPin, Phone, Scissors, LoaderCircle, CheckCircle2, MessageCircle } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

type Service = { id:string; name:string; description:string; price:number; duration_minutes:number };
type Professional = { id:string; name:string; color:string };
type Slot = { starts_at:string; label:string };
type Data = {
 company:{id:string;slug:string;name:string;phone:string;address:string;city_state:string;timezone:string};
 services:Service[];
 professionals:Professional[];
 professional_services:Array<{professional_id:string;service_id:string}>;
 business_hours:Array<{weekday:number;is_open:boolean;opens_at:string|null;closes_at:string|null}>;
 settings:{slot_interval_minutes:number;min_booking_notice_minutes:number;max_booking_days_ahead:number;require_client_phone_confirmation:boolean}|null;
};
const DAYS=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const money=(v:number)=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const normalizePhone=(value:string)=>{const digits=value.replace(/\D/g,'');return (digits.length===12||digits.length===13)&&digits.startsWith('55')?digits.slice(2):digits;};

export function PublicBookingPage({slug}:{slug:string}) {
 const [data,setData]=useState<Data|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [serviceId,setServiceId]=useState('');
 const [professionalId,setProfessionalId]=useState('');
 const [date,setDate]=useState(localDate(new Date()));
 const [slots,setSlots]=useState<Slot[]>([]);
 const [slotsLoading,setSlotsLoading]=useState(false);
 const [slot,setSlot]=useState('');
 const [clientName,setClientName]=useState('');
 const [clientPhone,setClientPhone]=useState('');
 const [clientLookupStatus,setClientLookupStatus]=useState('');
 const [notes,setNotes]=useState('');
 const [saving,setSaving]=useState(false);
 const [bookingError,setBookingError]=useState('');
 const [success,setSuccess]=useState<{appointment_id:string;starts_at:string;service_name:string}|null>(null);

 useEffect(()=>{let active=true;(async()=>{
  if(!supabase){setError('Conexão indisponível.');setLoading(false);return;}
  const {data:result,error:requestError}=await supabase.rpc('get_public_booking_page',{p_slug:slug});
  if(!active)return;
  if(requestError)setError('Não foi possível carregar os dados desta barbearia.');
  else if(!result)setError('Não encontramos uma barbearia com este link.');
  else setData(result as unknown as Data);
  setLoading(false);
 })();return()=>{active=false}},[slug]);

 const availableProfessionals=useMemo(()=>data?.professionals.filter(p=>data.professional_services.some(x=>x.professional_id===p.id&&x.service_id===serviceId))??[],[data,serviceId]);
 const selectedService=data?.services.find(s=>s.id===serviceId);
 const selectedProfessional=data?.professionals.find(p=>p.id===professionalId);
 const today=localDate(new Date());

 useEffect(()=>{
  if(!serviceId||!professionalId||!date||!supabase){setSlots([]);return;}
  let active=true;setSlotsLoading(true);setSlot('');setBookingError('');
  (async()=>{
   const {data:result,error:requestError}=await supabase.rpc('get_public_booking_slots',{p_slug:slug,p_service_id:serviceId,p_professional_id:professionalId,p_date:date});
   if(!active)return;
   if(requestError){setSlots([]);setBookingError('Não foi possível consultar os horários. Tente novamente.');}
   else setSlots((result??[]) as Slot[]);
   setSlotsLoading(false);
  })();
  return()=>{active=false};
 },[slug,serviceId,professionalId,date]);

 useEffect(()=>{if(availableProfessionals.length&&!availableProfessionals.some(p=>p.id===professionalId))setProfessionalId(availableProfessionals[0].id);},[availableProfessionals,professionalId]);

 useEffect(()=>{
  let active=true;
  const normalizedPhone=normalizePhone(clientPhone);
  setClientName('');
  setClientLookupStatus('');
  if(!supabase||![10,11].includes(normalizedPhone.length))return;
  setClientLookupStatus('Consultando cliente...');
  const timer=window.setTimeout(async()=>{
   const {data:result,error:lookupError}=await supabase.rpc('get_public_booking_client',{p_slug:slug,p_phone:normalizedPhone});
   if(!active)return;
   if(lookupError){setClientLookupStatus('Não foi possível consultar este número.');return;}
   if(result?.found&&result.full_name){
    setClientName(result.full_name);
    setClientLookupStatus('Cliente encontrado. Nome preenchido automaticamente.');
   }else{
    setClientName('');
    setClientLookupStatus('Novo cliente. Informe seu nome.');
   }
  },450);
  return()=>{active=false;window.clearTimeout(timer);};
 },[slug,clientPhone]);

 async function submitBooking(){
  if(!supabase||!selectedService||!selectedProfessional||!slot)return;
  setSaving(true);setBookingError('');
  const {data:result,error:requestError}=await supabase.rpc('create_public_booking',{
   p_slug:slug,p_service_id:serviceId,p_professional_id:professionalId,p_starts_at:slot,
   p_client_name:clientName,p_client_phone:clientPhone,p_notes:notes||null
  });
  setSaving(false);
  if(requestError){setBookingError(requestError.message?.includes('23P01')?'Esse horário acabou de ser reservado. Escolha outro horário.':requestError.message||'Não foi possível concluir o agendamento.');setSlot('');return;}
  setSuccess(result as {appointment_id:string;starts_at:string;service_name:string});
 }

 if(loading)return <main className="min-h-screen flex items-center justify-center bg-[#f7f6f3] text-zinc-500"><LoaderCircle className="mr-2 h-5 w-5 animate-spin"/>Carregando barbearia...</main>;
 if(error||!data)return <main className="min-h-screen flex items-center justify-center bg-[#f7f6f3] px-5"><div className="max-w-md rounded-2xl border bg-white p-8 text-center"><Scissors className="mx-auto h-7 w-7"/><h1 className="mt-4 text-xl font-semibold">Agendamento online</h1><p className="mt-2 text-sm text-zinc-500">{error}</p></div></main>;

 if(success){
  const when=new Date(success.starts_at);
  return <main className="min-h-screen flex items-center justify-center bg-[#f7f6f3] px-5 py-10">
   <section className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-8 w-8"/></div>
    <h1 className="mt-5 text-2xl font-semibold">Agendamento realizado!</h1>
    <p className="mt-2 text-sm text-zinc-500">Seu horário foi reservado na {data.company.name}.</p>
    <div className="mt-6 rounded-xl bg-zinc-50 p-4 text-left">
     <p className="font-semibold">{success.service_name}</p>
     <p className="mt-2 text-sm text-zinc-600">{when.toLocaleDateString('pt-BR',{dateStyle:'full'})}</p>
     <p className="mt-1 text-sm text-zinc-600">{when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})} · {selectedProfessional?.name}</p>
    </div>
    <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left">
     <div className="flex items-center gap-2 text-emerald-800"><MessageCircle className="h-5 w-5"/><p className="font-semibold">Confirme pelo WhatsApp</p></div>
     <p className="mt-2 text-sm leading-relaxed text-emerald-900">Enviaremos uma mensagem para o WhatsApp informado. Para confirmar seu horário, responda <strong>SIM</strong>. Se precisar cancelar, responda <strong>NÃO</strong>.</p>
     <p className="mt-2 text-xs text-emerald-800">Fique atento às mensagens para não perder sua confirmação.</p>
    </div>
    <p className="mt-5 text-xs text-zinc-400">Guarde os dados do agendamento. Em caso de dúvidas, entre em contato diretamente com a barbearia.</p>
    <button onClick={()=>window.location.reload()} className="mt-6 w-full rounded-lg bg-zinc-900 px-4 py-3 text-sm font-medium text-white">Voltar à página</button>
   </section>
  </main>;
 }

 return <main className="min-h-screen bg-[#f7f6f3] text-zinc-900">
  <header className="border-b bg-white"><div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-5"><div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-900 text-amber-400"><Scissors className="h-5 w-5"/></div><div><p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Agendamento online</p><h1 className="text-xl font-semibold">{data.company.name}</h1></div></div></header>
  <div className="mx-auto grid max-w-5xl gap-6 px-5 py-8 lg:grid-cols-[1fr_300px]">
   <section className="space-y-5">
    <div><h2 className="text-xl font-semibold">Agende seu horário</h2><p className="mt-1 text-sm text-zinc-500">Escolha o serviço, profissional e horário desejado.</p></div>
    <div className="rounded-xl border bg-white p-5"><label className="mb-3 block text-sm font-semibold">1. Escolha o serviço</label><div className="grid gap-2 sm:grid-cols-2">{data.services.map(s=><button key={s.id} type="button" onClick={()=>{setServiceId(s.id);setProfessionalId('');setSlot('')}} className={'rounded-lg border p-3 text-left transition '+(serviceId===s.id?'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900':'border-zinc-200 hover:border-zinc-400')}><span className="block text-sm font-semibold">{s.name}</span><span className="mt-1 block text-xs text-zinc-500">{s.duration_minutes} min · {money(s.price)}</span>{s.description&&<span className="mt-1 block text-xs text-zinc-400">{s.description}</span>}</button>)}</div></div>
    {serviceId&&<div className="rounded-xl border bg-white p-5"><label htmlFor="professional" className="mb-3 block text-sm font-semibold">2. Escolha o profissional</label><select id="professional" value={professionalId} onChange={e=>{setProfessionalId(e.target.value);setSlot('')}} className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-3 text-sm"><option value="">Selecione</option>{availableProfessionals.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>{!availableProfessionals.length&&<p className="mt-2 text-xs text-amber-700">Nenhum profissional está vinculado a este serviço.</p>}</div>}
    {professionalId&&<div className="rounded-xl border bg-white p-5"><label htmlFor="booking-date" className="mb-3 block text-sm font-semibold">3. Escolha a data</label><input id="booking-date" type="date" min={today} max={localDate(new Date(Date.now()+((data.settings?.max_booking_days_ahead??60)*86400000)))} value={date} onChange={e=>setDate(e.target.value)} className="w-full rounded-lg border border-zinc-300 px-3 py-3 text-sm sm:max-w-xs"/><div className="mt-5"><p className="mb-3 text-sm font-semibold">4. Horários disponíveis</p>{slotsLoading?<p className="flex items-center gap-2 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin"/>Consultando disponibilidade...</p>:slots.length?<div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{slots.map(item=><button key={item.starts_at} type="button" onClick={()=>setSlot(item.starts_at)} className={'rounded-lg border px-3 py-2.5 text-sm font-medium '+(slot===item.starts_at?'border-zinc-900 bg-zinc-900 text-white':'border-zinc-200 hover:border-zinc-500')}>{item.label}</button>)}</div>:<p className="rounded-lg bg-zinc-50 p-4 text-sm text-zinc-500">Não há horários disponíveis nesta data. Escolha outro dia.</p>}</div></div>}
    {slot&&<div className="rounded-xl border bg-white p-5"><h3 className="text-sm font-semibold">5. Seus dados</h3><div className="mt-4 grid gap-3"><label className="text-sm">WhatsApp com DDD<input value={clientPhone} onChange={e=>setClientPhone(e.target.value)} autoComplete="tel" inputMode="tel" placeholder="(34) 99999-9999" className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-3 text-sm"/>{clientLookupStatus&&<span className="mt-1 block text-xs text-zinc-500">{clientLookupStatus}</span>}</label><label className="text-sm">Nome completo<input value={clientName} onChange={e=>setClientName(e.target.value)} autoComplete="name" placeholder="Seu nome" className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-3 text-sm"/></label><label className="text-sm">Observação (opcional)<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} placeholder="Alguma informação para a barbearia?" className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-3 text-sm"/></label></div><div className="mt-4 rounded-lg bg-zinc-50 p-3 text-sm"><div className="flex justify-between gap-2"><span className="text-zinc-500">Serviço</span><b>{selectedService?.name}</b></div><div className="mt-1 flex justify-between gap-2"><span className="text-zinc-500">Profissional</span><b>{selectedProfessional?.name}</b></div><div className="mt-1 flex justify-between gap-2"><span className="text-zinc-500">Data e horário</span><b>{new Date(slot).toLocaleDateString('pt-BR')} às {new Date(slot).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</b></div><div className="mt-2 flex justify-between border-t pt-2"><span className="text-zinc-500">Valor</span><b>{money(selectedService?.price??0)}</b></div></div>{bookingError&&<p role="alert" className="mt-3 text-sm text-red-600">{bookingError}</p>}<button type="button" disabled={saving||clientName.trim().length<2||clientPhone.replace(/\D/g,'').length<10} onClick={submitBooking} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{saving?<><LoaderCircle className="h-4 w-4 animate-spin"/>Confirmando...</>:'Confirmar agendamento'}</button><p className="mt-2 text-center text-xs text-zinc-400">Ao confirmar, seus dados serão enviados à barbearia para registrar o horário.</p></div>}
    {bookingError&&!slot&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{bookingError}</p>}
   </section>
   <aside className="space-y-4"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Informações</h2>{data.company.address&&<p className="mt-4 flex gap-2 text-sm text-zinc-600"><MapPin className="h-4 w-4 shrink-0"/>{data.company.address}{data.company.city_state?', '+data.company.city_state:''}</p>}{data.company.phone&&<a href={'tel:'+data.company.phone.replace(/[^0-9+]/g,'')} className="mt-3 flex gap-2 text-sm text-zinc-600"><Phone className="h-4 w-4"/>{data.company.phone}</a>}</section>
    <section className="rounded-xl border bg-white p-5"><div className="flex items-center gap-2"><CalendarDays className="h-4 w-4"/><h2 className="font-semibold">Funcionamento</h2></div><div className="mt-3 space-y-2">{DAYS.map((day,i)=>{const h=data.business_hours.find(x=>x.weekday===i);return <div key={day} className="flex justify-between gap-3 text-xs"><span className="text-zinc-600">{day}</span><b>{h?.is_open&&h.opens_at&&h.closes_at?h.opens_at.slice(0,5)+' às '+h.closes_at.slice(0,5):'Fechado'}</b></div>})}</div></section><p className="text-center text-xs text-zinc-400">Agendamento online por NaRotina</p>
   </aside>
  </div>
 </main>;
}
