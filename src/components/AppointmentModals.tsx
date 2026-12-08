import React, { useEffect, useState } from 'react';
import { Calendar, Clock, Phone, Scissors, User, CheckCircle2, Play, XCircle, AlertTriangle, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Appointment, AppointmentStatus } from '../types/domain';
import {
  APPOINTMENT_STATUS_LABELS,
  formatCurrencyBRL,
  formatDateBR,
  formatDuration,
  minutesToTime,
  timeToMinutes,
} from '../utils/formatters';
import { Avatar } from './ui/Avatar';
import { Modal } from './ui/Modal';
import { SlideOver } from './ui/SlideOver';

interface NewAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  defaultDate: string;
  defaultTime?: string;
  defaultProfessionalId?: string;
}

export function NewAppointmentModal({
  open,
  onClose,
  defaultDate,
  defaultTime = '10:00',
  defaultProfessionalId,
}: NewAppointmentModalProps) {
  const { clients, services, team, createAppointment, currentUser, permissions, settings } = useApp();

  const activeServices = services.filter((s) =>
    s.active && (!currentUser.professionalId || permissions.canViewAllSchedules || s.professionalIds.includes(currentUser.professionalId))
  );
  const activeProfessionals = team.filter((m) => m.active && m.serviceIds.length > 0);
  const [clientId, setClientId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState(defaultTime);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const availableProfessionals = activeProfessionals.filter((p) =>
    p.serviceIds.includes(serviceId) &&
    (permissions.canViewAllSchedules || !currentUser.professionalId || p.id === currentUser.professionalId)
  );

  useEffect(() => {
    if (!open) return;
    setDate(defaultDate);
    setStartTime(defaultTime);
    setClientId(clients[0]?.id ?? '');
    const initialServiceId = activeServices[0]?.id ?? '';
    setServiceId(initialServiceId);
    const eligible = activeProfessionals.filter((p) =>
      p.serviceIds.includes(initialServiceId) &&
      (permissions.canViewAllSchedules || !currentUser.professionalId || p.id === currentUser.professionalId)
    );
    const initialProf = eligible.some((p) => p.id === defaultProfessionalId)
      ? defaultProfessionalId!
      : eligible[0]?.id || '';
    setProfessionalId(initialProf);
    setNotes('');
    setFormError('');
    setSaving(false);
  }, [open, defaultDate, defaultTime, defaultProfessionalId]);

  const selectedService = activeServices.find((s) => s.id === serviceId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === clientId);
    const service = activeServices.find((s) => s.id === serviceId);
    if (!client || !service || !professionalId) {
      setFormError('Selecione um cliente, serviço e profissional habilitado.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await createAppointment({
        date,
        startTime,
        durationMinutes: service.durationMinutes,
        clientId: client.id,
        clientName: client.name,
        clientPhone: client.phone,
        professionalId,
        serviceId: service.id,
        serviceName: service.name,
        price: service.price,
        commissionPercent: service.defaultCommissionPercent,
        status: 'agendado',
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível salvar o agendamento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Novo agendamento"
      subtitle="Defina cliente, serviço, profissional e horário."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1.5">Cliente</label>
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            required
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.phone}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1.5">Serviço</label>
          <select
            value={serviceId}
            onChange={(e) => {
              const nextServiceId = e.target.value;
              setServiceId(nextServiceId);
              const eligible = activeProfessionals.filter((p) =>
                p.serviceIds.includes(nextServiceId) &&
                (permissions.canViewAllSchedules || !currentUser.professionalId || p.id === currentUser.professionalId)
              );
              setProfessionalId(eligible[0]?.id ?? '');
            }}
            required
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
          >
            {activeServices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({formatDuration(s.durationMinutes)} · {formatCurrencyBRL(s.price)})
              </option>
            ))}
          </select>
          {selectedService ? (
            <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
              Duração prevista: {formatDuration(selectedService.durationMinutes)} · Valor:{' '}
              {formatCurrencyBRL(selectedService.price)}
            </p>
          ) : null}
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1.5">Profissional</label>
          <select
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            disabled={!permissions.canViewAllSchedules && Boolean(currentUser.professionalId)}
            required
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none disabled:bg-zinc-100"
          >
            {availableProfessionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Data</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">Horário</label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              min="08:00"
              max="21:00"
              step={settings.bookingRules.slotIntervalMinutes * 60}
              required
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1.5">
            Observações (opcional)
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Preferências de corte, horário ou observação para o profissional..."
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
          />
        </div>

        {formError ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p> : null}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !availableProfessionals.length || !clients.length || !activeServices.length}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Salvando...' : 'Salvar agendamento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface AppointmentDetailDrawerProps {
  appointment: Appointment | null;
  onClose: () => void;
}

export function AppointmentDetailDrawer({
  appointment,
  onClose,
}: AppointmentDetailDrawerProps) {
  const { team, settings, updateAppointmentStatus, rescheduleAppointment, setActiveSection, permissions, deleteAppointment } =
    useApp();
  const [actionError, setActionError] = useState('');
  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDate, setEditDate] = useState(appointment?.date ?? '');
  const [editTime, setEditTime] = useState(appointment?.startTime ?? '10:00');
  const [editProfessionalId, setEditProfessionalId] = useState(appointment?.professionalId ?? '');
  const [editNotes, setEditNotes] = useState(appointment?.notes ?? '');

  useEffect(() => {
    if (!appointment) return;
    setEditing(false);
    setActionError('');
    setEditDate(appointment.date);
    setEditTime(appointment.startTime);
    setEditProfessionalId(appointment.professionalId);
    setEditNotes(appointment.notes ?? '');
  }, [appointment?.id]);

  if (!appointment) return null;

  const professional = team.find((m) => m.id === appointment.professionalId);
  const endMinutes = timeToMinutes(appointment.startTime) + appointment.durationMinutes;
  const endTime = minutesToTime(endMinutes);

  const handleStatus = async (status: AppointmentStatus) => {
    setActionError('');
    try {
      await updateAppointmentStatus(appointment.id, status);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível atualizar o agendamento.');
    }
  };

  return (
    <SlideOver
      open={Boolean(appointment)}
      onClose={onClose}
      title="Detalhes do agendamento"
      subtitle={`${formatDateBR(appointment.date)} · ${appointment.startTime} – ${endTime}`}
    >
      <div className="space-y-6">
        {/* Status & Valor */}
        <div className="flex items-center justify-between border-b border-zinc-200 pb-4">
          <div>
            <p className="text-xs text-zinc-500">Situação atual</p>
            <p className="mt-0.5 text-sm font-semibold text-zinc-900">
              {APPOINTMENT_STATUS_LABELS[appointment.status]}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-zinc-500">Valor do serviço</p>
            <p className="mt-0.5 font-mono text-base font-semibold text-zinc-900 tabular-nums">
              {formatCurrencyBRL(appointment.price)}
            </p>
          </div>
        </div>

        {/* Cliente */}
        <div className="space-y-2.5 border-b border-zinc-200 pb-4">
          <p className="text-xs font-medium text-zinc-500">Cliente</p>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-600">
              <User className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-900">{appointment.clientName}</p>
              <p className="flex items-center gap-1.5 text-xs text-zinc-500 tabular-nums">
                <Phone className="h-3 w-3" />
                {appointment.clientPhone}
              </p>
            </div>
          </div>
        </div>

        {/* Serviço e Profissional */}
        <div className="space-y-3 border-b border-zinc-200 pb-4">
          <div className="flex items-start gap-3">
            <Scissors className="h-4 w-4 text-zinc-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs text-zinc-500">Serviço</p>
              <p className="text-sm font-medium text-zinc-900">{appointment.serviceName}</p>
              <p className="text-xs text-zinc-500 tabular-nums">
                Duração: {formatDuration(appointment.durationMinutes)} · Comissão prevista:{' '}
                {appointment.commissionPercent}%
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            {professional ? (
              <Avatar src={professional.avatarUrl} name={professional.name} size="sm" />
            ) : null}
            <div>
              <p className="text-xs text-zinc-500">Profissional</p>
              <p className="text-sm font-medium text-zinc-900">
                {professional?.name ?? 'Não definido'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <Calendar className="h-4 w-4 text-zinc-400 shrink-0" />
            <div className="flex items-center gap-2 text-xs text-zinc-600 tabular-nums">
              <span>{formatDateBR(appointment.date)}</span>
              <span aria-hidden="true">·</span>
              <Clock className="h-3.5 w-3.5 text-zinc-400" />
              <span>
                {appointment.startTime} às {endTime}
              </span>
            </div>
          </div>
        </div>

        {appointment.notes ? (
          <div className="border-b border-zinc-200 pb-4">
            <p className="text-xs font-medium text-zinc-500">Observações</p>
            <p className="mt-1 text-sm text-zinc-700">{appointment.notes}</p>
          </div>
        ) : null}

        {/* Aviso sobre regra de caixa */}
        {appointment.status === 'concluido' && !appointment.cashRecorded ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
            <p className="text-xs font-semibold text-amber-900">
              Atendimento concluído aguardando conferência no caixa
            </p>
            <p className="mt-1 text-xs text-amber-800">
              A conclusão do atendimento não movimenta o caixa automaticamente. O recebimento deve
              ser lançado por um usuário com permissão financeira.
            </p>
            {permissions.canManageCash ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setActiveSection('cash');
                }}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Wallet className="h-3.5 w-3.5" />
                Ir para conferência no caixa
              </button>
            ) : null}
          </div>
        ) : null}

        {editing ? (
          <form
            className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!appointment) return;
              setSavingEdit(true);
              setActionError('');
              try {
                await rescheduleAppointment({
                  ...appointment,
                  date: editDate,
                  startTime: editTime,
                  professionalId: editProfessionalId,
                  notes: editNotes.trim() || undefined,
                });
                onClose();
              } catch (err) {
                setActionError(err instanceof Error ? err.message : 'Não foi possível salvar as alterações.');
              } finally {
                setSavingEdit(false);
              }
            }}
          >
            <p className="text-sm font-semibold text-zinc-900">Editar / reagendar</p>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Profissional</label>
              <select
                value={editProfessionalId}
                onChange={(event) => setEditProfessionalId(event.target.value)}
                required
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
              >
                {team.filter((member) => member.active && member.serviceIds.includes(appointment.serviceId)).map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Data</label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(event) => setEditDate(event.target.value)}
                  required
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Horário</label>
                <input
                  type="time"
                  value={editTime}
                  onChange={(event) => setEditTime(event.target.value)}
                  step={settings.bookingRules.slotIntervalMinutes * 60}
                  required
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Observações</label>
              <textarea
                value={editNotes}
                onChange={(event) => setEditNotes(event.target.value)}
                rows={2}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                disabled={savingEdit}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={savingEdit || !editProfessionalId}
                className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                {savingEdit ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </form>
        ) : null}

        {/* Ações disponíveis */}
        <div className="space-y-2.5">
          {actionError ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{actionError}</p> : null}
          {permissions.canViewAllSchedules && !['concluido', 'cancelado', 'falta'].includes(appointment.status) ? (
            <button
              type="button"
              onClick={() => {
                setEditDate(appointment.date);
                setEditTime(appointment.startTime);
                setEditProfessionalId(appointment.professionalId);
                setEditNotes(appointment.notes ?? '');
                setEditing((value) => !value);
                setActionError('');
              }}
              className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Calendar className="h-3.5 w-3.5" />
              {editing ? 'Fechar edição' : 'Editar / reagendar'}
            </button>
          ) : null}
          <p className="text-xs font-medium text-zinc-500">Atualizar situação</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleStatus('confirmado')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                appointment.status === 'confirmado'
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => handleStatus('em_atendimento')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                appointment.status === 'em_atendimento'
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
              Em atendimento
            </button>
            <button
              type="button"
              onClick={() => handleStatus('concluido')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                appointment.status === 'concluido'
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Concluir
            </button>
            <button
              type="button"
              onClick={() => handleStatus('falta')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                appointment.status === 'falta'
                  ? 'border-amber-700 bg-amber-700 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Falta
            </button>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => handleStatus('cancelado')}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancelar horário
            </button>
            <button
              type="button"
              onClick={async () => {
                setActionError('');
                try {
                  await deleteAppointment(appointment.id);
                  onClose();
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Não foi possível cancelar o agendamento.');
                }
              }}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
            >
              Cancelar e arquivar
            </button>
          </div>
        </div>
      </div>
    </SlideOver>
  );
}
