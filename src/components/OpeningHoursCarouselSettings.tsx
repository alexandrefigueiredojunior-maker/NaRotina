import { useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import type { WorkScheduleDay } from '../types/domain';

type Props = {
  companyId: string;
  openingHours: WorkScheduleDay[];
  urls: string[];
  photoUrl: string;
  onChange: (urls: string[], photoUrl: string) => void;
};

const BUCKET = 'opening-hours-photos';

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Não foi possível abrir a foto.')); };
    image.src = objectUrl;
  });
}

function makeArt(image: HTMLImageElement, day: WorkScheduleDay): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Não foi possível gerar a arte.'));
  const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  ctx.fillStyle = 'rgba(12, 12, 12, .72)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 76px Arial';
  ctx.fillText('HORÁRIO DE', 540, 470);
  ctx.fillText('FUNCIONAMENTO', 540, 560);
  ctx.font = '700 92px Arial';
  ctx.fillText(day.label.toUpperCase(), 540, 760);
  ctx.font = '500 64px Arial';
  ctx.fillText(day.active ? day.startTime + ' às ' + day.endTime : 'FECHADO', 540, 900);
  ctx.font = '500 34px Arial';
  ctx.fillText('Consulte nossos horários pelo WhatsApp', 540, 1190);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Falha ao gerar imagem.')), 'image/png'));
}

export function OpeningHoursCarouselSettings({ companyId, openingHours, urls, photoUrl, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generate = async (file?: File) => {
    if (!supabase) { setError('Supabase não está configurado.'); return; }
    if (!file && !photoUrl) { setError('Selecione uma foto da barbearia.'); return; }
    setBusy(true); setError('');
    try {
      let sourceUrl = photoUrl;
      let sourceBlob: Blob;
      if (file) {
        const sourcePath = companyId + '/opening-hours/source-' + Date.now() + '-' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(sourcePath, file, { contentType: file.type || 'image/jpeg', upsert: true });
        if (uploadError) throw uploadError;
        sourceUrl = supabase.storage.from(BUCKET).getPublicUrl(sourcePath).data.publicUrl;
        sourceBlob = file;
      } else {
        const response = await fetch(photoUrl);
        if (!response.ok) throw new Error('Não foi possível carregar a foto salva.');
        sourceBlob = await response.blob();
      }
      const image = await loadImage(sourceBlob);
      const next: string[] = [];
      for (const day of [...openingHours].sort((a, b) => a.dayIndex - b.dayIndex)) {
        const blob = await makeArt(image, day);
        const path = companyId + '/opening-hours/' + day.dayIndex + '-' + Date.now() + '.png';
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/png', upsert: true });
        if (uploadError) throw uploadError;
        next.push(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
      }
      onChange(next, sourceUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar as artes. Verifique as permissões do armazenamento.');
    } finally { setBusy(false); }
  };
  return <div className="space-y-3 rounded-lg border border-zinc-200 p-4">
    <div><h3 className="text-sm font-semibold text-zinc-900">Carrossel de funcionamento</h3><p className="text-xs text-zinc-500">Envie uma foto da barbearia. O sistema cria uma arte para cada dia com os horários cadastrados e envia as imagens quando o cliente perguntar sobre funcionamento.</p></div>
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
      <ImagePlus className="h-4 w-4" /> {photoUrl ? 'Trocar foto da barbearia' : 'Escolher foto da barbearia'}
      <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void generate(file); e.currentTarget.value = ''; }} />
    </label>
    <button type="button" disabled={busy || !photoUrl} onClick={() => void generate()} className="ml-2 inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{busy ? 'Gerando artes...' : 'Atualizar artes com horários'}
    </button>
    {urls.length ? <p className="text-xs text-emerald-700">{urls.length} artes geradas. Salve as configurações para ativar o envio.</p> : <p className="text-xs text-zinc-500">Nenhuma arte gerada ainda.</p>}
    {error ? <p role="alert" className="text-xs text-red-700">{error}</p> : null}
  </div>;
}
