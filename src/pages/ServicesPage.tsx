import React, { useMemo, useState } from 'react';
import { ImagePlus, Pencil, Plus, Scissors, X } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { useApp } from '../context/AppContext';
import { ServiceItem } from '../types/domain';
import { formatCurrencyBRL, formatDuration } from '../utils/formatters';
import { EmptyState } from '../components/ui/StateViews';
import { Modal } from '../components/ui/Modal';

export function ServicesPage() {
  const { services, team, saveService, toggleServiceActive, currentUser, permissions } = useApp();

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('65');
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [commissionPercent, setCommissionPercent] = useState('50');
  const [active, setActive] = useState(true);
  const [professionalIds, setProfessionalIds] = useState<string[]>([]);
  const [imageUrl, setImageUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [imageError, setImageError] = useState('');

  const barbers = useMemo(
    () => team.filter((m) => m.role !== 'recepcionista' && m.role !== 'gerente'),
    [team]
  );

  const filteredServices = useMemo(() => {
    if (statusFilter === 'active') return services.filter((s) => s.active);
    if (statusFilter === 'inactive') return services.filter((s) => !s.active);
    return services;
  }, [services, statusFilter]);

  const openModal = (item?: ServiceItem) => {
    if (item) {
      setEditing(item);
      setName(item.name);
      setDescription(item.description);
      setPrice(String(item.price));
      setDurationMinutes(String(item.durationMinutes));
      setCommissionPercent(String(item.defaultCommissionPercent));
      setActive(item.active);
      setProfessionalIds(item.professionalIds);
      setImageUrl(item.imageUrl ?? '');
      setImagePreview(item.imageUrl ?? '');
      setImageFile(null);
      setImageError('');
    } else {
      setEditing(null);
      setName('');
      setDescription('');
      setPrice('60');
      setDurationMinutes('30');
      setCommissionPercent('50');
      setActive(true);
      setProfessionalIds(barbers.map((b) => b.id));
      setImageUrl('');
      setImagePreview('');
      setImageFile(null);
      setImageError('');
    }
    setModalOpen(true);
  };

  const toggleProf = (profId: string) => {
    setProfessionalIds((prev) =>
      prev.includes(profId) ? prev.filter((id) => id !== profId) : [...prev, profId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      let savedImageUrl = imageUrl;
      if (imageFile) {
        if (!supabase) throw new Error('Conexão com o armazenamento indisponível.');
        const extension = imageFile.type === 'image/png' ? 'png' : imageFile.type === 'image/webp' ? 'webp' : 'jpg';
        const path = `${currentUser.companyId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from('service-photos').upload(path, imageFile, { contentType: imageFile.type, upsert: false });
        if (uploadError) throw uploadError;
        savedImageUrl = supabase.storage.from('service-photos').getPublicUrl(path).data.publicUrl;
      }
      await saveService({
      id: editing?.id ?? `srv_${Date.now()}`,
      companyId: currentUser.companyId,
      name: name.trim(),
      description: description.trim(),
      price: Math.max(0, Number(price) || 0),
      durationMinutes: Math.max(15, Number(durationMinutes) || 30),
      defaultCommissionPercent: Math.min(100, Math.max(0, Number(commissionPercent) || 0)),
      professionalIds,
      active,
      imageUrl: savedImageUrl,
      });
      setModalOpen(false);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'Não foi possível salvar a foto do serviço.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Serviços
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Catálogo de serviços, duração na agenda, preços e comissão padrão por serviço.
          </p>
        </div>

        {permissions.canManageServices ? (
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Novo serviço
          </button>
        ) : null}
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3.5">
        <div className="inline-flex items-center rounded-lg bg-zinc-100 p-1">
          {(
            [
              { id: 'all', label: `Todos (${services.length})` },
              { id: 'active', label: `Ativos (${services.filter((s) => s.active).length})` },
              { id: 'inactive', label: `Inativos (${services.filter((s) => !s.active).length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!permissions.canManageServices ? (
          <p className="text-xs text-zinc-500">Visualização em modo leitura para o perfil atual</p>
        ) : null}
      </div>

      {filteredServices.length === 0 ? (
        <EmptyState
          icon={<Scissors className="h-5 w-5" />}
          title="Nenhum serviço nesta seleção"
          description="Altere o filtro ou cadastre um novo serviço para disponibilizar na agenda."
          actionLabel={permissions.canManageServices ? 'Novo serviço' : undefined}
          onAction={permissions.canManageServices ? () => openModal() : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredServices.map((service) => (
            <div
              key={service.id}
              className={`flex flex-col justify-between rounded-lg border bg-white p-5 transition-colors ${
                service.active ? 'border-zinc-200' : 'border-zinc-200 bg-zinc-50/70 opacity-80'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-zinc-900">{service.name}</h2>
                    <p className="mt-1 text-xs text-zinc-500">
                      {service.active ? 'Ativo na agenda' : 'Inativo'} ·{' '}
                      {service.professionalIds.length} profissionais habilitados
                    </p>
                  </div>
                  <span className="font-mono text-base font-semibold text-zinc-900 tabular-nums shrink-0">
                    {formatCurrencyBRL(service.price)}
                  </span>
                </div>

                <p className="mt-3 text-sm text-zinc-600 line-clamp-2">
                  {service.description || 'Sem descrição informada.'}
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-zinc-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-zinc-600 tabular-nums">
                  <span>{formatDuration(service.durationMinutes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Comissão {service.defaultCommissionPercent}%</span>
                </div>

                {permissions.canManageServices ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => { void toggleServiceActive(service.id).catch(() => undefined); }}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      {service.active ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(service)}
                      aria-label={`Editar ${service.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar serviço' : 'Novo serviço'}
        subtitle="Configure preço, duração na agenda e percentual de comissão padrão."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Nome do serviço
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Ex.: Corte Clássico ou Degradê"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Descrição</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Detalhes do atendimento incluído no serviço..."
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Foto do serviço</label>
            {imagePreview ? (
              <div className="relative w-full max-w-xs overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
                <img src={imagePreview} alt="Prévia da foto do serviço" className="h-40 w-full object-cover" />
                <button type="button" onClick={() => { setImageUrl(''); setImageFile(null); setImagePreview(''); }} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/95 px-2 py-1 text-xs font-medium text-zinc-700 shadow-sm">
                  <X className="h-3.5 w-3.5" /> Remover foto
                </button>
              </div>
            ) : (
              <label className="flex min-h-28 max-w-xs cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-5 text-center text-sm text-zinc-600 hover:bg-zinc-100">
                <ImagePlus className="h-6 w-6 text-zinc-400" />
                <span className="font-medium">Adicionar foto</span>
                <span className="text-xs text-zinc-400">JPG, PNG ou WEBP · até 5 MB</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024) { setImageError('A foto deve ter no máximo 5 MB.'); e.currentTarget.value = ''; return; }
                  setImageError('');
                  setImageFile(file);
                  setImageUrl('');
                  setImagePreview(URL.createObjectURL(file));
                }} />
              </label>
            )}
            {imageError && <p role="alert" className="mt-2 text-xs text-red-600">{imageError}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Preço (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Duração (min)
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              >
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">60 min</option>
                <option value="75">75 min</option>
                <option value="90">90 min</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Comissão deste serviço (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={commissionPercent}
                onChange={(e) => setCommissionPercent(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
              />
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">Percentual do valor do serviço destinado ao profissional. Quando definido aqui, substitui a comissão padrão dele para este serviço.</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Profissionais vinculados
            </label>
            <div className="flex flex-wrap gap-2">
              {barbers.map((b) => {
                const selected = professionalIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => toggleProf(b.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
            />
            <span>Serviço ativo para agendamentos</span>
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
              Salvar serviço
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
