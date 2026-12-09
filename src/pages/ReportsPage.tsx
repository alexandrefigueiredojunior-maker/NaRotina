import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyBRL, ROLE_LABELS } from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';

function localDateISO(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ReportsPage() {
  const { appointments, team, services, clients, cashEntries, commissionEntries, commissionPayouts, permissions, currentUser } = useApp();
  const today = localDateISO(new Date());
  const initialFrom = localDateISO(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));
  const [startDate, setStartDate] = useState(initialFrom);
  const [endDate, setEndDate] = useState(today);
  const [professionalId, setProfessionalId] = useState('all');

  const inPeriod = (date: string) => date >= startDate && date <= endDate;
  const periodAppointments = useMemo(
    () => appointments.filter((apt) => inPeriod(apt.date)),
    [appointments, startDate, endDate]
  );
  const completedAppointments = useMemo(
    () => periodAppointments.filter((apt) => apt.status === 'concluido'),
    [periodAppointments]
  );
  const selectedAppointments = useMemo(
    () => completedAppointments.filter((apt) => professionalId === 'all' || apt.professionalId === professionalId),
    [completedAppointments, professionalId]
  );
  const appointmentIds = useMemo(() => new Set(selectedAppointments.map((apt) => apt.id)), [selectedAppointments]);

  // Financeiro é consolidado da unidade: recebimentos e despesas vêm exclusivamente do livro-caixa.
  // Pagamentos de comissão já geram uma saída no caixa e não são somados novamente.
  const periodCashEntries = useMemo(
    () => cashEntries.filter((entry) => inPeriod(entry.occurredAt.slice(0, 10))),
    [cashEntries, startDate, endDate]
  );
  const totalReceived = periodCashEntries
    .filter((entry) => entry.type === 'entrada')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const totalExpenses = periodCashEntries
    .filter((entry) => entry.type === 'saida')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const netResult = totalReceived - totalExpenses;

  const totalRevenue = selectedAppointments.reduce((sum, apt) => sum + apt.price, 0);
  const averageTicket = selectedAppointments.length ? totalRevenue / selectedAppointments.length : 0;
  const selectedCommissions = commissionEntries.filter((entry) =>
    inPeriod(entry.appointmentDate) && (professionalId === 'all' || entry.professionalId === professionalId)
  );
  const commissionsGenerated = selectedCommissions.reduce((sum, entry) => sum + entry.amount, 0);
  const selectedPayouts = commissionPayouts.filter((payout) =>\n    inPeriod(payout.paidAt.slice(0, 10)) && (professionalId === 'all' || payout.professionalId === professionalId)\n  );\n  const commissionsPaid = selectedPayouts.reduce((sum, payout) => sum + payout.amount, 0);
  const cancellations = periodAppointments.filter((apt) => apt.status === 'cancelado').length;
  const noShows = periodAppointments.filter((apt) => apt.status === 'falta').length;

  const byProfessional = useMemo(() => {
    return team
      .filter((member) => professionalId === 'all' || member.id === professionalId)
      .map((member) => {
        const list = selectedAppointments.filter((apt) => apt.professionalId === member.id);
        const revenue = list.reduce((sum, apt) => sum + apt.price, 0);
        const commissions = selectedCommissions
          .filter((entry) => entry.professionalId === member.id)
          .reduce((sum, entry) => sum + entry.amount, 0);
        const paid = selectedCommissions
          .filter((entry) => entry.professionalId === member.id)
          .reduce((sum, entry) => sum + entry.paidAmount, 0);
        return { member, count: list.length, revenue, commissions, paid };
      })
      .filter((row) => row.count > 0 || row.commissions > 0)
      .sort((a, b) => b.revenue - a.revenue);
  }, [team, selectedAppointments, selectedCommissions, professionalId]);

  const topServices = useMemo(() => {
    return services
      .map((service) => {
        const list = selectedAppointments.filter((apt) => apt.serviceId === service.id);
        return { service, count: list.length, revenue: list.reduce((sum, apt) => sum + apt.price, 0) };
      })
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [services, selectedAppointments]);
  const maxServiceCount = Math.max(...topServices.map((row) => row.count), 1);

  const newClientsCount = clients.filter((client) => client.totalVisits <= 1).length;
  const returningClientsCount = clients.filter((client) => client.totalVisits > 1).length;

  if (!permissions.canViewReports) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">Relatórios</h1>
          <p className="mt-1 text-sm text-zinc-500">Indicadores de desempenho e financeiro da unidade.</p>
        </div>
        <div className="max-w-2xl rounded-lg border border-zinc-200 bg-white p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600"><Lock className="h-5 w-5" /></div>
          <h2 className="text-base font-semibold text-zinc-900">Relatórios gerenciais restritos</h2>
          <p className="mt-2 text-sm text-zinc-600">O perfil atual ({ROLE_LABELS[currentUser.role]}) não possui acesso aos relatórios gerenciais consolidados.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">Relatórios financeiros</h1>
          <p className="mt-1 text-sm text-zinc-500">Produção, dinheiro recebido, despesas e comissões.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-3">
          <label className="text-xs text-zinc-500">De <input aria-label="Data inicial" type="date" value={startDate} max={endDate} onChange={(event) => setStartDate(event.target.value)} className="ml-1 rounded-md border border-zinc-200 px-2 py-1.5 text-sm text-zinc-800" /></label>
          <label className="text-xs text-zinc-500">Até <input aria-label="Data final" type="date" value={endDate} min={startDate} max={today} onChange={(event) => setEndDate(event.target.value)} className="ml-1 rounded-md border border-zinc-200 px-2 py-1.5 text-sm text-zinc-800" /></label>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-zinc-500">Período: {startDate.split('-').reverse().join('/')} até {endDate.split('-').reverse().join('/')}</p>
        <select value={professionalId} onChange={(event) => setProfessionalId(event.target.value)} className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-800 sm:w-64">
          <option value="all">Todos os profissionais</option>
          {team.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Faturamento dos serviços concluídos</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">{formatCurrencyBRL(totalRevenue)}</p>
          <p className="mt-1 text-xs text-zinc-500">{selectedAppointments.length} atendimentos concluídos</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Ticket médio</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">{formatCurrencyBRL(averageTicket)}</p>
          <p className="mt-1 text-xs text-zinc-500">Por atendimento concluído</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Recebimentos no caixa</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">{formatCurrencyBRL(totalReceived)}</p>
          <p className="mt-1 text-xs text-zinc-500">Entradas efetivamente registradas</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Despesas no caixa</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-red-700 tabular-nums">{formatCurrencyBRL(totalExpenses)}</p>
          <p className="mt-1 text-xs text-zinc-500">Inclui comissões já pagas</p>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Resultado de caixa</p>
          <p className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${netResult >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrencyBRL(netResult)}</p>
          <p className="mt-1 text-xs text-zinc-500">Recebimentos menos despesas registradas</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Comissões geradas</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">{formatCurrencyBRL(commissionsGenerated)}</p>
          <p className="mt-1 text-xs text-zinc-500">Custo reconhecido dos atendimentos</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          <p className="text-xs font-medium text-zinc-500">Comissões pagas</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">{formatCurrencyBRL(commissionsPaid)}</p>
          <p className="mt-1 text-xs text-zinc-500">Já incluídas nas despesas do caixa</p>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-5"><p className="text-xs font-medium text-zinc-500">Cancelamentos</p><p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">{cancellations}</p></div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5"><p className="text-xs font-medium text-zinc-500">Faltas</p><p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">{noShows}</p></div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5"><p className="text-xs font-medium text-zinc-500">Clientes cadastrados</p><p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">{newClientsCount + returningClientsCount}</p><p className="mt-1 text-xs text-zinc-500">{newClientsCount} novos · {returningClientsCount} recorrentes</p></div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white lg:col-span-7">
          <div className="border-b border-zinc-200 px-5 py-4"><h2 className="text-base font-semibold text-zinc-900">Resultado por profissional</h2><p className="text-xs text-zinc-500">Atendimentos concluídos e comissões geradas no período</p></div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead><tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-medium text-zinc-500"><th className="px-4 py-3">Profissional</th><th className="px-4 py-3 text-right">Atendimentos</th><th className="px-4 py-3 text-right">Faturamento</th><th className="px-4 py-3 text-right">Comissão gerada</th><th className="px-4 py-3 text-right">Paga</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {byProfessional.map(({ member, count, revenue, commissions, paid }) => <tr key={member.id}>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-3"><Avatar src={member.avatarUrl} name={member.name} size="xs" /><span className="font-medium text-zinc-900">{member.name}</span></div></td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">{count}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrencyBRL(revenue)}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">{formatCurrencyBRL(commissions)}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">{formatCurrencyBRL(paid)}</td>
                </tr>)}
                {!byProfessional.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">Nenhum atendimento concluído ou comissão no período.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-5">
          <div className="border-b border-zinc-100 pb-4"><h2 className="text-base font-semibold text-zinc-900">Serviços mais realizados</h2><p className="text-xs text-zinc-500">Por quantidade de atendimentos concluídos</p></div>
          <div className="mt-4 space-y-4">
            {topServices.map(({ service, count, revenue }) => <div key={service.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs"><span className="truncate font-medium text-zinc-900">{service.name}</span><span className="shrink-0 font-mono text-zinc-600 tabular-nums">{count}x · {formatCurrencyBRL(revenue)}</span></div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100"><div style={{ width: `${Math.round(count / maxServiceCount * 100)}%` }} className="h-full rounded-full bg-zinc-900" /></div>
            </div>)}
            {!topServices.length && <p className="text-sm text-zinc-500">Nenhum serviço concluído no período.</p>}
          </div>
        </div>
      </section>
      <p className="text-xs leading-relaxed text-zinc-500">Atenção: faturamento considera serviços concluídos, enquanto recebimentos e despesas consideram somente movimentações registradas no caixa. O resultado de caixa não é lucro contábil. Os indicadores financeiros são consolidados da unidade; o filtro de profissional afeta produção e comissões.</p>
    </div>
  );
}
