import React, { useMemo, useState } from 'react';
import { Phone, Plus, Search, UserPlus, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Client } from '../types/domain';
import { APPOINTMENT_STATUS_LABELS, formatCurrencyBRL, formatDateBR } from '../utils/formatters';
import { EmptyState } from '../components/ui/StateViews';
import { Modal } from '../components/ui/Modal';
import { SlideOver } from '../components/ui/SlideOver';

export function ClientsPage() {
  const { clients, team, saveClient, currentUser } = useApp();

  const [query, setQuery] = useState('');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [preferredProfessionalId, setPreferredProfessionalId] = useState('');
  const [notes, setNotes] = useState('');

  const barbers = useMemo(
    () => team.filter((m) => m.active && m.serviceIds.length > 0),
    [team]
  );

  const filteredClients = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.notes ?? '').toLowerCase().includes(q)
    );
  }, [clients, query]);

  const openNewClientModal = () => {
    setName('');
    setPhone('');
    setEmail('');
    setPreferredProfessionalId(barbers[0]?.id ?? '');
    setNotes('');
    setModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;

    const created: Client = {
      id: `cli_${Date.now()}`,
      companyId: currentUser.companyId,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      preferredProfessionalId: preferredProfessionalId || undefined,
      totalVisits: 0,
      notes: notes.trim(),
      history: [],
    };
    try {
      const saved = await saveClient(created);
      setModalOpen(false);
      setSelectedClient(saved);
    } catch {
      // O contexto exibe o erro de persistência na área principal.
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Clientes
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Base de clientes da barbearia, preferências e histórico de atendimentos.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewClientModal}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          <UserPlus className="h-4 w-4" />
          Novo cliente
        </button>
      </div>

      {/* Pesquisa */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-zinc-200 bg-white p-3.5">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome, telefone ou observação..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 pl-9 pr-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:bg-white focus:outline-none"
          />
        </div>
        <p className="text-xs text-zinc-500 tabular-nums">
          {filteredClients.length} {filteredClients.length === 1 ? 'cliente' : 'clientes'}
        </p>
      </div>

      {/* Tabela / Lista */}
      {filteredClients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="Nenhum cliente encontrado"
          description={
            query
              ? 'Nenhum cliente corresponde aos termos buscados. Limpe o filtro ou cadastre um novo cliente.'
              : 'Cadastre o primeiro cliente da unidade para acompanhar histórico e preferências.'
          }
          actionLabel="Cadastrar cliente"
          onAction={openNewClientModal}
        />
      ) : (
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Telefone</th>
                  <th className="py-3 px-4">Profissional preferido</th>
                  <th className="py-3 px-4">Último atendimento</th>
                  <th className="py-3 px-4 text-right">Visitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filteredClients.map((client) => {
                  const preferredProf = team.find((m) => m.id === client.preferredProfessionalId);
                  return (
                    <tr
                      key={client.id}
                      onClick={() => setSelectedClient(client)}
                      className="cursor-pointer transition-colors hover:bg-zinc-50"
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-zinc-900">{client.name}</p>
                        {client.notes ? (
                          <p className="mt-0.5 text-xs text-zinc-500 line-clamp-1 max-w-xs">
                            {client.notes}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-700 tabular-nums whitespace-nowrap">
                        {client.phone}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-zinc-700 whitespace-nowrap">
                        {preferredProf?.name ?? 'Sem preferência'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-zinc-600 tabular-nums whitespace-nowrap">
                        {client.lastVisitDate ? formatDateBR(client.lastVisitDate) : 'Sem registro'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                        {client.totalVisits}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Novo Cliente */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Novo cliente"
        subtitle="Cadastre os dados básicos e observações de atendimento."
      >
        <form onSubmit={handleSaveClient} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Nome completo</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Ex.: João Pedro Oliveira"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Telefone / WhatsApp</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                E-mail (opcional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@email.com"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Profissional preferido
            </label>
            <select
              value={preferredProfessionalId}
              onChange={(e) => setPreferredProfessionalId(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            >
              <option value="">Sem preferência definida</option>
              {barbers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Observações</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Estilo de corte, alergias, preferências de horário..."
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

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
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
            >
              <Plus className="h-4 w-4" />
              Salvar cliente
            </button>
          </div>
        </form>
      </Modal>

      {/* Detalhes e Histórico do Cliente */}
      <SlideOver
        open={Boolean(selectedClient)}
        onClose={() => setSelectedClient(null)}
        title={selectedClient?.name ?? 'Cliente'}
        subtitle="Ficha do cliente e histórico de atendimentos"
      >
        {selectedClient ? (
          <div className="space-y-6">
            <div className="space-y-2 border-b border-zinc-200 pb-4">
              <div className="flex items-center gap-2 text-sm text-zinc-700 tabular-nums">
                <Phone className="h-4 w-4 text-zinc-400" />
                <span>{selectedClient.phone}</span>
              </div>
              {selectedClient.email ? (
                <p className="text-xs text-zinc-500">{selectedClient.email}</p>
              ) : null}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-[11px] text-zinc-500">Último atendimento</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                    {selectedClient.lastVisitDate
                      ? formatDateBR(selectedClient.lastVisitDate)
                      : 'Sem registro'}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-[11px] text-zinc-500">Total de visitas</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                    {selectedClient.totalVisits} atendimentos
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-b border-zinc-200 pb-4">
              <p className="text-xs font-medium text-zinc-500">Profissional preferido</p>
              <p className="text-sm font-medium text-zinc-900">
                {team.find((m) => m.id === selectedClient.preferredProfessionalId)?.name ??
                  'Sem preferência'}
              </p>
            </div>

            <div className="space-y-1.5 border-b border-zinc-200 pb-4">
              <p className="text-xs font-medium text-zinc-500">Observações</p>
              <p className="text-sm text-zinc-700">
                {selectedClient.notes || 'Nenhuma observação cadastrada.'}
              </p>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-zinc-500">Histórico de atendimentos</p>
              {selectedClient.history.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum atendimento registrado ainda.</p>
              ) : (
                <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                  {selectedClient.history.map((visit) => (
                    <div key={visit.id} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate">
                          {visit.serviceName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 truncate">
                          {formatDateBR(visit.date)} · {visit.professionalName} ·{' '}
                          {APPOINTMENT_STATUS_LABELS[visit.status]}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums shrink-0">
                        {formatCurrencyBRL(visit.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SlideOver>
    </div>
  );
}
