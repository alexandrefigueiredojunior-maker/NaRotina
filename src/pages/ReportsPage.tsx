import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyBRL, ROLE_LABELS } from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';

export function ReportsPage() {
  const { appointments, team, services, clients, permissions, currentUser } = useApp();
  const [period, setPeriod] = useState<'today' | '7d' | '30d'>('30d');

  const validAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      if (period === 'today') return apt.date === '2026-12-07';
      if (period === '7d') return apt.date >= '2026-12-01';
      return true;
    });
  }, [appointments, period]);

  const completedOrActive = useMemo(
    () => validAppointments.filter((a) => a.status !== 'cancelado' && a.status !== 'falta'),
    [validAppointments]
  );

  const totalRevenue = completedOrActive.reduce((sum, a) => sum + a.price, 0);
  const averageTicket = completedOrActive.length > 0 ? totalRevenue / completedOrActive.length : 0;
  const totalCommissions = completedOrActive.reduce(
    (sum, a) => sum + a.price * (a.commissionPercent / 100),
    0
  );
  const cancellations = validAppointments.filter((a) => a.status === 'cancelado').length;
  const noShows = validAppointments.filter((a) => a.status === 'falta').length;

  const newClientsCount = clients.filter((c) => c.totalVisits <= 2).length;
  const returningClientsCount = clients.filter((c) => c.totalVisits > 2).length;

  const byProfessional = useMemo(() => {
    return team
      .filter((m) => m.serviceIds.length > 0)
      .map((member) => {
        const list = completedOrActive.filter((a) => a.professionalId === member.id);
        const rev = list.reduce((sum, a) => sum + a.price, 0);
        const comm = list.reduce((sum, a) => sum + a.price * (a.commissionPercent / 100), 0);
        return { member, count: list.length, revenue: rev, commission: comm };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [team, completedOrActive]);

  const topServices = useMemo(() => {
    return services
      .map((srv) => {
        const list = completedOrActive.filter((a) => a.serviceId === srv.id);
        const rev = list.reduce((sum, a) => sum + a.price, 0);
        return { service: srv, count: list.length, revenue: rev };
      })
      .sort((a, b) => b.count - a.count);
  }, [services, completedOrActive]);

  const maxServiceCount = Math.max(...topServices.map((s) => s.count), 1);

  if (!permissions.canViewReports) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Relatórios
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Indicadores de desempenho e faturamento da unidade.
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center max-w-2xl">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-zinc-900">
            Relatórios gerenciais restritos
          </h2>
          <p className="mt-2 text-sm text-zinc-600">
            O perfil atual ({ROLE_LABELS[currentUser.role]}) não possui acesso aos relatórios
            gerenciais consolidados.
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
            Relatórios
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Faturamento por período, produtividade da equipe, serviços e retenção de clientes.
          </p>
        </div>

        <div className="inline-flex items-center rounded-lg bg-zinc-200/70 p-1 self-start">
          {(
            [
              { id: 'today', label: 'Hoje' },
              { id: '7d', label: 'Últimos 7 dias' },
              { id: '30d', label: 'Últimos 30 dias' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                period === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPIs de Relatório */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Faturamento no período</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {completedOrActive.length} atendimentos válidos
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Ticket médio</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(averageTicket)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Valor médio por atendimento</p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Clientes novos x recorrentes</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {newClientsCount} / {returningClientsCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {clients.length > 0
              ? `${Math.round((returningClientsCount / clients.length) * 100)}% de recorrência`
              : 'Sem base'}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Comissões calculadas</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatCurrencyBRL(totalCommissions)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Sobre atendimentos do período</p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Cancelamentos e faltas</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
            {cancellations + noShows}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {cancellations} cancelamentos · {noShows} faltas
          </p>
        </div>
      </section>

      {/* Atendimentos por profissional + Serviços mais realizados */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="border-b border-zinc-200 px-5 py-4">
            <h2 className="text-base font-semibold text-zinc-900">
              Atendimentos e comissões por profissional
            </h2>
            <p className="text-xs text-zinc-500">Volume, faturamento bruto e repasse estimado</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4">Profissional</th>
                  <th className="py-3 px-4 text-right">Atendimentos</th>
                  <th className="py-3 px-4 text-right">Faturamento</th>
                  <th className="py-3 px-4 text-right">Comissão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {byProfessional.map(({ member, count, revenue, commission }) => (
                  <tr key={member.id}>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar src={member.avatarUrl} name={member.name} size="xs" />
                        <span className="font-medium text-zinc-900">{member.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-zinc-700 tabular-nums">
                      {count}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                      {formatCurrencyBRL(revenue)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-zinc-700 tabular-nums">
                      {formatCurrencyBRL(commission)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-zinc-200 bg-white p-5">
          <div className="pb-4 border-b border-zinc-100">
            <h2 className="text-base font-semibold text-zinc-900">Serviços mais realizados</h2>
            <p className="text-xs text-zinc-500">Participação por quantidade de atendimentos</p>
          </div>
          <div className="mt-4 space-y-4">
            {topServices.map(({ service, count, revenue }) => {
              const pct = Math.round((count / maxServiceCount) * 100);
              return (
                <div key={service.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-zinc-900 truncate">{service.name}</span>
                    <span className="font-mono text-zinc-600 tabular-nums shrink-0">
                      {count}x · {formatCurrencyBRL(revenue)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-zinc-900"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
