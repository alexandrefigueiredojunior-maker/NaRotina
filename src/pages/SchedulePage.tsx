import { useMemo, useState } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TODAY_ISO } from '../data/demoData';
import { Appointment } from '../types/domain';
import {
  APPOINTMENT_STATUS_LABELS,
  formatCurrencyBRL,
  formatDateBR,
  formatDuration,
  minutesToTime,
  timeToMinutes,
} from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';
import { AppointmentDetailDrawer, NewAppointmentModal } from '../components/AppointmentModals';

type ScheduleViewMode = 'day' | 'week' | 'month';

const START_HOUR_MINUTES = 8 * 60 + 30; // 08:30
const END_HOUR_MINUTES = 21 * 60; // 21:00
const SLOT_STEP = 30; // 30-min grid lines
const PIXELS_PER_MINUTE = 1.65; // 30min = ~49.5px, 60min = ~99px

function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getWeekDates(anchorIso: string): string[] {
  const [y, m, d] = anchorIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dayOfWeek = dt.getDay(); // 0 = Sun
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(y, m - 1, d + diffToMonday);
  return Array.from({ length: 7 }).map((_, i) => {
    const cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(
      cur.getDate()
    ).padStart(2, '0')}`;
  });
}

function getMonthGrid(anchorIso: string): { date: string; inMonth: boolean }[] {
  const [y, m] = anchorIso.split('-').map(Number);
  const firstOfMonth = new Date(y, m - 1, 1);
  const startOffset = firstOfMonth.getDay() === 0 ? 6 : firstOfMonth.getDay() - 1;
  const startDate = new Date(y, m - 1, 1 - startOffset);

  return Array.from({ length: 35 }).map((_, idx) => {
    const cur = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate() + idx
    );
    const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(
      cur.getDate()
    ).padStart(2, '0')}`;
    return {
      date: iso,
      inMonth: cur.getMonth() === m - 1,
    };
  });
}

const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export function SchedulePage() {
  const { appointments, team, currentUser, permissions, settings } = useApp();

  const [viewMode, setViewMode] = useState<ScheduleViewMode>(
    settings.preferences.defaultScheduleView
  );
  const [selectedDate, setSelectedDate] = useState<string>(TODAY_ISO);
  const [selectedProfId, setSelectedProfId] = useState<string>('all');
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [newModalState, setNewModalState] = useState<{
    open: boolean;
    time?: string;
    professionalId?: string;
    date?: string;
  }>({ open: false });

  const serviceProfessionals = useMemo(
    () => team.filter((m) => m.active && m.serviceIds.length > 0),
    [team]
  );

  const visibleProfessionals = useMemo(() => {
    if (!permissions.canViewAllSchedules && currentUser.professionalId) {
      return serviceProfessionals.filter((p) => p.id === currentUser.professionalId);
    }
    if (selectedProfId === 'all') return serviceProfessionals;
    return serviceProfessionals.filter((p) => p.id === selectedProfId);
  }, [
    serviceProfessionals,
    selectedProfId,
    permissions.canViewAllSchedules,
    currentUser.professionalId,
  ]);

  const timeSlots = useMemo(() => {
    const list: number[] = [];
    for (let m = START_HOUR_MINUTES; m < END_HOUR_MINUTES; m += SLOT_STEP) {
      list.push(m);
    }
    return list;
  }, []);

  const totalGridHeight = (END_HOUR_MINUTES - START_HOUR_MINUTES) * PIXELS_PER_MINUTE;

  const filteredAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      if (!settings.preferences.showCancelledInSchedule && apt.status === 'cancelado') {
        return false;
      }
      if (!permissions.canViewAllSchedules && currentUser.professionalId) {
        return apt.professionalId === currentUser.professionalId;
      }
      if (selectedProfId !== 'all') {
        return apt.professionalId === selectedProfId;
      }
      return true;
    });
  }, [
    appointments,
    settings.preferences.showCancelledInSchedule,
    permissions.canViewAllSchedules,
    currentUser.professionalId,
    selectedProfId,
  ]);

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const monthGrid = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);

  const handleNavigateDate = (direction: -1 | 1) => {
    if (viewMode === 'day') {
      setSelectedDate((prev) => addDays(prev, direction));
    } else if (viewMode === 'week') {
      setSelectedDate((prev) => addDays(prev, direction * 7));
    } else {
      const [y, m, d] = selectedDate.split('-').map(Number);
      const dt = new Date(y, m - 1 + direction, Math.min(d, 28));
      setSelectedDate(
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
          dt.getDate()
        ).padStart(2, '0')}`
      );
    }
  };

  const getStatusStyle = (status: Appointment['status']) => {
    switch (status) {
      case 'concluido':
        return 'bg-emerald-50/90 border-emerald-300 text-emerald-950';
      case 'em_atendimento':
        return 'bg-amber-50 border-amber-400 text-amber-950';
      case 'confirmado':
        return 'bg-white border-zinc-300 text-zinc-900 shadow-xs';
      case 'falta':
        return 'bg-red-50 border-red-200 text-red-900';
      default:
        return 'bg-zinc-50 border-zinc-300 text-zinc-900';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Ações */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
            Agenda
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Grade de horários por profissional, duração real de serviços e disponibilidade.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setNewModalState({ open: true, date: selectedDate, time: '10:00' })}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-4 w-4" />
          Novo agendamento
        </button>
      </div>

      {/* Barra de controles: Visualização + Data + Filtro Profissional */}
      <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented View Switch */}
          <div className="inline-flex items-center rounded-lg bg-zinc-100 p-1">
            {(
              [
                { id: 'day', label: 'Diária' },
                { id: 'week', label: 'Semanal' },
                { id: 'month', label: 'Mensal' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === tab.id
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Date Navigator */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleNavigateDate(-1)}
              aria-label="Período anterior"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 tabular-nums focus:border-zinc-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleNavigateDate(1)}
              aria-label="Próximo período"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(TODAY_ISO)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
            >
              Hoje
            </button>
          </div>
        </div>

        {/* Filtro por profissional */}
        {permissions.canViewAllSchedules ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            <button
              type="button"
              onClick={() => setSelectedProfId('all')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedProfId === 'all'
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              Todos os profissionais
            </button>
            {serviceProfessionals.map((prof) => {
              const active = selectedProfId === prof.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => setSelectedProfId(prof.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Avatar src={prof.avatarUrl} name={prof.name} size="xs" className="h-5 w-5" />
                  <span>{prof.name.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Exibindo somente sua agenda individual</p>
        )}
      </div>

      {/* VISUALIZAÇÃO DIÁRIA */}
      {viewMode === 'day' ? (
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              {/* Cabeçalho das colunas de profissionais */}
              <div
                className="grid border-b border-zinc-200 bg-zinc-50/70"
                style={{
                  gridTemplateColumns: `72px repeat(${visibleProfessionals.length}, minmax(160px, 1fr))`,
                }}
              >
                <div className="flex items-center justify-center border-r border-zinc-200 py-3 text-[11px] font-medium text-zinc-500">
                  Horário
                </div>
                {visibleProfessionals.map((prof) => {
                  const dayCount = filteredAppointments.filter(
                    (a) => a.date === selectedDate && a.professionalId === prof.id
                  ).length;
                  return (
                    <div
                      key={prof.id}
                      className="flex items-center gap-2.5 border-r border-zinc-200 last:border-r-0 px-3 py-3"
                    >
                      <Avatar src={prof.avatarUrl} name={prof.name} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate">{prof.name}</p>
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          {dayCount} {dayCount === 1 ? 'horário' : 'horários'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Grade de horários vertical */}
              <div
                className="grid relative"
                style={{
                  gridTemplateColumns: `72px repeat(${visibleProfessionals.length}, minmax(160px, 1fr))`,
                  height: `${totalGridHeight}px`,
                }}
              >
                {/* Coluna de horários */}
                <div className="relative border-r border-zinc-200 bg-zinc-50/40">
                  {timeSlots.map((slotMin) => {
                    const top = (slotMin - START_HOUR_MINUTES) * PIXELS_PER_MINUTE;
                    return (
                      <div
                        key={slotMin}
                        style={{ top: `${top}px`, height: `${SLOT_STEP * PIXELS_PER_MINUTE}px` }}
                        className="absolute inset-x-0 border-b border-zinc-100 px-2 pt-1 text-right font-mono text-[11px] text-zinc-500 tabular-nums"
                      >
                        {minutesToTime(slotMin)}
                      </div>
                    );
                  })}
                </div>

                {/* Colunas de profissionais */}
                {visibleProfessionals.map((prof) => {
                  const profAppointments = filteredAppointments.filter(
                    (a) => a.date === selectedDate && a.professionalId === prof.id
                  );

                  return (
                    <div
                      key={prof.id}
                      className="relative border-r border-zinc-200 last:border-r-0"
                    >
                      {/* Células disponíveis clicáveis */}
                      {timeSlots.map((slotMin) => {
                        const top = (slotMin - START_HOUR_MINUTES) * PIXELS_PER_MINUTE;
                        const slotLabel = minutesToTime(slotMin);
                        return (
                          <button
                            key={slotMin}
                            type="button"
                            onClick={() =>
                              setNewModalState({
                                open: true,
                                date: selectedDate,
                                time: slotLabel,
                                professionalId: prof.id,
                              })
                            }
                            style={{
                              top: `${top}px`,
                              height: `${SLOT_STEP * PIXELS_PER_MINUTE}px`,
                            }}
                            title={`Agendar às ${slotLabel} com ${prof.name}`}
                            className="group absolute inset-x-0 border-b border-zinc-100 text-left transition-colors hover:bg-amber-50/40"
                          >
                            <span className="hidden group-hover:inline-block px-2 py-1 text-[11px] font-medium text-amber-800">
                              + Disponível {slotLabel}
                            </span>
                          </button>
                        );
                      })}

                      {/* Blocos proporcionais à duração do serviço */}
                      {profAppointments.map((apt) => {
                        const startMin = timeToMinutes(apt.startTime);
                        const top = Math.max(0, (startMin - START_HOUR_MINUTES) * PIXELS_PER_MINUTE);
                        const height = Math.max(26, apt.durationMinutes * PIXELS_PER_MINUTE - 2);
                        const endLabel = minutesToTime(startMin + apt.durationMinutes);

                        return (
                          <button
                            key={apt.id}
                            type="button"
                            onClick={() => setSelectedAppointment(apt)}
                            style={{ top: `${top + 1}px`, height: `${height}px` }}
                            className={`absolute left-1 right-1 z-10 flex flex-col justify-between overflow-hidden rounded-md border px-2.5 py-1.5 text-left transition-shadow hover:shadow-md ${getStatusStyle(
                              apt.status
                            )}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono text-[11px] font-semibold tabular-nums">
                                  {apt.startTime}–{endLabel}
                                </span>
                                <span className="text-[10px] font-medium opacity-75 truncate">
                                  {APPOINTMENT_STATUS_LABELS[apt.status]}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs font-semibold truncate">
                                {apt.clientName}
                              </p>
                              {apt.durationMinutes >= 45 ? (
                                <p className="text-[11px] opacity-80 truncate">
                                  {apt.serviceName} · {formatDuration(apt.durationMinutes)}
                                </p>
                              ) : null}
                            </div>

                            {apt.durationMinutes >= 60 ? (
                              <div className="flex items-center justify-between text-[11px] opacity-80 pt-1">
                                <span className="truncate">{prof.name.split(' ')[0]}</span>
                                <span className="font-mono font-medium tabular-nums">
                                  {formatCurrencyBRL(apt.price)}
                                </span>
                              </div>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* VISUALIZAÇÃO SEMANAL */}
      {viewMode === 'week' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {weekDates.map((dayIso, idx) => {
            const dayAppointments = filteredAppointments
              .filter((a) => a.date === dayIso)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));
            const isToday = dayIso === TODAY_ISO;

            return (
              <div
                key={dayIso}
                className={`rounded-lg border bg-white flex flex-col min-h-[260px] ${
                  isToday ? 'border-amber-500' : 'border-zinc-200'
                }`}
              >
                <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5 bg-zinc-50/70">
                  <div>
                    <p className="text-xs font-semibold text-zinc-900">{WEEKDAY_SHORT[idx]}</p>
                    <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {formatDateBR(dayIso).slice(0, 5)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setNewModalState({ open: true, date: dayIso, time: '10:00' })
                    }
                    className="rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    + Agendar
                  </button>
                </div>

                <div className="flex-1 p-2 space-y-2">
                  {dayAppointments.length === 0 ? (
                    <p className="py-8 text-center text-xs text-zinc-400">Sem horários</p>
                  ) : (
                    dayAppointments.map((apt) => {
                      const prof = team.find((m) => m.id === apt.professionalId);
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => setSelectedAppointment(apt)}
                          className={`w-full rounded-md border p-2 text-left transition-shadow hover:shadow-sm ${getStatusStyle(
                            apt.status
                          )}`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[11px] font-semibold tabular-nums">
                            <span>{apt.startTime}</span>
                            <span>{formatDuration(apt.durationMinutes)}</span>
                          </div>
                          <p className="mt-1 text-xs font-semibold truncate">{apt.clientName}</p>
                          <p className="text-[11px] opacity-80 truncate">{apt.serviceName}</p>
                          <p className="mt-1 text-[10px] opacity-75 truncate">
                            {prof?.name.split(' ')[0]} · {APPOINTMENT_STATUS_LABELS[apt.status]}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* VISUALIZAÇÃO MENSAL */}
      {viewMode === 'month' ? (
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="grid grid-cols-7 border-b border-zinc-200 bg-zinc-50/70">
            {WEEKDAY_SHORT.map((dayName) => (
              <div
                key={dayName}
                className="py-2.5 text-center text-xs font-semibold text-zinc-600 border-r border-zinc-200 last:border-r-0"
              >
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthGrid.map(({ date, inMonth }) => {
              const dayItems = filteredAppointments
                .filter((a) => a.date === date)
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              const dayNum = date.split('-')[2];
              const isToday = date === TODAY_ISO;

              return (
                <div
                  key={date}
                  className={`min-h-[104px] border-b border-r border-zinc-200 p-2 ${
                    inMonth ? 'bg-white' : 'bg-zinc-50/60 text-zinc-400'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(date);
                        setViewMode('day');
                      }}
                      className={`font-mono text-xs font-semibold tabular-nums rounded px-1.5 py-0.5 ${
                        isToday
                          ? 'bg-amber-600 text-white'
                          : 'text-zinc-700 hover:bg-zinc-100'
                      }`}
                    >
                      {dayNum}
                    </button>
                    {dayItems.length > 0 ? (
                      <span className="text-[11px] text-zinc-500 tabular-nums">
                        {dayItems.length}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {dayItems.slice(0, 3).map((apt) => (
                      <button
                        key={apt.id}
                        type="button"
                        onClick={() => setSelectedAppointment(apt)}
                        className="w-full truncate rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-left text-[11px] text-zinc-800 hover:bg-zinc-100"
                      >
                        <span className="font-mono font-medium tabular-nums">{apt.startTime}</span>{' '}
                        {apt.clientName.split(' ')[0]}
                      </button>
                    ))}
                    {dayItems.length > 3 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(date);
                          setViewMode('day');
                        }}
                        className="text-[11px] font-medium text-amber-700 hover:underline"
                      >
                        +{dayItems.length - 3} horários
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Legenda compacta */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-zinc-400" />
          Blocos proporcionais à duração do serviço (15 a 90 min)
        </span>
        <span aria-hidden="true">·</span>
        <span>Clique em um horário vazio para agendar</span>
        <span aria-hidden="true">·</span>
        <span>Clique em um agendamento para ver detalhes e ações</span>
      </div>

      <NewAppointmentModal
        open={newModalState.open}
        onClose={() => setNewModalState({ open: false })}
        defaultDate={newModalState.date ?? selectedDate}
        defaultTime={newModalState.time}
        defaultProfessionalId={newModalState.professionalId}
      />

      <AppointmentDetailDrawer
        appointment={
          selectedAppointment
            ? appointments.find((a) => a.id === selectedAppointment.id) ?? null
            : null
        }
        onClose={() => setSelectedAppointment(null)}
      />
    </div>
  );
}
