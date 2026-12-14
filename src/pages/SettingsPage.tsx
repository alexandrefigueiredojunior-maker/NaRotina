import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  MessageSquare,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { narotinaService } from '../services/narotinaService';
import { WhatsAppConnectionPanel } from '../components/WhatsAppConnectionPanel';
import { PublicBookingLinkPanel } from '../components/PublicBookingLinkPanel';

type SettingsTab =
  | 'company'
  | 'hours'
  | 'team'
  | 'booking'
  | 'attendance'
  | 'whatsapp'
  | 'bot'
  | 'system';

const WHATSAPP_VARIABLES = [
  { label: 'Nome', value: '{{nome}}' },
  { label: 'Barbearia', value: '{{barbearia}}' },
  { label: 'Serviço', value: '{{servico}}' },
  { label: 'Profissional', value: '{{profissional}}' },
  { label: 'Data', value: '{{data}}' },
  { label: 'Hora', value: '{{hora}}' },
  { label: 'Link de agendamento', value: '{{link_agendamento}}' },
] as const;

const BOT_WHATSAPP_VARIABLES = [
  ...WHATSAPP_VARIABLES.filter((variable) => !['{{link_agendamento}}', '{{servico}}', '{{profissional}}', '{{data}}', '{{hora}}'].includes(variable.value)),
  { label: 'Endereço', value: '{{endereco}}' },
  { label: 'Telefone', value: '{{telefone}}' },
  { label: 'Lista de serviços/valores', value: '{{lista_servicos}}' },
  { label: 'Horários de funcionamento', value: '{{resumo_horarios}}' },
  { label: 'Resumo da fila', value: '{{resumo_fila}}' },
] as const;

const TABS: {
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'company', label: 'Dados da Empresa', icon: Building2 },
  { id: 'hours', label: 'Horários de funcionamento', icon: Clock },
  { id: 'team', label: 'Equipe e permissões', icon: Shield },
  { id: 'booking', label: 'Regras de agendamento', icon: CalendarClock },
  { id: 'attendance', label: 'Modo de atendimento', icon: SlidersHorizontal },
  { id: 'whatsapp', label: 'Integração com WhatsApp', icon: MessageSquare },
  { id: 'bot', label: 'Personalização do robô', icon: MessageSquare },
  { id: 'system', label: 'Preferências do sistema', icon: SlidersHorizontal },
];

export function SettingsPage() {
  const { settings, updateSettings, setActiveSection, permissions, currentUser } = useApp();

  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const [draft, setDraft] = useState(settings);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const messageTextareas = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => setDraft(settings), [settings]);

  const integrationStatus = narotinaService.getIntegrationStatus();

  const insertWhatsAppVariable = (key: keyof typeof draft.whatsapp, variable: string) => {
    const textarea = messageTextareas.current[key];
    const currentValue = draft.whatsapp[key];
    const start = textarea && document.activeElement === textarea ? textarea.selectionStart : currentValue.length;
    const end = textarea && document.activeElement === textarea ? textarea.selectionEnd : currentValue.length;
    const nextValue = currentValue.slice(0, start) + variable + currentValue.slice(end);
    const nextCursor = start + variable.length;

    setDraft((prev) => ({
      ...prev,
      whatsapp: { ...prev.whatsapp, [key]: nextValue },
    }));

    window.requestAnimationFrame(() => {
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await updateSettings(draft);
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2200);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível salvar as configurações.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
          Configurações
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Parâmetros da unidade, regras operacionais, integrações e preferências.
        </p>
      </div>

      {saveError ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Não foi possível salvar: {saveError}
        </p>
      ) : null}

      <PublicBookingLinkPanel companyId={currentUser.companyId} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Navegação lateral de seções */}
        <aside className="lg:col-span-3">
          <div className="rounded-lg border border-zinc-200 bg-white p-2 space-y-1">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Conteúdo da seção selecionada */}
        <section className="lg:col-span-9 rounded-lg border border-zinc-200 bg-white p-5 sm:p-6">
          {activeTab === 'company' ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">Dados da barbearia</h2>
                <p className="text-xs text-zinc-500">
                  Identificação exibida no topo do sistema e nos comprovantes de atendimento.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Nome da barbearia
                  </label>
                  <input
                    type="text"
                    value={draft.company.name}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        company: { ...prev.company, name: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Razão social
                  </label>
                  <input
                    type="text"
                    value={draft.company.tradeName}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        company: { ...prev.company, tradeName: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">CNPJ</label>
                  <input
                    type="text"
                    value={draft.company.cnpj}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        company: { ...prev.company, cnpj: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">Telefone</label>
                  <input
                    type="text"
                    value={draft.company.phone}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        company: { ...prev.company, phone: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">Endereço</label>
                  <input
                    type="text"
                    value={draft.company.address}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        company: { ...prev.company, address: e.target.value },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'hours' ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  Horários de funcionamento
                </h2>
                <p className="text-xs text-zinc-500">
                  Defina os dias e intervalos de abertura da unidade.
                </p>
              </div>
              <div className="divide-y divide-zinc-100">
                {draft.openingHours.map((day, idx) => (
                  <div
                    key={day.dayIndex}
                    className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <label className="flex items-center gap-3 text-sm font-medium text-zinc-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={day.active}
                        onChange={(e) => {
                          const nextHours = [...draft.openingHours];
                          nextHours[idx] = { ...day, active: e.target.checked };
                          setDraft((prev) => ({ ...prev, openingHours: nextHours }));
                        }}
                        className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                      />
                      <span>{day.label}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        disabled={!day.active}
                        value={day.startTime}
                        onChange={(e) => {
                          const nextHours = [...draft.openingHours];
                          nextHours[idx] = { ...day, startTime: e.target.value };
                          setDraft((prev) => ({ ...prev, openingHours: nextHours }));
                        }}
                        className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-zinc-100"
                      />
                      <span className="text-xs text-zinc-400">às</span>
                      <input
                        type="time"
                        disabled={!day.active}
                        value={day.endTime}
                        onChange={(e) => {
                          const nextHours = [...draft.openingHours];
                          nextHours[idx] = { ...day, endTime: e.target.value };
                          setDraft((prev) => ({ ...prev, openingHours: nextHours }));
                        }}
                        className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs tabular-nums disabled:bg-zinc-100"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {activeTab === 'team' ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-200 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">Equipe e permissões</h2>
                  <p className="text-xs text-zinc-500">
                    Política de isolamento por papel de acesso na barbearia.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('team')}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  Gerenciar equipe
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-500">
                      <th className="py-2.5 px-3">Recurso</th>
                      <th className="py-2.5 px-3">Proprietário</th>
                      <th className="py-2.5 px-3">Gerente</th>
                      <th className="py-2.5 px-3">Recepcionista</th>
                      <th className="py-2.5 px-3">Profissional</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-zinc-700">
                    <tr>
                      <td className="py-2.5 px-3 font-medium">Agenda completa</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Somente própria</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-medium">Concluir atendimento</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-medium">Movimentar caixa geral</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Não</td>
                      <td className="py-2.5 px-3">Não</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-medium">Relatórios gerenciais</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Não</td>
                      <td className="py-2.5 px-3">Não</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-medium">Configurações da unidade</td>
                      <td className="py-2.5 px-3">Sim</td>
                      <td className="py-2.5 px-3">Parcial</td>
                      <td className="py-2.5 px-3">Não</td>
                      <td className="py-2.5 px-3">Não</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {activeTab === 'booking' ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">Regras de agendamento</h2>
                <p className="text-xs text-zinc-500">
                  Parâmetros da grade de horários e janelas de antecedência.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Intervalo padrão da grade (minutos)
                  </label>
                  <select
                    value={draft.bookingRules.slotIntervalMinutes}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        bookingRules: {
                          ...prev.bookingRules,
                          slotIntervalMinutes: Number(e.target.value) as 15 | 30 | 60,
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                  >
                    <option value={15}>15 minutos</option>
                    <option value={30}>30 minutos</option>
                    <option value={60}>60 minutos</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Antecedência máxima (dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={draft.bookingRules.maxAdvanceDays}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        bookingRules: {
                          ...prev.bookingRules,
                          maxAdvanceDays: Number(e.target.value) || 30,
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Prazo mínimo para cancelamento (horas)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={48}
                    value={draft.bookingRules.cancellationNoticeHours}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        bookingRules: {
                          ...prev.bookingRules,
                          cancellationNoticeHours: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-3 pt-2">
                <label className="flex items-center gap-2.5 text-sm text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.bookingRules.requireClientPhoneConfirmation}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        bookingRules: {
                          ...prev.bookingRules,
                          requireClientPhoneConfirmation: e.target.checked,
                        },
                      }))
                    }
                    className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                  />
                  <span>Exigir telefone do cliente para confirmar agendamento</span>
                </label>
              </div>
            </div>
          ) : null}

          {activeTab === 'attendance' ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">Modo de atendimento</h2>
                <p className="text-xs text-zinc-500">Escolha como sua empresa organiza os atendimentos. Essa configuração também define o comportamento do robô no WhatsApp.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => setDraft((prev) => ({ ...prev, company: { ...prev.company, attendanceMode: 'appointment' } }))} aria-pressed={draft.company.attendanceMode === 'appointment'} className={`rounded-xl border p-4 text-left transition-colors ${draft.company.attendanceMode === 'appointment' ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-400'}`}>
                  <span className="block text-sm font-semibold text-zinc-900">Por agendamento</span>
                  <span className="mt-1 block text-xs leading-5 text-zinc-600">Organize horários, reservas, confirmações e cancelamentos. O WhatsApp poderá conduzir o cliente pelo fluxo de agendamento.</span>
                </button>
                <button type="button" onClick={() => setDraft((prev) => ({ ...prev, company: { ...prev.company, attendanceMode: 'queue' } }))} aria-pressed={draft.company.attendanceMode === 'queue'} className={`rounded-xl border p-4 text-left transition-colors ${draft.company.attendanceMode === 'queue' ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-400'}`}>
                  <span className="block text-sm font-semibold text-zinc-900">Por fila presencial</span>
                  <span className="mt-1 block text-xs leading-5 text-zinc-600">Atenda por ordem de chegada. O WhatsApp informa sobre a empresa, serviços, preços e funcionamento, além de permitir consulta da fila — sem criar agendamentos.</span>
                </button>
              </div>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">A alteração será aplicada ao robô do WhatsApp após salvar as configurações. Os agendamentos existentes não serão apagados.</p>
            </div>
          ) : null}

          {activeTab === 'whatsapp' ? (
            <div className="space-y-6">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">WhatsApp da barbearia</h2>
              </div>

              <WhatsAppConnectionPanel companyId={currentUser.companyId} />

              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">Automação de mensagens</h3>
                  <p className="text-xs text-zinc-500">Ative ou desative o envio automático e escolha o prazo dos lembretes.</p>
                </div>
                <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.whatsapp.enabled}
                    onChange={(e) => setDraft((prev) => ({
                      ...prev, whatsapp: { ...prev.whatsapp, enabled: e.target.checked },
                    }))}
                    className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                  />
                  <span>Ativar mensagens automáticas pelo WhatsApp</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.whatsapp.sendConfirmationOnBooking}
                    onChange={(e) => setDraft((prev) => ({
                      ...prev, whatsapp: { ...prev.whatsapp, sendConfirmationOnBooking: e.target.checked },
                    }))}
                    className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                  />
                  <span>Solicitar confirmação do agendamento pelo WhatsApp</span>
                </label>
                <div className="max-w-sm">
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">Enviar lembrete antes do horário</label>
                  <select
                    value={draft.whatsapp.sendReminderBeforeMinutes}
                    onChange={(e) => setDraft((prev) => ({
                      ...prev, whatsapp: { ...prev.whatsapp, sendReminderBeforeMinutes: Number(e.target.value) },
                    }))}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                  >
                    <option value={60}>1 hora antes</option>
                    <option value={120}>2 horas antes</option>
                    <option value={240}>4 horas antes</option>
                    <option value={1440}>24 horas antes</option>
                  </select>
                </div>
              </div>

              {draft.company.attendanceMode === 'appointment' ? (
                <div className="space-y-4 border-t border-zinc-200 pt-5">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900">Mensagens de agendamento</h3>
                    <p className="text-xs text-zinc-500">Personalize as mensagens enviadas em cada etapa do agendamento. As variáveis serão substituídas automaticamente pelos dados da reserva.</p>
                  </div>
                  {([
                    ['templateBookingConfirmation', 'Confirmação de agendamento', 'Enviada quando o cliente solicita um horário. Oriente a responder SIM ou NÃO.'],
                    ['templateWaitlistAvailable', 'Horário da lista de espera disponível', 'Enviada quando um horário aguardado é liberado.'],
                    ['templateBookingConfirmed', 'Agendamento confirmado', 'Enviada depois que a reserva é confirmada.'],
                    ['templateReminder', 'Lembrete de atendimento', 'Enviada antes do horário marcado.'],
                    ['templateCancellation', 'Cancelamento de agendamento', 'Enviada quando o agendamento é cancelado.'],
                    ['templateAppointmentRescheduled', 'Agendamento reagendado', 'Enviada quando a data ou o horário de um agendamento é alterado.'],
                    ['templateProfessionalBookingConfirmed', 'Novo agendamento para o profissional', 'Enviada ao profissional quando um novo agendamento é confirmado.'],
                    ['templateProfessionalCancellation', 'Cancelamento para o profissional', 'Enviada ao profissional quando um agendamento é cancelado.'],
                  ] as const).map(([key, label, description]) => (
                    <div key={key}>
                      <label className="mb-1 block text-xs font-semibold text-zinc-800">{label}</label>
                      <p className="mb-1.5 text-[11px] text-zinc-500">{description}</p>
                      <textarea
                        ref={(element) => { messageTextareas.current[key] = element; }}
                        rows={3}
                        value={draft.whatsapp[key]}
                        onChange={(e) => setDraft((prev) => ({
                          ...prev, whatsapp: { ...prev.whatsapp, [key]: e.target.value },
                        }))}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
                      />
                      <div className="mt-2">
                        <p className="mb-1.5 text-[11px] text-zinc-500">Clique em uma variável para inseri-la na mensagem:</p>
                        <div className="flex flex-wrap gap-1.5">
                          {WHATSAPP_VARIABLES.map((variable) => (
                            <button
                              key={variable.value}
                              type="button"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => insertWhatsAppVariable(key, variable.value)}
                              className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-zinc-400 hover:bg-zinc-100"
                              title={`Inserir ${variable.value}`}
                            >
                              {variable.label} <span className="font-mono text-zinc-500">{variable.value}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {activeTab === 'bot' ? (
            <div className="space-y-6">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">Personalização das respostas do robô</h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Defina como o robô conversa com os clientes desta barbearia. Essas mensagens são usadas nas respostas automáticas; a identificação da intenção continua sendo feita pelo assistente.
                </p>
              </div>
              {([
                ['templateBotGreeting', 'Mensagem de boas-vindas', 'Quando o cliente inicia uma conversa ou cumprimenta o robô.'],
                ['templateBotThanks', 'Resposta de agradecimento', 'Quando o cliente agradece.'],
                ['templateBotUnknown', 'Quando o robô não entende', 'Resposta para mensagens que não correspondem a uma intenção conhecida.'],
                ['templateBotQueueBooking', 'Pedido de agendamento no modo fila', 'Enviada quando a barbearia trabalha com fila presencial e o cliente tenta agendar pelo WhatsApp.'],
                ['templateBotServices', 'Quando o cliente pergunta sobre serviços e cortes', 'Personaliza a apresentação dos serviços cadastrados. Use {{lista_servicos}} no ponto em que a lista deve aparecer.'],
                ['templateBotPrices', 'Quando o cliente pergunta sobre preços', 'Personaliza a resposta com os serviços e valores. Use {{lista_servicos}} para inserir a lista.'],
                ['templateBotLocation', 'Quando o cliente pergunta o endereço', 'Use {{endereco}} e {{telefone}} para inserir os dados cadastrados.'],
                ['templateBotOpeningHours', 'Quando o cliente pergunta sobre funcionamento', 'Use {{resumo_horarios}} para inserir os horários encontrados.'],
                ['templateBotQueueStatus', 'Quando o cliente consulta a fila', 'Use {{resumo_fila}} para inserir a quantidade de pessoas e a estimativa de espera.'],
              ] as const).map(([key, label, description]) => (
                <div key={key} className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-800">{label}</label>
                  <p className="text-[11px] text-zinc-500">{description}</p>
                  <textarea
                    ref={(element) => { messageTextareas.current[key] = element; }}
                    rows={3}
                    value={draft.whatsapp[key]}
                    onChange={(e) => setDraft((prev) => ({
                      ...prev, whatsapp: { ...prev.whatsapp, [key]: e.target.value },
                    }))}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {BOT_WHATSAPP_VARIABLES.filter((variable) =>
                      variable.value !== '{{lista_servicos}}' &&
                      variable.value !== '{{link_agendamento}}' &&
                      (variable.value !== '{{resumo_horarios}}' || key === 'templateBotOpeningHours') &&
                      (variable.value !== '{{resumo_fila}}' || key === 'templateBotQueueStatus')
                    ).map((variable) => (
                      <button
                        key={variable.value}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertWhatsAppVariable(key, variable.value)}
                        className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                      >
                        {variable.label} <span className="font-mono text-zinc-500">{variable.value}</span>
                      </button>
                    ))}
                    {key === 'templateBotServices' || key === 'templateBotPrices' ? (
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertWhatsAppVariable(key, '{{lista_servicos}}')}
                        className="rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                        title="Inserir a lista de serviços cadastrados"
                      >
                        Lista de serviços <span className="font-mono">{'{{lista_servicos}}'}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs leading-5 text-blue-800">
                As alterações são salvas junto das configurações da barbearia e não afetam as mensagens de outras unidades.
              </p>
            </div>
          ) : null}

          {activeTab === 'system' ? (
            <div className="space-y-5">
              <div className="border-b border-zinc-200 pb-4">
                <h2 className="text-base font-semibold text-zinc-900">Preferências do sistema</h2>
                <p className="text-xs text-zinc-500">
                  Comportamento padrão da interface e arquitetura multiempresa.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Visualização padrão da agenda
                  </label>
                  <select
                    value={draft.preferences.defaultScheduleView}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        preferences: {
                          ...prev.preferences,
                          defaultScheduleView: e.target.value as 'day' | 'week' | 'month',
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                  >
                    <option value="day">Diária</option>
                    <option value="week">Semanal</option>
                    <option value="month">Mensal</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.preferences.showCancelledInSchedule}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      preferences: {
                        ...prev.preferences,
                        showCancelledInSchedule: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                />
                <span>Exibir agendamentos cancelados na grade da agenda</span>
              </label>

              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-1.5">
                <p className="text-xs font-semibold text-zinc-900">
                  Conexão de conta
                </p>
                <p className="text-xs text-zinc-600">
                  Autenticação Supabase ativa. Os módulos de agenda, clientes, serviços e caixa ainda serão conectados ao banco de dados.
                </p>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {permissions.canManageSettings ? (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            {savedFeedback ? <Check className="h-4 w-4 text-emerald-400" /> : null}
            {saving ? 'Salvando...' : savedFeedback ? 'Alterações salvas' : 'Salvar configurações'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
