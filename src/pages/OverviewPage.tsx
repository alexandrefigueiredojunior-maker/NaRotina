import { ArrowRight, CalendarPlus, CheckCircle2, Clock, Scissors, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { TODAY_ISO } from '../data/demoData';
import {
  APPOINTMENT_STATUS_LABELS,
  formatCurrencyBRL,
  formatDuration,
} from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';
import { NewAppointmentModal } from '../components/AppointmentModals';

export function OverviewPage() {
  const {
    appointments,
    team,
    cashEntries,
    setActiveSection,
    currentUser,
    permissions,
  } = useApp();

  const [newModalOpen, setNewModalOpen] = useState(false);

  const visibleAppointments = useMemo(() => {
    const todayList = appointments.filter((a) => a.date === TODAY_ISO);
    if (!permissions.canViewAllSchedules && currentUser.professionalId) {
      return todayList.filter((a) => a.professionalId === currentUser.professionalId);
    }
    return todayList;
  }, [appointments, currentUser.professionalId, permissions.canViewAllSchedules]);

  const completedToday = visibleAppointments.filter((a) => a.status === 'concluido');
  const upcomingToday = visibleAppointments
    .filter((a) => a.status === 'agendado' || a.status === 'confirmado' || a.status === 'em_atendimento')
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const dailyRevenue = visibleAppointments
    .filter((a) => a.status !== 'cancelado' && a.status !== 'falta')
    .reduce((acc, item) => acc + item.price, 0);

  const accumulatedCommissions = visibleAppointments
    .filter((a) => a.status === 'concluido' || a.status === 'em_atendimento')
    .reduce((acc, item) => acc + item.price * (item.commissionPercent / 100), 0);

  const cashInToday = cashEntries
    .filter((c) => c.type === 'entrada' && c.occurredAt.startsWith(TODAY_ISO))
    .reduce((acc, c) => acc + c.amount, 0);
  const cashOutToday = cashEntries
    .filter((c) => c.type === 'saida' && c.occurredAt.startsWith(TODAY_ISO))
    .reduce((acc, c) => acc + c.amount, 0);

  const totalCashBalance = cashEntries.reduce(
    (acc, entry) => (entry.type === 'entrada' ? acc + entry.amount : acc - entry.amount),
    0
  );

  const weeklyRevenue = useMemo(() => {
    const [year, month, dayOfMonth] = TODAY_ISO.split('-').map(Number);
    const today = new Date(Date.UTC(year, month - 1, dayOfMonth, 12));
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(today.getUTCDate() - (6 - index));
      const dateISO = [
        date.getUTCFullYear(),
        String(date.getUTCMonth() + 1).padStart(2, '0'),
        String(date.getUTCDate()).padStart(2, '0'),
      ].join('-');
      const dayAppointments = appointments.filter((appointment) =>
        appointment.date === dateISO &&
        appointment.status === 'concluido' &&
        (permissions.canViewAllSchedules || !currentUser.professionalId || appointment.professionalId === currentUser.professionalId)
      );
      return {
        date: dateISO,
        label: new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'America/Sao_Paulo' })
          .format(date)
          .replace('.', ''),
        amount: dayAppointments.reduce((total, appointment) => total + appointment.price, 0),
        count: dayAppointments.length,
      };
    });
    return days;
  }, [appointments, currentUser.professionalId, permissions.canViewAllSchedules]);

  const weeklyRevenueMax = Math.max(...weeklyRevenue.map((day) => day.amount), 1);
  const weeklyRevenueTotal = weeklyRevenue.reduce((total, day) => total + day.amount, 0);

  const professionalStats = useMemo(() => {
    const barbers = team.filter((m) => m.active && m.serviceIds.length > 0);
    return barbers.map((member) => {
      const memberApts = appointments.filter(
        (a) =>
          a.date === TODAY_ISO &&
          a.professionalId === member.id &&
          a.status !== 'cancelado' &&
          a.status !== 'falta'
      );
      const completed = memberApts.filter((a) => a.status === 'concluido').length;
      const revenue = memberApts.reduce((sum, a) => sum + a.price, 0);
      const commission = memberApts.reduce(
        (sum, a) => sum + a.price * (a.commissionPercent / 100),
        0
      );
      return {
        member,
        totalCount: memberApts.length,
        completedCount: completed,
        revenue,
        commission,
      };
    });
  }, [appointments, team]);


  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Visão geral
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Resumo operacional de hoje · {new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date())}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveSection('schedule')}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap"
          >
            Abrir agenda
          </button>
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap"
          >
            <CalendarPlus className="h-4 w-4" />
            Novo agendamento
          </button>
        </div>
      </div>

      {/* KPIs principais */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Agendamentos de hoje</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {visibleAppointments.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {upcomingToday.length} aguardando ou em andamento
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Atendimentos concluídos</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {completedToday.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {visibleAppointments.length > 0
              ? `${Math.round((completedToday.length / visibleAppointments.length) * 100)}% do dia`
              : 'Sem atendimentos'}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Próximos agendamentos</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {upcomingToday.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {upcomingToday[0] ? `Próximo às ${upcomingToday[0].startTime}` : 'Agenda finalizada'}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Faturamento previsto do dia</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(dailyRevenue)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            Serviços agendados e concluídos
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Comissões acumuladas</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(accumulatedCommissions)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            Base em atendimentos realizados
          </p>
        </div>
      </section>

      {/* Gráfico de faturamento + Resumo financeiro */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-lg border border-zinc-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-5 border-b border-zinc-100">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Faturamento dos últimos 7 dias</h2>
              <p className="text-xs text-zinc-500">
                Receita diária estimada com base nos serviços da unidade
              </p>
            </div>
            
          </div>

          <div className="mt-5">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-zinc-500">Faturamento realizado nos últimos 7 dias</p>
                <p className="mt-1 font-mono text-xl font-semibold text-zinc-900 tabular-nums">
                  {formatCurrencyBRL(weeklyRevenueTotal)}
                </p>
              </div>
              <p className="text-xs text-zinc-500">
                {weeklyRevenue.reduce((total, day) => total + day.count, 0)} atendimentos concluídos
              </p>
            </div>
            <div className="grid h-40 grid-cols-7 items-end gap-2 border-b border-zinc-200 px-1">
              {weeklyRevenue.map((day) => {
                const barHeight = day.amount > 0
                  ? Math.max(5, Math.round((day.amount / weeklyRevenueMax) * 100))
                  : 0;
                return (
                  <div key={day.date} className="flex h-full min-w-0 flex-col items-center justify-end gap-2" title={`${day.date.split('-').reverse().join('/')} · ${formatCurrencyBRL(day.amount)} · ${day.count} atendimentos concluídos`}>
                    <span className="hidden text-[10px] font-medium text-zinc-500 sm:block">
                      {day.amount > 0 ? formatCurrencyBRL(day.amount) : '—'}
                    </span>
                    <div className="flex min-h-0 w-full flex-1 items-end justify-center">
                      <div
                        className="w-full max-w-10 rounded-t-md bg-zinc-800 transition-all"
                        style={{ height: `${barHeight}%`, minHeight: day.amount > 0 ? '4px' : '0' }}
                      />
                    </div>
                    <span className="pb-2 text-[10px] font-medium capitalize text-zinc-500">
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
            {weeklyRevenueTotal === 0 && (
              <p className="mt-3 text-center text-xs text-zinc-500">
                Ainda não há atendimentos concluídos neste período.
              </p>
            )}
          </div>
        </div>

        {/* Resumo financeiro */}
        <div className="lg:col-span-4 rounded-lg border border-zinc-200 bg-white p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100">
              <h2 className="text-base font-semibold text-zinc-900">Resumo financeiro</h2>
              <Wallet className="h-4 w-4 text-zinc-400" />
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <p className="text-xs text-zinc-500">Saldo atual em caixa</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
                  {permissions.canManageCash ? formatCurrencyBRL(totalCashBalance) : 'Acesso restrito'}
                </p>
              </div>

              <div className="space-y-2.5 border-t border-zinc-100 pt-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Entradas lançadas hoje</span>
                  <span className="font-mono font-medium text-emerald-700 tabular-nums">
                    {permissions.canManageCash ? formatCurrencyBRL(cashInToday) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Saídas lançadas hoje</span>
                  <span className="font-mono font-medium text-red-700 tabular-nums">
                    {permissions.canManageCash ? formatCurrencyBRL(cashOutToday) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600">Aguardando conferência</span>
                  <span className="font-mono font-medium text-amber-700 tabular-nums">
                    {
                      appointments.filter(
                        (a) => a.status === 'concluido' && !a.cashRecorded
                      ).length
                    }{' '}
                    atend.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveSection('cash')}
            className="mt-6 flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100"
          >
            <span>Abrir movimentações do caixa</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Próximos atendimentos + Desempenho dos profissionais */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Próximos atendimentos */}
        <div className="lg:col-span-7 rounded-lg border border-zinc-200 bg-white">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Próximos atendimentos</h2>
              <p className="text-xs text-zinc-500">Horários confirmados e em andamento hoje</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('schedule')}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-900 whitespace-nowrap"
            >
              Ver agenda completa
            </button>
          </div>

          {upcomingToday.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              Não há próximos atendimentos pendentes para hoje.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {upcomingToday.slice(0, 6).map((apt) => {
                const prof = team.find((m) => m.id === apt.professionalId);
                return (
                  <div
                    key={apt.id}
                    className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-50/70 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex flex-col items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 shrink-0">
                        <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                          {apt.startTime}
                        </span>
                        <span className="text-[10px] text-zinc-500 tabular-nums">
                          {formatDuration(apt.durationMinutes)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-zinc-900 truncate">
                          {apt.clientName}
                        </p>
                        <p className="mt-0.5 text-xs text-zinc-500 truncate">
                          <span className="inline-flex items-center gap-1">
                            <Scissors className="h-3 w-3 text-zinc-400" />
                            {apt.serviceName}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span>{prof?.name ?? 'Profissional'}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-14 sm:pl-0">
                      <span className="text-xs font-medium text-zinc-600 flex items-center gap-1">
                        {apt.status === 'em_atendimento' ? (
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        {APPOINTMENT_STATUS_LABELS[apt.status]}
                      </span>
                      <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                        {formatCurrencyBRL(apt.price)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desempenho dos profissionais */}
        <div className="lg:col-span-5 rounded-lg border border-zinc-200 bg-white">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Desempenho da equipe</h2>
              <p className="text-xs text-zinc-500">Produção diária por profissional</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('reports')}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-900 whitespace-nowrap"
            >
              Relatórios
            </button>
          </div>

          <div className="divide-y divide-zinc-100">
            {professionalStats.map(({ member, totalCount, completedCount, revenue, commission }) => (
              <div key={member.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={member.avatarUrl} name={member.name} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900 truncate">{member.name}</p>
                    <p className="text-xs text-zinc-500 tabular-nums">
                      {completedCount}/{totalCount} concluídos
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                    {formatCurrencyBRL(revenue)}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    Comissão {formatCurrencyBRL(commission)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <NewAppointmentModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        defaultDate={TODAY_ISO}
      />
    </div>
  );
}
