import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, Send, Wifi, WifiOff, Webhook } from 'lucide-react';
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
  const [status, setStatus] = useState<ConnectionStatus>('error');
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [phone, setPhone] = useState('');
  const [qrCodeImage, setQrCodeImage] = useState('');
  const [loading, setLoading] = useState(true);
  const [qrLoading, setQrLoading] = useState(false);
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [disconnectLoading, setDisconnectLoading] = useState(false);
  const [sendLoading, setSendLoading] = useState(false);
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('Olá! Esta é uma mensagem de teste do NaRotina.');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const call = useCallback(async (action: 'status' | 'qr' | 'connect' | 'disconnect' | 'send' | 'configure_webhook', extra: Record<string, string> = {}) => {
    if (!supabase) throw new Error('Supabase não está configurado.');
    const { data, error: invokeError } = await supabase.functions.invoke('dapi-whatsapp', {
      body: { action, companyId, ...extra },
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
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Não foi possível consultar o WhatsApp.');
    } finally {
      setLoading(false);
    }
  }, [call]);

  const requestQr = async () => {
    setQrLoading(true);
    setError('');
    try {
      const data = await call('connect');
      if (!data.configured) throw new Error('Não foi possível preparar a conexão desta barbearia.');
      const nextStatus = (data.status || 'connecting') as ConnectionStatus;
      setStatus(nextStatus);
      setPhone(data.connectedPhone || '');
      setQrCodeImage(data.qrCodeImage || '');
      if (nextStatus === 'connected') setFeedback('WhatsApp já está conectado.');
      else if (!data.qrCodeImage) setFeedback('Sessão iniciada. Aguardando a D-API disponibilizar o QR Code...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível gerar o QR Code.');
    } finally {
      setQrLoading(false);
    }
  };


  const disconnectWhatsApp = async () => {
    setDisconnectLoading(true);
    setError('');
    setFeedback('');
    try {
      const data = await call('disconnect');
      setStatus((data.status || 'disconnected') as ConnectionStatus);
      setQrCodeImage('');
      setFeedback('WhatsApp desconectado. A sessão foi mantida e poderá ser conectada novamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desconectar o WhatsApp.');
    } finally {
      setDisconnectLoading(false);
    }
  };

  const configureWebhook = async () => {
    setWebhookLoading(true);
    setError('');
    setFeedback('');
    try {
      await call('configure_webhook');
      setFeedback('Webhook configurado na D-API. Os eventos desta instância serão recebidos pelo NaRotina.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível configurar o webhook.');
    } finally {
      setWebhookLoading(false);
    }
  };

  const sendTest = async () => {
    setSendLoading(true);
    setError('');
    setFeedback('');
    try {
      await call('send', { to, message });
      setFeedback('Mensagem enviada pela D-API.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setSendLoading(false);
    }
  };

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);

  useEffect(() => {
    if (status !== 'connecting') return;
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
        // Mantém o último QR enquanto o provedor renova o código.
      }
    }, 4000);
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
            <p className={`text-xs ${connected ? 'text-emerald-700' : 'text-zinc-500'}`}>{loading ? 'Consultando status na D-API...' : STATUS_LABELS[status]}</p>
            {phone ? <p className="mt-0.5 text-xs text-zinc-600">{phone}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void refreshStatus()} disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
          </button>
          {connected ? (
            <button type="button" onClick={() => void disconnectWhatsApp()} disabled={disconnectLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
              <WifiOff className="h-3.5 w-3.5" /> {disconnectLoading ? 'Desconectando...' : 'Desconectar'}
            </button>
          ) : null}
          {configured && !connected ? (
            <button type="button" onClick={() => void requestQr()} disabled={qrLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              <QrCode className="h-3.5 w-3.5" /> {qrLoading ? 'Gerando...' : 'Conectar WhatsApp'}
            </button>
          ) : null}
        </div>
      </div>

      {status === 'connecting' && !qrCodeImage ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-zinc-200 bg-white p-6 text-center">
          <RefreshCw className="h-6 w-6 animate-spin text-zinc-500" />
          <p className="text-sm font-medium text-zinc-800">Preparando QR Code...</p>
          <p className="text-xs text-zinc-500">Estamos consultando a D-API. Esta tela atualizará automaticamente.</p>
        </div>
      ) : null}

      {qrCodeImage && !connected ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-zinc-200 bg-white p-4">
          <img src={qrCodeImage} alt="QR Code para conectar o WhatsApp" className="h-56 w-56 object-contain" />
          <p className="text-xs font-medium text-zinc-700">Abra o WhatsApp no celular e escaneie o QR Code.</p>
          <p className="text-[11px] text-zinc-500">O código é atualizado automaticamente enquanto a conexão aguarda leitura.</p>
        </div>
      ) : null}

      {configured === false ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-900">
          Nenhuma instância foi cadastrada para esta barbearia. Crie a instância no painel da D-API e informe o ID no campo
          <code className="mx-1 rounded bg-amber-100 px-1 py-0.5">instance_name</code>
          da tabela <code>company_whatsapp_integrations</code> no Supabase. Depois, atualize esta tela.
        </div>
      ) : null}

      {connected ? (
        <>
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> Este WhatsApp está conectado.
          </div>
          <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Recebimento de eventos</h3>
              <p className="text-xs text-zinc-500">Todos os eventos são encaminhados ao webhook central do NaRotina.</p>
            </div>
            <button type="button" onClick={() => void configureWebhook()} disabled={webhookLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50">
              <Webhook className="h-4 w-4" /> {webhookLoading ? 'Configurando...' : 'Configurar webhook nesta instância'}
            </button>
          </div>
          <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Teste de envio</h3>
              <p className="text-xs text-zinc-500">Informe um número com DDI e DDD. Exemplo: 5534999999999.</p>
            </div>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="55 + DDD + número"
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900" />
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900" />
            <button type="button" onClick={() => void sendTest()} disabled={sendLoading || !to.trim() || !message.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              <Send className="h-4 w-4" /> {sendLoading ? 'Enviando...' : 'Enviar mensagem de teste'}
            </button>
          </div>
        </>
      ) : null}

      {feedback ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{feedback}</p> : null}
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
      <p className="text-[11px] leading-relaxed text-zinc-500">
        O NaRotina utiliza a instância cadastrada manualmente no Supabase. A chave da D-API e o token do webhook permanecem protegidos no backend.
      </p>
    </div>
  );
}
