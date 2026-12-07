import React, { useMemo, useState } from 'react';
import { Clock, Pencil, Phone, Plus, UserRound } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AccessRole, TeamMember } from '../types/domain';
import { ROLE_LABELS } from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';

export function TeamPage() {
  const { team, services, saveTeamMember, toggleTeamMemberActive, currentUser, permissions } =
    useApp();

  const [roleFilter, setRoleFilter] = useState<'all' | AccessRole>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AccessRole>('profissional');
  const [commission, setCommission] = useState('50');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [workStart, setWorkStart] = useState('09:00');
  const [workEnd, setWorkEnd] = useState('20:00');
  const [active, setActive] = useState(true);

  const filteredTeam = useMemo(() => {
    if (roleFilter === 'all') return team;
    return team.filter((m) => m.role === roleFilter);
  }, [team, roleFilter]);

  const openModal = (member?: TeamMember) => {
    if (member) {
      setEditing(member);
      setName(member.name);
      setPhone(member.phone);
      setEmail(member.email);
      setRole(member.role);
      setCommission(String(member.defaultCommissionPercent));
      setServiceIds(member.serviceIds);
      const firstActiveDay = member.workSchedule.find((d) => d.active);
      setWorkStart(firstActiveDay?.startTime ?? '09:00');
      setWorkEnd(firstActiveDay?.endTime ?? '20:00');
      setActive(member.active);
    } else {
      setEditing(null);
      setName('');
      setPhone('');
      setEmail('');
      setRole('profissional');
      setCommission('50');
      setServiceIds(services.filter((s) => s.active).map((s) => s.id));
      setWorkStart('09:00');
      setWorkEnd('20:00');
      setActive(true);
    }
    setModalOpen(true);
  };

  const toggleService = (serviceId: string) => {
    setServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const baseSchedule = editing?.workSchedule ?? [
      { dayIndex: 1, label: 'Segunda-feira', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 2, label: 'Terça-feira', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 3, label: 'Quarta-feira', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 4, label: 'Quinta-feira', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 5, label: 'Sexta-feira', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 6, label: 'Sábado', active: true, startTime: workStart, endTime: workEnd },
      { dayIndex: 0, label: 'Domingo', active: false, startTime: workStart, endTime: workEnd },
    ];

    saveTeamMember({
      id: editing?.id ?? `pro_${Date.now()}`,
      companyId: currentUser.companyId,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      avatarUrl: editing?.avatarUrl ?? '',
      role,
      defaultCommissionPercent: Math.min(100, Math.max(0, Number(commission) || 0)),
      serviceIds: role === 'recepcionista' || role === 'gerente' ? [] : serviceIds,
      workSchedule: baseSchedule.map((d) => ({
        ...d,
        startTime: d.active ? workStart : d.startTime,
        endTime: d.active ? workEnd : d.endTime,
      })),
      active,
      colorToken: editing?.colorToken ?? '#18181B',
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Equipe
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Profissionais, níveis de acesso, serviços habilitados, comissões e horários de trabalho.
          </p>
        </div>

        {permissions.canManageTeam ? (
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Adicionar membro
          </button>
        ) : null}
      </div>

      {/* Filtro por nível de acesso */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'proprietario', label: 'Proprietário' },
              { id: 'gerente', label: 'Gerente' },
              { id: 'recepcionista', label: 'Recepcionista' },
              { id: 'profissional', label: 'Profissional' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                roleFilter === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-zinc-500 tabular-nums">
          {filteredTeam.length} {filteredTeam.length === 1 ? 'integrante' : 'integrantes'}
        </p>
      </div>

      {/* Lista de membros */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filteredTeam.map((member) => {
          const memberServices = services.filter((s) => member.serviceIds.includes(s.id));
          const activeDays = member.workSchedule.filter((d) => d.active);
          const sampleSchedule = activeDays[0]
            ? `${activeDays[0].startTime} – ${activeDays[0].endTime}`
            : 'Não definido';

          return (
            <div
              key={member.id}
              className={`rounded-lg border bg-white p-5 ${
                member.active ? 'border-zinc-200' : 'border-zinc-200 bg-zinc-50/70 opacity-80'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Avatar src={member.avatarUrl} name={member.name} size="lg" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-zinc-900 truncate">
                        {member.name}
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {ROLE_LABELS[member.role]} · {member.active ? 'Ativo' : 'Inativo'}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-zinc-600 tabular-nums">
                      <Phone className="h-3 w-3 text-zinc-400" />
                      {member.phone}
                    </p>
                  </div>
                </div>

                {permissions.canManageTeam ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleTeamMemberActive(member.id)}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      {member.active ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(member)}
                      aria-label={`Editar ${member.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-100 pt-4 text-xs">
                <div>
                  <p className="text-zinc-500">Comissão padrão</p>
                  <p className="mt-0.5 font-mono font-semibold text-zinc-900 tabular-nums">
                    {member.defaultCommissionPercent}%
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Horário de trabalho</p>
                  <p className="mt-0.5 flex items-center gap-1 font-mono font-medium text-zinc-900 tabular-nums">
                    <Clock className="h-3 w-3 text-zinc-400" />
                    {sampleSchedule} ({activeDays.length}d/sem)
                  </p>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-zinc-100">
                <p className="text-xs text-zinc-500">Serviços realizados</p>
                <p className="mt-1 text-xs text-zinc-700">
                  {memberServices.length > 0
                    ? memberServices.map((s) => s.name).join(' · ')
                    : 'Perfil administrativo/recepção sem atendimentos na agenda'}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {filteredTeam.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center">
          <UserRound className="mx-auto h-6 w-6 text-zinc-400" />
          <p className="mt-2 text-sm font-medium text-zinc-900">
            Nenhum integrante com este nível de acesso
          </p>
        </div>
      ) : null}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar membro da equipe' : 'Novo membro da equipe'}
        subtitle="Defina nível de acesso, comissão padrão, horários e serviços vinculados."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Nome completo</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Telefone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">E-mail</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Nível de acesso
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as AccessRole)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              >
                <option value="proprietario">Proprietário</option>
                <option value="gerente">Gerente</option>
                <option value="recepcionista">Recepcionista</option>
                <option value="profissional">Profissional</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Comissão padrão (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={commission}
                onChange={(e) => setCommission(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Entrada padrão
              </label>
              <input
                type="time"
                value={workStart}
                onChange={(e) => setWorkStart(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Saída padrão
              </label>
              <input
                type="time"
                value={workEnd}
                onChange={(e) => setWorkEnd(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>

          {role === 'profissional' || role === 'proprietario' ? (
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Serviços realizados
              </label>
              <div className="flex flex-wrap gap-2">
                {services.map((s) => {
                  const selected = serviceIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleService(s.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <label className="flex items-center gap-2.5 text-sm text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
            />
            <span>Cadastro ativo</span>
          </label>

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
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
            >
              Salvar membro
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
