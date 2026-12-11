import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

type ConnectionStatus = 'not_connected' | 'connecting' | 'connected' | 'disconnected' | 'logged_out' | 'error';

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  not_connected: 'Não conectado',
  connecting: 'Aguardando leitura do QR Code',
  connected: 'WhatsApp conectado',
  disconnected: 'Conexão interrompida',
  logged_out: 'WhatsApp desconectado do aparelho',
  error: 'Falha ao consultar conexão',
};

export function WhatsAppConnectionPanel({ companyId }: { companyId: string }) {
  const [status, setStatus] = useState<ConnectionStatus>('not_connected');
  const [configured, setConfigured] = useState(false);
  const [phone, setPhone] = useState('');
  const [qrCodeImage, setQrCodeImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [error, setError] = useState('');

  const call = useCallback(async (action: 'status' | 'qr') => {
    if (!supabase) throw new Error('Supabase não está configurado.');
    const { data, error: invokeError } = await supabase.functions.invoke('dapi-whatsapp', {
      body: { action, companyId },
    });
    if (invokeError) {
      const context = (invokeError as any).context;
      if (context && typeof context.json === 'function') {
        const payload = await context.json().catch(() => null);
        throw new Error(payload?.error || invokeError.message);
      }
      throw invokeError;
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }, [companyId]);

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await call('status');
      setConfigured(data.configured !== false);
      setStatus(data.status as ConnectionStatus);
      setPhone(data.connectedPhone || '');
      if (data.status === 'connected') setQrCodeImage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível consultar o WhatsApp.');
    } finally {
      setLoading(false);
    }
  }, [call]);

  const requestQr = async () => {
    setQrLoading(true);
    setError('');
    try {
      const data = await call('qr');
      if (!data.configured && !data.qrCodeImage) throw new Error('A instância desta empresa ainda não foi cadastrada pelo suporte.');
      setQrCodeImage(data.qrCodeImage || '');
      setStatus('connecting');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível gerar o QR Code.');
    } finally {
      setQrLoading(false);
    }
  };

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);

  useEffect(() => {
    if (!qrCodeImage || status !== 'connecting') return;
    const timer = window.setInterval(async () => {
      try {
        const latestStatus = await call('status');
        setStatus(latestStatus.status as ConnectionStatus);
        setPhone(latestStatus.connectedPhone || '');
        if (latestStatus.status === 'connected') {
          setQrCodeImage('');
          return;
        }
        const latestQr = await call('qr');
        if (latestQr.qrCodeImage) setQrCodeImage(latestQr.qrCodeImage);
      } catch {
        // O QR pode estar sendo renovado no provedor; mantém a última imagem até a próxima consulta.
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [qrCodeImage, status, call]);

  const connected = status === 'connected';

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className={`flex h-10 w-10 items-center justify-center rounded-full ${connected ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-200 text-zinc-600'}`}>
            {connected ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-900">Conexão da barbearia</p>
            <p className={`text-xs ${connected ? 'text-emerald-700' : 'text-zinc-500'}`}>{STATUS_LABELS[status]}</p>
            {phone ? <p className="mt-0.5 text-xs text-zinc-600">{phone}</p> : null}
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void refreshStatus()} disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
          </button>
          {!connected ? (
            {!connected && configured ? (
          <button type="button" onClick={() => void requestQr()} disabled={qrLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              <QrCode className="h-3.5 w-3.5" /> {qrLoading ? 'Gerando...' : 'Conectar WhatsApp'}
            </button>
          ) : null}
        </div>
      </div>

      {qrCodeImage && !connected ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-zinc-200 bg-white p-4">
          <img src={qrCodeImage} alt="QR Code para conectar o WhatsApp" className="h-56 w-56 object-contain" />
          <p className="text-xs font-medium text-zinc-700">Abra o WhatsApp no celular e escaneie o QR Code.</p>
          <p className="text-[11px] text-zinc-500">O código é atualizado automaticamente enquanto a conexão estiver aguardando leitura.</p>
        </div>
      ) : null}

      {!configured ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          A instância ainda não foi cadastrada para esta barbearia. Entre em contato com o suporte do NaRotina.
        </div>
      ) : null}

      {connected ? (
        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> Este WhatsApp está pronto para receber as mensagens automáticas.
        </div>
      ) : null}

      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
      <p className="text-[11px] leading-relaxed text-zinc-500">
        A instância é cadastrada pelo suporte do NaRotina. A conexão e o QR Code são consultados com segurança pela D-API; a chave de integração nunca é enviada ao navegador.
      </p>
    </div>
  );
}
