import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Lock, Plus, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TODAY_ISO } from '../data/demoData';
import { Appointment, CashEntryType, CommissionEntry, PaymentMethod, PaymentSplit } from '../types/domain';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  PAYMENT_METHOD_LABELS,
  ROLE_LABELS,
} from '../utils/formatters';
import { EmptyState } from '../components/ui/StateViews';
import { Modal } from '../components/ui/Modal';
import { walkInQueueService } from '../services/walkInQueueService';

export function CashPage() {
  const {
    cashEntries,
    commissionEntries,
    commissionPayouts,
    appointments,
    permissions,
    currentUser,
    reloadWorkspace,
    walkInPaymentQueueId,
    setWalkInPaymentQueueId,
    addCashEntry,
    confirmAppointmentIntoCash,
    recordCommissionPayout,
  } = useApp();

  const [periodFilter, setPeriodFilter] = useState<'today' | '7d' | 'month' | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CashEntryType>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const [entryType, setEntryType] = useState<CashEntryType>('entrada');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Serviços');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');

  const [paymentAppointment, setPaymentAppointment] = useState<Appointment | null>(null);
  const [paymentSplits, setPaymentSplits] = useState<PaymentSplit[]>([{ amount: 0, method: 'pix' }]);
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const [isSavingEntry, setIsSavingEntry] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [commissionProfessionalId, setCommissionProfessionalId] = useState<string | null>(null);
  const [commissionAmount, setCommissionAmount] = useState('');
  const [commissionMethod, setCommissionMethod] = useState<PaymentMethod>('pix');
  const [commissionNotes, setCommissionNotes] = useState('');
  const [isSavingCommission, setIsSavingCommission] = useState(false);
  const [commissionFeedback, setCommissionFeedback] = useState<string | null>(null);
  const [walkInPending, setWalkInPending] = useState<any[]>([]);
  const [walkInTarget, setWalkInTarget] = useState<any | null>(null);
  const [walkInAmount, setWalkInAmount] = useState('');
  const [walkInMethod, setWalkInMethod] = useState<PaymentMethod>('pix');
  const [savingWalkInPayment, setSavingWalkInPayment] = useState(false);

  const refreshWalkInPending = async () => { try { setWalkInPending(await walkInQueueService.listPendingPayments(currentUser.companyId)); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Falha ao carregar recebimentos presenciais.'); } };

  useEffect(() => { void refreshWalkInPending(); }, [currentUser.companyId]);

  useEffect(() => {
    if (!walkInPaymentQueueId || !walkInPending.length) return;
    const target = walkInPending.find((item) => item.id === walkInPaymentQueueId);
    if (target) {
      setWalkInTarget(target);
      setWalkInAmount(Number(target.remaining_amount).toFixed(2));
      setWalkInMethod('pix');
      setFeedback(null);
    } else {
      setFeedback('Atendimento concluído, mas não há saldo pendente para receber.');
    }
    setWalkInPaymentQueueId(null);
  }, [walkInPaymentQueueId, walkInPending, setWalkInPaymentQueueId]);

  const pendingConference = useMemo(
    () =>
      appointments.filter(
        (apt) => apt.status === 'concluido' && !apt.cashRecorded
      ),
    [appointments]
  );

  const pendingCommissionGroups = useMemo(() => {
    const groups = new Map<string, { professionalId: string; professionalName: string; entries: CommissionEntry[]; total: number }>();
    commissionEntries.filter((entry) => entry.remainingAmount > 0.009 && (entry.status === 'pending' || entry.status === 'partially_paid')).forEach((entry) => {
      const group = groups.get(entry.professionalId) ?? {
        professionalId: entry.professionalId,
        professionalName: entry.professionalName,
        entries: [],
        total: 0,
      };
      group.entries.push(entry);
      group.total += entry.remainingAmount;
      groups.set(entry.professionalId, group);
    });
    return Array.from(groups.values()).sort((a, b) => a.professionalName.localeCompare(b.professionalName));
  }, [commissionEntries]);

  const selectedCommissionGroup = pendingCommissionGroups.find((group) => group.professionalId === commissionProfessionalId) ?? null;

  const openCommissionModal = (professionalId: string) => {
    const group = pendingCommissionGroups.find((item) => item.professionalId === professionalId);
    if (!group) return;
    setCommissionProfessionalId(professionalId);
    setCommissionAmount(group.total.toFixed(2));
    setCommissionMethod('pix');
    setCommissionNotes('');
    setCommissionFeedback(null);
  };

  const submitCommissionPayout = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedCommissionGroup) return;
    const numeric = Number(commissionAmount);
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric - selectedCommissionGroup.total > 0.009) {
      setCommissionFeedback('Informe um valor maior que zero e até o saldo pendente de ' + formatCurrencyBRL(selectedCommissionGroup.total) + '.');
      return;
    }
    setIsSavingCommission(true);
    setCommissionFeedback(null);
    try {
      await recordCommissionPayout(
        selectedCommissionGroup.professionalId,
        selectedCommissionGroup.entries.map((entry) => entry.id),
        commissionMethod,
        numeric,
        commissionNotes
      );
      setCommissionProfessionalId(null);
    } catch (error) {
      setCommissionFeedback(error instanceof Error ? error.message : 'Não foi possível registrar o pagamento.');
    } finally {
      setIsSavingCommission(false);
    }
  };

  const filteredEntries = useMemo(() => {
    return cashEntries.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      const dateOnly = entry.occurredAt.split(' ')[0];
      if (periodFilter === 'today') return dateOnly === TODAY_ISO;
      if (periodFilter === '7d') return dateOnly >= '2026-12-01';
      if (periodFilter === 'month') return dateOnly.startsWith('2026-12');
      return true;
    });
  }, [cashEntries, periodFilter, typeFilter]);

  const totalIn = useMemo(
    () =>
      filteredEntries
        .filter((e) => e.type === 'entrada')
        .reduce((sum, e) => sum + e.amount, 0),
    [filteredEntries]
  );

  const totalOut = useMemo(
    () =>
      filteredEntries
        .filter((e) => e.type === 'saida')
        .reduce((sum, e) => sum + e.amount, 0),
    [filteredEntries]
  );

  const currentBalance = useMemo(
    () =>
      cashEntries.reduce(
        (sum, e) => (e.type === 'entrada' ? sum + e.amount : sum - e.amount),
        0
      ),
    [cashEntries]
  );

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!description.trim() || !numeric || numeric <= 0) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setIsSavingEntry(true);
    setFeedback(null);
    try {
      await addCashEntry({ type: entryType, description: description.trim(), category: category.trim() || 'Geral', amount: numeric, paymentMethod, occurredAt: TODAY_ISO + ' ' + hh + ':' + mm, status: 'lancado' });
      setDescription(''); setAmount(''); setModalOpen(false);
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'Não foi possível registrar a movimentação.'); }
    finally { setIsSavingEntry(false); }
  };

  const openPaymentModal = (appointment: Appointment) => {
    setPaymentAppointment(appointment);
    setPaymentSplits([{ amount: appointment.remainingDue ?? appointment.price, method: 'pix' }]);
    setFeedback(null);
  };

  const updatePaymentSplit = (index: number, patch: Partial<PaymentSplit>) => {
    setPaymentSplits((prev) => prev.map((item, i) => i === index ? { ...item, ...patch } : item));
  };

  const submitWalkInPayment = async (e: React.FormEvent) => {
    e.preventDefault(); if (!walkInTarget) return; const value=Number(walkInAmount);
    if (!Number.isFinite(value)||value<=0||value-walkInTarget.remaining_amount>0.009) { setFeedback('Informe um valor válido, até o saldo pendente.'); return; }
    setSavingWalkInPayment(true); setFeedback(null);
    try { const methods:Record<PaymentMethod,string>={dinheiro:'cash',pix:'pix',cartao_debito:'debit_card',cartao_credito:'credit_card',transferencia:'bank_transfer',outro:'other'}; await walkInQueueService.recordPayments(currentUser.companyId,walkInTarget.id,[{amount:value,method:methods[walkInMethod] as any}]); setWalkInTarget(null); await refreshWalkInPending(); await reloadWorkspace(); }
    catch(error){setFeedback(error instanceof Error?error.message:'Não foi possível registrar o recebimento presencial.');} finally{setSavingWalkInPayment(false);}
  };

  const submitAppointmentPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentAppointment) return;
    const valid = paymentSplits.filter((item) => Number(item.amount) > 0);
    const total = valid.reduce((sum, item) => sum + Number(item.amount), 0);
    const remaining = paymentAppointment.remainingDue ?? paymentAppointment.price;
    if (!valid.length || Math.abs(total - remaining) > 0.009) { setFeedback('A soma precisa ser igual ao saldo pendente de ' + formatCurrencyBRL(remaining) + '.'); return; }
    setIsSavingPayment(true); setFeedback(null);
    try { await confirmAppointmentIntoCash(paymentAppointment.id, valid); setPaymentAppointment(null); }
    catch (error) { setFeedback(error instanceof Error ? error.message : 'Não foi possível registrar o recebimento.'); }
    finally { setIsSavingPayment(false); }
  };

  if (!permissions.canManageCash) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Caixa
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Controle financeiro centralizado da barbearia.
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center max-w-2xl">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-zinc-900">
            Movimentação restrita ao responsável financeiro
          </h2>
          <p className="mt-2 text-sm text-zinc-600">
            Seu perfil atual ({ROLE_LABELS[currentUser.role]}) não possui permissão para visualizar
            ou movimentar o caixa geral da unidade.
          </p>
          <p className="mt-2 text-xs text-zinc-500">
            Profissionais podem concluir atendimentos normalmente pela Agenda; a conferência e o
            lançamento financeiro no caixa são realizados pelo proprietário ou gerente autorizado.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Caixa
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Saldo da unidade, entradas, saídas e conferência de atendimentos concluídos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nova movimentação
        </button>
      </div>

      {/* Cards de resumo */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Saldo atual em caixa</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(currentBalance)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Saldo consolidado da unidade</p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Entradas no período</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatCurrencyBRL(totalIn)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {filteredEntries.filter((e) => e.type === 'entrada').length} lançamentos de entrada
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Saídas no período</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {formatCurrencyBRL(totalOut)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {filteredEntries.filter((e) => e.type === 'saida').length} lançamentos de saída
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-amber-200 bg-amber-50/40 p-5 space-y-3">
        <div><h2 className="text-sm font-semibold text-zinc-900">Fila presencial aguardando recebimento ({walkInPending.length})</h2><p className="text-xs text-zinc-600">Atendimentos já concluídos. Registre o pagamento agora ou quando o cliente pagar.</p></div>
        {walkInPending.length ? <div className="divide-y divide-amber-200/60">{walkInPending.map((item:any)=><div key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-zinc-900">{item.customer_name_snapshot} · {item.service_name_snapshot}</p><p className="text-xs text-zinc-600">Total {formatCurrencyBRL(Number(item.price_snapshot))} · Recebido {formatCurrencyBRL(item.paid_amount)} · Falta {formatCurrencyBRL(item.remaining_amount)}</p></div><button type="button" onClick={()=>{setWalkInTarget(item);setWalkInAmount(Number(item.remaining_amount).toFixed(2));setWalkInMethod('pix');setFeedback(null);}} className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white">Registrar recebimento</button></div>)}</div> : <p className="text-sm text-zinc-500">Nenhum atendimento presencial aguardando recebimento.</p>}
      </section>

      {/* Atendimentos concluídos aguardando conferência no caixa */}
      {pendingConference.length > 0 ? (
        <section className="rounded-lg border border-amber-200 bg-amber-50/40 p-5">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-amber-200/70">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Atendimentos concluídos aguardando conferência ({pendingConference.length})
              </h2>
              <p className="text-xs text-zinc-600">
                A conclusão na agenda não credita o caixa automaticamente. Confira o recebimento
                abaixo para registrar a entrada.
              </p>
            </div>
          </div>

          <div className="mt-3 divide-y divide-amber-200/60">
            {pendingConference.map((apt) => (
              <div key={apt.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900">{apt.clientName} · {apt.serviceName}</p>
                  <p className="text-xs text-zinc-600 tabular-nums">{apt.startTime} · Total {formatCurrencyBRL(apt.price)} · Recebido {formatCurrencyBRL(apt.amountPaid ?? 0)} · Falta {formatCurrencyBRL(apt.remainingDue ?? apt.price)}</p>
                </div>
                <button type="button" onClick={() => openPaymentModal(apt)} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Registrar recebimento
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Comissões dos profissionais</h2>
            <p className="text-xs text-zinc-500">Valores gerados ao concluir atendimentos, independentemente da conferência do recebimento do cliente.</p>
          </div>
          <span className="text-sm font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(pendingCommissionGroups.reduce((sum, group) => sum + group.total, 0))} pendentes
          </span>
        </div>
        {pendingCommissionGroups.length ? (
          <div className="divide-y divide-zinc-100">
            {pendingCommissionGroups.map((group) => (
              <div key={group.professionalId} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-900">{group.professionalName}</p>
                  <p className="text-xs text-zinc-500">{group.entries.length} comissão(ões) · {formatCurrencyBRL(group.total)} a pagar</p>
                </div>
                <button type="button" onClick={() => openCommissionModal(group.professionalId)} className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800">
                  Pagar comissão
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Nenhuma comissão pendente no momento.</p>
        )}
        {commissionPayouts.length > 0 ? (
          <div className="border-t border-zinc-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Últimos pagamentos de comissão</h3>
            <div className="divide-y divide-zinc-100">
              {commissionPayouts.slice(0, 8).map((payout) => (
                <div key={payout.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-800">{payout.professionalName}</p>
                    <p className="text-xs text-zinc-500">{formatDateTimeBR(payout.paidAt)} · {PAYMENT_METHOD_LABELS[payout.paymentMethod]}</p>
                  </div>
                  <span className="shrink-0 font-mono font-semibold text-red-700">- {formatCurrencyBRL(payout.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* Filtros do histórico */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-zinc-200 bg-white p-3.5">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {(
            [
              { id: 'today', label: 'Hoje' },
              { id: '7d', label: 'Últimos 7 dias' },
              { id: 'month', label: 'Dezembro' },
              { id: 'all', label: 'Todo período' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriodFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                periodFilter === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'entrada', label: 'Entradas' },
              { id: 'saida', label: 'Saídas' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                typeFilter === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Histórico de movimentações */}
      {filteredEntries.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-5 w-5" />}
          title="Nenhuma movimentação no período"
          description="Ajuste o filtro de período ou registre uma nova movimentação financeira."
          actionLabel="Nova movimentação"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4">Movimentação</th>
                  <th className="py-3 px-4">Forma de pagamento</th>
                  <th className="py-3 px-4">Data e horário</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filteredEntries.map((entry) => {
                  const isIn = entry.type === 'entrada';
                  return (
                    <tr key={entry.id} className="hover:bg-zinc-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                              isIn
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-red-200 bg-red-50 text-red-700'
                            }`}
                          >
                            {isIn ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <p className="font-medium text-zinc-900">{entry.description}</p>
                            <p className="text-xs text-zinc-500">
                              {isIn ? 'Entrada' : 'Saída'} · {entry.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-zinc-700 whitespace-nowrap">
                        {PAYMENT_METHOD_LABELS[entry.paymentMethod]}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-600 tabular-nums whitespace-nowrap">
                        {formatDateTimeBR(entry.occurredAt)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-zinc-700 whitespace-nowrap">
                        {entry.recordedByName}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                          isIn ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isIn ? '+' : '-'} {formatCurrencyBRL(entry.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={!!walkInTarget}
        onClose={() => !savingWalkInPayment && setWalkInTarget(null)}
        title="Conferir recebimento da fila presencial"
        subtitle={walkInTarget ? walkInTarget.customer_name_snapshot + ' · ' + walkInTarget.service_name_snapshot + ' · Saldo pendente ' + formatCurrencyBRL(Number(walkInTarget.remaining_amount)) : ''}
      >
        {walkInTarget ? (
          <form onSubmit={submitWalkInPayment} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Valor recebido (R$)</label>
              <input type="number" min="0.01" max={Number(walkInTarget.remaining_amount).toFixed(2)} step="0.01" value={walkInAmount} onChange={(event) => setWalkInAmount(event.target.value)} required className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-zinc-500">Você pode registrar um pagamento parcial e receber o restante depois.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Forma de pagamento</label>
              <select value={walkInMethod} onChange={(event) => setWalkInMethod(event.target.value as PaymentMethod)} className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm">
                <option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao_debito">Cartão de débito</option><option value="cartao_credito">Cartão de crédito</option><option value="transferencia">Transferência</option><option value="outro">Outro</option>
              </select>
            </div>
            {feedback ? <p className="text-sm text-red-600">{feedback}</p> : null}
            <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3">
              <button type="button" disabled={savingWalkInPayment} onClick={() => setWalkInTarget(null)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm">Deixar pendente</button>
              <button type="submit" disabled={savingWalkInPayment} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{savingWalkInPayment ? 'Registrando...' : 'Confirmar recebimento'}</button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal open={!!paymentAppointment} onClose={() => !isSavingPayment && setPaymentAppointment(null)} title="Conferir recebimento do atendimento" subtitle={paymentAppointment ? paymentAppointment.clientName + ' · Saldo pendente ' + formatCurrencyBRL(paymentAppointment.remainingDue ?? paymentAppointment.price) : ''}>
        {paymentAppointment ? (
          <form onSubmit={submitAppointmentPayment} className="space-y-4">
            <div className="space-y-3">
              {paymentSplits.map((split, index) => (
                <div key={index} className="grid grid-cols-[1fr_1.2fr_auto] gap-2 items-end">
                  <div><label className="mb-1 block text-xs font-medium text-zinc-700">Valor (R$)</label><input type="number" min="0.01" step="0.01" value={split.amount || ''} onChange={(e) => updatePaymentSplit(index, { amount: Number(e.target.value) })} required className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" /></div>
                  <div><label className="mb-1 block text-xs font-medium text-zinc-700">Forma</label><select value={split.method} onChange={(e) => updatePaymentSplit(index, { method: e.target.value as PaymentMethod })} className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-2 text-sm"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao_debito">Débito</option><option value="cartao_credito">Crédito</option><option value="transferencia">Transferência</option><option value="outro">Outro</option></select></div>
                  <button type="button" disabled={paymentSplits.length === 1} onClick={() => setPaymentSplits((prev) => prev.filter((_, i) => i !== index))} className="mb-0.5 rounded-lg border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40" aria-label="Remover forma de pagamento">×</button>
                </div>
              ))}
              <button type="button" onClick={() => setPaymentSplits((prev) => [...prev, { amount: 0, method: 'dinheiro' }])} className="text-sm font-medium text-zinc-700 underline underline-offset-2">+ Adicionar outra forma de pagamento</button>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3 text-sm flex items-center justify-between"><span className="text-zinc-600">Total informado</span><strong>{formatCurrencyBRL(paymentSplits.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))}</strong></div>
            {feedback ? <p className="text-sm text-red-600">{feedback}</p> : null}
            <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3"><button type="button" disabled={isSavingPayment} onClick={() => setPaymentAppointment(null)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm">Cancelar</button><button type="submit" disabled={isSavingPayment} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{isSavingPayment ? 'Registrando...' : 'Confirmar recebimento'}</button></div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={!!commissionProfessionalId}
        onClose={() => !isSavingCommission && setCommissionProfessionalId(null)}
        title="Pagar comissão"
        subtitle={selectedCommissionGroup ? selectedCommissionGroup.professionalName + ' · Saldo pendente ' + formatCurrencyBRL(selectedCommissionGroup.total) : ''}
      >
        {selectedCommissionGroup ? (
          <form onSubmit={submitCommissionPayout} className="space-y-4">
            <div className="rounded-lg bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Comissões incluídas (das mais antigas para as recentes)</p>
              <div className="mt-2 space-y-1">
                {selectedCommissionGroup.entries.map((entry) => (
                  <div key={entry.id} className="flex justify-between gap-3 text-xs">
                    <span className="text-zinc-700">{entry.serviceName} · {entry.appointmentDate || 'Atendimento'}</span>
                    <span className="font-mono text-zinc-800">{formatCurrencyBRL(entry.remainingAmount)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Valor a pagar (R$)</label>
              <input type="number" min="0.01" max={selectedCommissionGroup.total.toFixed(2)} step="0.01" value={commissionAmount} onChange={(event) => setCommissionAmount(event.target.value)} required className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-zinc-500">Você pode pagar uma parte agora e quitar o restante depois.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Forma de pagamento</label>
              <select value={commissionMethod} onChange={(event) => setCommissionMethod(event.target.value as PaymentMethod)} className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm">
                <option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao_debito">Débito</option><option value="cartao_credito">Crédito</option><option value="transferencia">Transferência</option><option value="outro">Outro</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Observação (opcional)</label>
              <input value={commissionNotes} onChange={(event) => setCommissionNotes(event.target.value)} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" placeholder="Ex.: adiantamento de comissão" />
            </div>
            {commissionFeedback ? <p className="text-sm text-red-600">{commissionFeedback}</p> : null}
            <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3">
              <button type="button" disabled={isSavingCommission} onClick={() => setCommissionProfessionalId(null)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm">Cancelar</button>
              <button type="submit" disabled={isSavingCommission} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{isSavingCommission ? 'Registrando...' : 'Confirmar pagamento'}</button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal Nova Movimentação */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar movimentação no caixa"
        subtitle="Lançamento manual vinculado ao usuário autorizado conectado."
      >
        <form onSubmit={handleSubmitEntry} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEntryType('entrada')}
              className={`rounded-lg border py-2 text-xs font-medium transition-colors ${
                entryType === 'entrada'
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              Entrada
            </button>
            <button
              type="button"
              onClick={() => setEntryType('saida')}
              className={`rounded-lg border py-2 text-xs font-medium transition-colors ${
                entryType === 'saida'
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              Saída
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Descrição</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              placeholder={
                entryType === 'entrada'
                  ? 'Ex.: Venda de pomada modeladora'
                  : 'Ex.: Compra de insumos de higiene'
              }
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Valor (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                placeholder="0,00"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Forma de pagamento
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              >
                <option value="pix">Pix</option>
                <option value="cartao_credito">Cartão de crédito</option>
                <option value="cartao_debito">Cartão de débito</option>
                <option value="dinheiro">Dinheiro</option>
                <option value="transferencia">Transferência</option>
                <option value="outro">Outro</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Categoria</label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          {feedback ? <p className="text-sm text-red-600">{feedback}</p> : null}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingEntry}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            >
              {isSavingEntry ? 'Salvando...' : 'Registrar lançamento'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
