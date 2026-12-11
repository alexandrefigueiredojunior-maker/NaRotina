import { useEffect, useState } from 'react';
import { CalendarDays, Clock3, MapPin, Phone, Scissors, UserRound, LoaderCircle } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
type Data = {
 company:{id:string;slug:string;name:string;phone:string;address:string;city_state:string;timezone:string};
 services:Array<{id:string;name:string;description:string;price:number;duration_minutes:number}>;
 professionals:Array<{id:string;name:string;color:string}>;
 business_hours:Array<{weekday:number;is_open:boolean;opens_at:string|null;closes_at:string|null}>;
};
const DAYS=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
export function PublicBookingPage({slug}:{slug:string}) {
 const [data,setData]=useState<Data|null>(null); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
 useEffect(()=>{let active=true; (async()=>{
  if(!supabase){setError('Conexão indisponível.');setLoading(false);return;}
  const {data:result,error:requestError}=await supabase.rpc('get_public_booking_page',{p_slug:slug});
  if(!active)return;
  if(requestError)setError('Não foi possível carregar os dados desta barbearia.');
  else if(!result)setError('Não encontramos uma barbearia com este link.');
  else setData(result as unknown as Data);
  setLoading(false);
 })(); return()=>{active=false};},[slug]);
 if(loading)return <main className="min-h-screen flex items-center justify-center bg-[#f7f6f3] text-zinc-500"><LoaderCircle className="mr-2 h-5 w-5 animate-spin"/>Carregando barbearia...</main>;
 if(error||!data)return <main className="min-h-screen flex items-center justify-center bg-[#f7f6f3] px-5"><div className="max-w-md rounded-2xl border bg-white p-8 text-center"><Scissors className="mx-auto h-7 w-7"/><h1 className="mt-4 text-xl font-semibold">Agendamento online</h1><p className="mt-2 text-sm text-zinc-500">{error}</p></div></main>;
 return <main className="min-h-screen bg-[#f7f6f3] text-zinc-900">
  <header className="border-b bg-white"><div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-5"><div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-900 text-amber-400"><Scissors className="h-5 w-5"/></div><div><p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Agendamento online</p><h1 className="text-xl font-semibold">{data.company.name}</h1></div></div></header>
  <div className="mx-auto grid max-w-5xl gap-6 px-5 py-8 lg:grid-cols-[1fr_300px]">
   <section className="space-y-6"><div><h2 className="text-lg font-semibold">Nossos serviços</h2><p className="mt-1 text-sm text-zinc-500">Serviços disponíveis nesta barbearia.</p></div>
    {data.services.length?<div className="grid gap-3 sm:grid-cols-2">{data.services.map(s=><article key={s.id} className="rounded-xl border bg-white p-4"><div className="flex justify-between gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-800"><Scissors className="h-4 w-4"/></span><b className="text-sm">R$ {Number(s.price).toFixed(2).replace('.',',')}</b></div><h3 className="mt-3 font-semibold">{s.name}</h3>{s.description&&<p className="mt-1 text-sm text-zinc-500">{s.description}</p>}<p className="mt-3 flex items-center gap-1.5 text-xs text-zinc-500"><Clock3 className="h-3.5 w-3.5"/>{s.duration_minutes} minutos</p></article>)}</div>:<p className="rounded-xl border bg-white p-5 text-sm text-zinc-500">Nenhum serviço disponível no momento.</p>}
    <div className="rounded-xl border bg-white p-5"><div className="flex items-center gap-2"><UserRound className="h-4 w-4"/><h2 className="font-semibold">Nossa equipe</h2></div><div className="mt-4 flex flex-wrap gap-2">{data.professionals.map(p=><span key={p.id} className="inline-flex items-center gap-2 rounded-full bg-zinc-100 px-3 py-2 text-sm"><span className="h-2 w-2 rounded-full" style={{backgroundColor:p.color}}/>{p.name}</span>)}</div></div>
   </section>
   <aside className="space-y-4"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Informações</h2>{data.company.address&&<p className="mt-4 flex gap-2 text-sm text-zinc-600"><MapPin className="h-4 w-4 shrink-0"/>{data.company.address}{data.company.city_state?', '+data.company.city_state:''}</p>}{data.company.phone&&<a href={'tel:'+data.company.phone.replace(/[^0-9+]/g,'')} className="mt-3 flex gap-2 text-sm text-zinc-600"><Phone className="h-4 w-4"/>{data.company.phone}</a>}</section>
    <section className="rounded-xl border bg-white p-5"><div className="flex items-center gap-2"><CalendarDays className="h-4 w-4"/><h2 className="font-semibold">Funcionamento</h2></div><div className="mt-3 space-y-2">{DAYS.map((day,i)=>{const h=data.business_hours.find(x=>x.weekday===i);return <div key={day} className="flex justify-between gap-3 text-xs"><span className="text-zinc-600">{day}</span><b>{h?.is_open&&h.opens_at&&h.closes_at?h.opens_at.slice(0,5)+' às '+h.closes_at.slice(0,5):'Fechado'}</b></div>})}</div></section><p className="text-center text-xs text-zinc-400">Agendamento online por NaRotina</p>
   </aside>
  </div>
 </main>;
}
