import React, { useMemo, useState } from 'react';
import { Clock, ImagePlus, Pencil, Phone, Plus, Trash2, UserRound, X } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { useApp } from '../context/AppContext';
import { AccessRole, TeamMember, ProfessionalWorkScheduleDay, WorkScheduleShift, WorkScheduleDay } from '../types/domain';
import { ROLE_LABELS } from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';
import { TeamAccessPanel } from '../components/TeamAccessPanel';

const WEEKDAYS = [
  { dayIndex: 1, label: 'Segunda-feira' },
  { dayIndex: 2, label: 'Terça-feira' },
  { dayIndex: 3, label: 'Quarta-feira' },
  { dayIndex: 4, label: 'Quinta-feira' },
  { dayIndex: 5, label: 'Sexta-feira' },
  { dayIndex: 6, label: 'Sábado' },
  { dayIndex: 0, label: 'Domingo' },
];

function isValidTimeRange(startTime: string, endTime: string): boolean {
  return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(startTime)
    && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(endTime)
    && startTime < endTime;
}

function defaultSchedule(openingHours: WorkScheduleDay[]): ProfessionalWorkScheduleDay[] {
  return WEEKDAYS.map((day) => {
    const opening = openingHours.find((item) => item.dayIndex === day.dayIndex && item.active && isValidTimeRange(item.startTime, item.endTime));
    const shifts = opening ? [{ startTime: opening.startTime, endTime: opening.endTime }] : [];
    return { ...day, active: shifts.length > 0, startTime: shifts[0]?.startTime ?? '', endTime: shifts[0]?.endTime ?? '', shifts };
  });
}

function normalizeSchedule(schedule?: ProfessionalWorkScheduleDay[]): ProfessionalWorkScheduleDay[] {
  return WEEKDAYS.map((day) => {
    const saved = schedule?.find((item) => item.dayIndex === day.dayIndex);
    const shifts = saved?.shifts?.length
      ? saved.shifts.map((shift) => ({ ...shift }))
      : saved?.active && saved.startTime && saved.endTime
        ? [{ startTime: saved.startTime, endTime: saved.endTime }]
        : [];
    return {
      ...day,
      active: shifts.length > 0,
      startTime: shifts[0]?.startTime ?? '',
      endTime: shifts[shifts.length - 1]?.endTime ?? '',
      shifts,
    };
  });
}

export function TeamPage() {
  const { team, services, settings, saveTeamMember, toggleTeamMemberActive, currentUser, permissions } = useApp();
  const [roleFilter, setRoleFilter] = useState<'all' | AccessRole>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [imageError, setImageError] = useState('');
  const [commission, setCommission] = useState('50');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [workSchedule, setWorkSchedule] = useState<ProfessionalWorkScheduleDay[]>(() => defaultSchedule(settings.openingHours));
  const [active, setActive] = useState(true);
  const [scheduleError, setScheduleError] = useState('');

  const configuredOpeningHours = useMemo(
    () => settings.openingHours.filter((day) => day.active && isValidTimeRange(day.startTime, day.endTime)),
    [settings.openingHours]
  );
  const hasConfiguredOpeningHours = configuredOpeningHours.length > 0
    && settings.openingHours.every((day) => !day.active || isValidTimeRange(day.startTime, day.endTime));

  const filteredTeam = useMemo(() => roleFilter === 'all' ? team : team.filter((m) => m.role === roleFilter), [team, roleFilter]);

  const openModal = (member?: TeamMember) => {
    setScheduleError('');
    if (member) {
      setEditing(member);
      setName(member.name);
      setPhone(member.phone);
      setAvatarUrl(member.avatarUrl ?? '');
      setImagePreview(member.avatarUrl ?? '');
      setImageFile(null);
      setImageError('');
      setCommission(String(member.defaultCommissionPercent));
      setServiceIds(member.serviceIds);
      setWorkSchedule(normalizeSchedule(member.workSchedule));
      setActive(member.active);
    } else {
      setEditing(null);
      setName('');
      setPhone('');
      setAvatarUrl('');
      setImagePreview('');
      setImageFile(null);
      setImageError('');
      setCommission('50');
      setServiceIds(services.filter((s) => s.active).map((s) => s.id));
      setWorkSchedule(defaultSchedule(settings.openingHours));
      setActive(true);
    }
    setModalOpen(true);
  };

  const toggleService = (serviceId: string) => {
    setServiceIds((prev) => prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]);
  };

  const updateDay = (dayIndex: number, updater: (day: ProfessionalWorkScheduleDay) => ProfessionalWorkScheduleDay) => {
    setWorkSchedule((prev) => prev.map((day) => day.dayIndex === dayIndex ? updater(day) : day));
    setScheduleError('');
  };

  const toggleDay = (dayIndex: number, enabled: boolean) => updateDay(dayIndex, (day) => {
    const shifts = enabled
      ? (day.shifts.length ? day.shifts : [{ startTime: '09:00', endTime: '18:00' }])
      : [];
    return { ...day, active: enabled, shifts, startTime: shifts[0]?.startTime ?? '', endTime: shifts[shifts.length - 1]?.endTime ?? '' };
  });

  const updateShift = (dayIndex: number, shiftIndex: number, field: keyof WorkScheduleShift, value: string) => updateDay(dayIndex, (day) => {
    const shifts = day.shifts.map((shift, index) => index === shiftIndex ? { ...shift, [field]: value } : shift);
    return { ...day, shifts, active: shifts.length > 0, startTime: shifts[0]?.startTime ?? '', endTime: shifts[shifts.length - 1]?.endTime ?? '' };
  });

  const addShift = (dayIndex: number) => updateDay(dayIndex, (day) => {
    const lastEnd = day.shifts[day.shifts.length - 1]?.endTime ?? '12:00';
    const [hour, minute] = lastEnd.split(':').map(Number);
    const nextStart = Math.min(23 * 60 + 45, hour * 60 + minute + 60);
    const startTime = `${String(Math.floor(nextStart / 60)).padStart(2, '0')}:${String(nextStart % 60).padStart(2, '0')}`;
    const endMinutes = Math.min(24 * 60 - 1, nextStart + 4 * 60);
    const endTime = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
    const shifts = [...day.shifts, { startTime, endTime }];
    return { ...day, active: true, shifts, startTime: shifts[0].startTime, endTime: shifts[shifts.length - 1].endTime };
  });

  const removeShift = (dayIndex: number, shiftIndex: number) => updateDay(dayIndex, (day) => {
    const shifts = day.shifts.filter((_, index) => index !== shiftIndex);
    return { ...day, active: shifts.length > 0, shifts, startTime: shifts[0]?.startTime ?? '', endTime: shifts[shifts.length - 1]?.endTime ?? '' };
  });

  const validateSchedule = () => {
    if (!hasConfiguredOpeningHours) {
      setScheduleError('Configure primeiro os horários de funcionamento da barbearia para cadastrar os horários dos profissionais.');
      return false;
    }

    for (const day of workSchedule) {
      if (!day.shifts.length) continue;
      const opening = configuredOpeningHours.find((item) => item.dayIndex === day.dayIndex);
      if (!opening) {
        setScheduleError(`${day.label}: a barbearia está fechada nesse dia. Remova o turno do profissional ou configure o funcionamento da barbearia.`);
        return false;
      }

      const sorted = [...day.shifts].sort((a, b) => a.startTime.localeCompare(b.startTime));
      for (let index = 0; index < sorted.length; index += 1) {
        const shift = sorted[index];
        if (!isValidTimeRange(shift.startTime, shift.endTime)) {
          setScheduleError(`Confira os horários de ${day.label}: a saída precisa ser posterior à entrada.`);
          return false;
        }
        if (shift.startTime < opening.startTime || shift.endTime > opening.endTime) {
          setScheduleError(`O turno ${shift.startTime}–${shift.endTime} de ${day.label} está fora do funcionamento da barbearia (${opening.startTime}–${opening.endTime}). Ajuste para continuar.`);
          return false;
        }
        if (index > 0 && sorted[index - 1].endTime > shift.startTime) {
          setScheduleError(`Os turnos de ${day.label} não podem se sobrepor.`);
          return false;
        }
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (hasConfiguredOpeningHours && !validateSchedule()) return;
    const scheduleToSave = hasConfiguredOpeningHours
      ? workSchedule
      : editing?.workSchedule ?? defaultSchedule([]);
    const normalizedSchedule = scheduleToSave.map((day) => {
      const shifts = [...day.shifts].sort((a, b) => a.startTime.localeCompare(b.startTime));
      return { ...day, active: shifts.length > 0, shifts, startTime: shifts[0]?.startTime ?? '', endTime: shifts[shifts.length - 1]?.endTime ?? '' };
    });
    try {
      let savedAvatarUrl = avatarUrl;
      if (imageFile) {
        if (!supabase) throw new Error('Conexão com o armazenamento indisponível.');
        const extension = imageFile.type === 'image/png' ? 'png' : imageFile.type === 'image/webp' ? 'webp' : 'jpg';
        const path = `${currentUser.companyId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from('professional-photos').upload(path, imageFile, { contentType: imageFile.type, upsert: false });
        if (uploadError) throw uploadError;
        savedAvatarUrl = supabase.storage.from('professional-photos').getPublicUrl(path).data.publicUrl;
      }
      await saveTeamMember({
        id: editing?.id ?? `pro_${Date.now()}`,
        companyId: currentUser.companyId,
        name: name.trim(),
        phone: phone.trim(),
        avatarUrl: savedAvatarUrl,
        role: 'profissional',
        defaultCommissionPercent: Math.min(100, Math.max(0, Number(commission) || 0)),
        serviceIds,
        workSchedule: normalizedSchedule,
        active,
        colorToken: editing?.colorToken ?? '#18181B',
      });
      setModalOpen(false);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'Não foi possível salvar a foto do profissional.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">Equipe</h1>
          <p className="mt-1 text-sm text-zinc-500">Profissionais, serviços habilitados, comissões e horários de trabalho.</p>
        </div>
        {permissions.canManageTeam ? (
          <button type="button" onClick={() => openModal()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0">
            <Plus className="h-4 w-4" />Adicionar membro
          </button>
        ) : null}
      </div>

      <TeamAccessPanel />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {([{ id: 'all', label: 'Todos' }, { id: 'proprietario', label: 'Proprietário' }, { id: 'profissional', label: 'Profissional' }] as const).map((tab) => (
            <button key={tab.id} type="button" onClick={() => setRoleFilter(tab.id)} className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${roleFilter === tab.id ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'}`}>{tab.label}</button>
          ))}
        </div>
        <p className="text-xs text-zinc-500 tabular-nums">{filteredTeam.length} {filteredTeam.length === 1 ? 'integrante' : 'integrantes'}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filteredTeam.map((member) => {
          const memberServices = services.filter((s) => member.serviceIds.includes(s.id));
          const activeDays = member.workSchedule.filter((day) => day.active);
          const scheduleSummary = activeDays.length
            ? activeDays.map((day) => `${day.label.slice(0, 3)}: ${(day.shifts?.length ? day.shifts : [{ startTime: day.startTime, endTime: day.endTime }]).map((shift) => `${shift.startTime}–${shift.endTime}`).join(' / ')}`).join(' · ')
            : 'Não definido';
          return (
            <div key={member.id} className={`rounded-lg border bg-white p-5 ${member.active ? 'border-zinc-200' : 'border-zinc-200 bg-zinc-50/70 opacity-80'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Avatar src={member.avatarUrl} name={member.name} size="lg" />
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-zinc-900 truncate">{member.name}</h2>
                    <p className="mt-0.5 text-xs text-zinc-500">{ROLE_LABELS[member.role]} · {member.active ? 'Ativo' : 'Inativo'}</p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-zinc-600 tabular-nums"><Phone className="h-3 w-3 text-zinc-400" />{member.phone}</p>
                  </div>
                </div>
                {permissions.canManageTeam ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => { void toggleTeamMemberActive(member.id).catch(() => undefined); }} className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50">{member.active ? 'Desativar' : 'Ativar'}</button>
                    <button type="button" onClick={() => openModal(member)} aria-label={`Editar ${member.name}`} className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"><Pencil className="h-3.5 w-3.5" /></button>
                  </div>
                ) : null}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-100 pt-4 text-xs">
                <div><p className="text-zinc-500">Comissão padrão</p><p className="mt-0.5 font-mono font-semibold text-zinc-900 tabular-nums">{member.defaultCommissionPercent}%</p></div>
                <div><p className="text-zinc-500">Dias de trabalho</p><p className="mt-0.5 flex items-center gap-1 font-medium text-zinc-900"><Clock className="h-3 w-3 text-zinc-400" />{activeDays.length} dias/semana</p></div>
              </div>
              <div className="mt-3 border-t border-zinc-100 pt-3">
                <p className="text-xs text-zinc-500">Grade semanal</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-700">{scheduleSummary}</p>
              </div>
              <div className="mt-3 border-t border-zinc-100 pt-3">
                <p className="text-xs text-zinc-500">Serviços realizados</p>
                <p className="mt-1 text-xs text-zinc-700">{memberServices.length > 0 ? memberServices.map((s) => s.name).join(' · ') : 'Perfil administrativo/recepção sem atendimentos na agenda'}</p>
              </div>
            </div>
          );
        })}
      </div>

      {filteredTeam.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center"><UserRound className="mx-auto h-6 w-6 text-zinc-400" /><p className="mt-2 text-sm font-medium text-zinc-900">Nenhum integrante com este nível de acesso</p></div>
      ) : null}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Editar membro da equipe' : 'Novo membro da equipe'} subtitle="Cadastre o profissional, sua comissão, disponibilidade semanal e serviços habilitados.">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Foto do profissional</label>
            {imagePreview ? (
              <div className="relative w-full max-w-xs overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
                <img src={imagePreview} alt="Prévia da foto do profissional" className="h-40 w-full object-cover" />
                <button type="button" onClick={() => { setAvatarUrl(''); setImageFile(null); setImagePreview(''); }} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/95 px-2 py-1 text-xs font-medium text-zinc-700 shadow-sm">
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
                  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { setImageError('Formato inválido. Envie JPG, PNG ou WEBP.'); e.currentTarget.value = ''; return; }
                  setImageError('');
                  setImageFile(file);
                  setAvatarUrl('');
                  setImagePreview(URL.createObjectURL(file));
                }} />
              </label>
            )}
            {imageError && <p role="alert" className="mt-2 text-xs text-red-600">{imageError}</p>}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Nome completo</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Telefone</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Comissão padrão (%)</label>
            <input type="number" min="0" max="100" value={commission} onChange={(e) => setCommission(e.target.value)} className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none" />
          </div>

          <section className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 sm:p-4">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-zinc-900">Grade de trabalho semanal</h3>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">Defina os turnos de cada dia. Você pode adicionar quantos intervalos de trabalho precisar; horários entre turnos ficam indisponíveis para agendamento.</p>
            </div>
            {!hasConfiguredOpeningHours ? (
              <div role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                Configure primeiro os horários de funcionamento da barbearia em <strong>Configurações → Horários de funcionamento</strong>. Enquanto isso, o preenchimento dos horários dos profissionais ficará bloqueado.
              </div>
            ) : null}
            <fieldset disabled={!hasConfiguredOpeningHours} className="space-y-3 disabled:cursor-not-allowed disabled:opacity-60">
              {workSchedule.map((day) => (
                <div key={day.dayIndex} className="rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-sm font-medium text-zinc-800">
                      <input type="checkbox" checked={day.active} onChange={(e) => toggleDay(day.dayIndex, e.target.checked)} className="h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900" />
                      {day.label}
                    </label>
                    {day.active ? <button type="button" onClick={() => addShift(day.dayIndex)} className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"><Plus className="h-3 w-3" />Adicionar turno</button> : <span className="text-xs text-zinc-400">Folga</span>}
                  </div>
                  {day.active ? (
                    <div className="mt-3 space-y-2">
                      {day.shifts.map((shift, index) => (
                        <div key={index} className="flex flex-wrap items-end gap-2">
                          <div className="min-w-0 flex-1">
                            <label className="mb-1 block text-[11px] text-zinc-500">Entrada · turno {index + 1}</label>
                            <input type="time" value={shift.startTime} onChange={(e) => updateShift(day.dayIndex, index, 'startTime', e.target.value)} required className="w-full rounded-md border border-zinc-300 px-2 py-2 text-sm tabular-nums" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <label className="mb-1 block text-[11px] text-zinc-500">Saída</label>
                            <input type="time" value={shift.endTime} onChange={(e) => updateShift(day.dayIndex, index, 'endTime', e.target.value)} required className="w-full rounded-md border border-zinc-300 px-2 py-2 text-sm tabular-nums" />
                          </div>
                          <button type="button" onClick={() => removeShift(day.dayIndex, index)} aria-label={`Remover turno ${index + 1} de ${day.label}`} className="mb-0.5 flex h-9 w-9 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      ))}
                      {!day.shifts.length ? <p className="text-xs text-amber-700">Adicione um turno ou desmarque o dia para registrar folga.</p> : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </fieldset>
            {scheduleError ? <p role="alert" className="mt-3 rounded-md bg-red-50 p-2.5 text-xs text-red-700">{scheduleError}</p> : null}
          </section>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Serviços realizados</label>
            <div className="flex flex-wrap gap-2">
              {services.map((service) => {
                const selected = serviceIds.includes(service.id);
                return <button key={service.id} type="button" onClick={() => toggleService(service.id)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${selected ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'}`}>{service.name}</button>;
              })}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900" />
            <span>Cadastro ativo</span>
          </label>
          <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Cancelar</button>
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">Salvar membro</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
