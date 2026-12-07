import { ArrowRight, CalendarPlus, CheckCircle2, Clock, Scissors, TrendingUp, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { TODAY_ISO, WEEKLY_REVENUE_SERIES } from '../data/demoData';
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
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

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

  const maxChartRevenue = Math.max(...WEEKLY_REVENUE_SERIES.map((d) => d.revenue), 1);

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Visão geral
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Resumo operacional de hoje · Segunda-feira, 07 de dezembro de 2026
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
              <h2 className="text-base font-semibold text-zinc-900">Faturamento da semana</h2>
              <p className="text-xs text-zinc-500">
                Receita diária estimada com base nos serviços da unidade
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 tabular-nums">
              <TrendingUp className="h-3.5 w-3.5" />
              <span>Total 7 dias: {formatCurrencyBRL(7760)}</span>
            </div>
          </div>

          <div className="mt-6">
            <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-52 pt-4">
              {WEEKLY_REVENUE_SERIES.map((point) => {
                const heightPct = Math.max(10, Math.round((point.revenue / maxChartRevenue) * 100));
                const isToday = point.label === 'Hoje';
                const isHovered = hoveredDay === point.label;
                return (
                  <div
                    key={point.label}
                    onMouseEnter={() => setHoveredDay(point.label)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="flex flex-col items-center h-full justify-end group cursor-default"
                  >
                    <div className="mb-2 text-[11px] font-mono text-zinc-500 tabular-nums opacity-90 sm:opacity-100">
                      {isHovered || isToday ? formatCurrencyBRL(point.revenue) : ''}
                    </div>
                    <div className="w-full flex items-end justify-center flex-1">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[44px] rounded-t-md transition-colors ${
                          isToday
                            ? 'bg-amber-600'
                            : isHovered
                              ? 'bg-zinc-900'
                              : 'bg-zinc-800/85'
                        }`}
                      />
                    </div>
                    <div className="mt-2.5 text-center">
                      <p
                        className={`text-xs font-medium ${
                          isToday ? 'text-amber-700 font-semibold' : 'text-zinc-600'
                        }`}
                      >
                        {point.label}
                      </p>
                      <p className="text-[11px] text-zinc-400 tabular-nums">
                        {point.appointments} atend.
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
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
