import { Company, CompanySettings, Appointment, CashEntry, CommissionEntry, CommissionPayout, Client, PaymentSplit, ServiceItem, TeamMember, UserProfile, ProfessionalWorkScheduleDay } from '../types/domain';
import { INITIAL_SETTINGS } from '../data/demoData';
import { supabase } from './supabaseClient';

export interface WorkspaceSnapshot {
  settings: CompanySettings;
  team: TeamMember[];
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  cashEntries: CashEntry[];
  commissionEntries: CommissionEntry[];
  commissionPayouts: CommissionPayout[];
}

const WEEKDAYS = [
  { dayIndex: 0, label: 'Domingo' },
  { dayIndex: 1, label: 'Segunda-feira' },
  { dayIndex: 2, label: 'Terça-feira' },
  { dayIndex: 3, label: 'Quarta-feira' },
  { dayIndex: 4, label: 'Quinta-feira' },
  { dayIndex: 5, label: 'Sexta-feira' },
  { dayIndex: 6, label: 'Sábado' },
];

function requireSupabase() {
  if (!supabase) throw new Error('A conexão com o Supabase não está configurada.');
  return supabase;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function mapRole(role?: string): TeamMember['role'] {
  if (role === 'owner') return 'proprietario';
  if (role === 'manager') return 'gerente';
  if (role === 'receptionist') return 'recepcionista';
  return 'profissional';
}


const DB_TO_UI_APPOINTMENT_STATUS: Record<string, Appointment['status']> = {
  scheduled: 'agendado',
  confirmed: 'confirmado',
  in_progress: 'em_atendimento',
  completed: 'concluido',
  cancelled: 'cancelado',
  no_show: 'falta',
};

const UI_TO_DB_PAYMENT_METHOD: Record<PaymentSplit['method'], string> = {
  pix: 'pix',
  cartao_credito: 'credit_card',
  cartao_debito: 'debit_card',
  dinheiro: 'cash',
  transferencia: 'bank_transfer',
  outro: 'other',
};

const DB_TO_UI_PAYMENT_METHOD: Record<string, PaymentSplit['method']> = {
  pix: 'pix', credit_card: 'cartao_credito', debit_card: 'cartao_debito',
  cash: 'dinheiro', bank_transfer: 'transferencia', other: 'outro',
};

const UI_TO_DB_APPOINTMENT_STATUS: Record<Appointment['status'], string> = {
  agendado: 'scheduled',
  confirmado: 'confirmed',
  em_atendimento: 'in_progress',
  concluido: 'completed',
  cancelado: 'cancelled',
  falta: 'no_show',
};

function dateTimePartsInZone(iso: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

function dateTimeToIsoInZone(date: string, time: string, timezone: string) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let candidate = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(candidate));
    const values = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
    const represented = Date.UTC(
      values.year, values.month - 1, values.day, values.hour, values.minute, values.second
    );
    candidate += target - represented;
  }
  return new Date(candidate).toISOString();
}

function defaultWorkSchedule(): ProfessionalWorkScheduleDay[] {
  return WEEKDAYS.map((day) => {
    const shifts = day.dayIndex === 0 ? [] : [{ startTime: '09:00', endTime: '20:00' }];
    return {
      ...day,
      active: shifts.length > 0,
      startTime: shifts[0]?.startTime ?? '',
      endTime: shifts[shifts.length - 1]?.endTime ?? '',
      shifts,
    };
  });
}

export const narotinaService = {
  getIntegrationStatus() {
    return { provider: 'supabase' as const, configured: true, mode: 'operational' as const };
  },

  async loadWorkspace(companyId: string, company: Company, currentUser: UserProfile): Promise<WorkspaceSnapshot> {
    const client = requireSupabase();
    const canManageCash = currentUser.role === 'proprietario' || currentUser.permissions?.manage_cash === true;
    const canViewFinancialData = canManageCash || currentUser.permissions?.view_reports === true;
    const [servicesResult, clientsResult, settingsResult, linksResult, membersResult, professionalsResult, businessHoursResult, companyResult, appointmentsResult, appointmentItemsResult, cashEntriesResult, paymentsResult, commissionEntriesResult, commissionPayoutItemsResult, commissionPayoutsResult] = await Promise.all([
      client.from('services').select('*').eq('company_id', companyId).order('display_order'),
      client.from('clients').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
      client.from('company_settings').select('*').eq('company_id', companyId).maybeSingle(),
      client.from('professional_services').select('professional_id, service_id').eq('company_id', companyId),
      client.from('company_members').select('id, user_id, role, is_active').eq('company_id', companyId),
      client.from('professionals').select('*').eq('company_id', companyId).order('created_at'),
      client.from('business_hours').select('*').eq('company_id', companyId),
      client.from('companies').select('id, name, legal_name, phone, email, cnpj, address, city_state, timezone, attendance_mode').eq('id', companyId).single(),
      client.from('appointments').select('*').eq('company_id', companyId).order('starts_at', { ascending: true }),
      client.from('appointment_items').select('*').eq('company_id', companyId),
      canViewFinancialData ? client.from('cash_entries').select('*').eq('company_id', companyId).order('occurred_at', { ascending: false }) : Promise.resolve({ data: [], error: null } as any),
      canViewFinancialData ? client.from('payments').select('appointment_id, amount, status').eq('company_id', companyId).eq('status', 'paid') : Promise.resolve({ data: [], error: null } as any),
      canViewFinancialData ? client.from('commission_entries').select('*').eq('company_id', companyId).order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null } as any),
      canViewFinancialData ? client.from('commission_payout_items').select('commission_entry_id, amount').eq('company_id', companyId) : Promise.resolve({ data: [], error: null } as any),
      canViewFinancialData ? client.from('commission_payouts').select('*').eq('company_id', companyId).order('paid_at', { ascending: false }) : Promise.resolve({ data: [], error: null } as any),
    ]);
    for (const result of [servicesResult, clientsResult, settingsResult, linksResult, membersResult, professionalsResult, businessHoursResult, companyResult, appointmentsResult, appointmentItemsResult, cashEntriesResult, paymentsResult, commissionEntriesResult, commissionPayoutItemsResult, commissionPayoutsResult]) {
      if (result.error) throw result.error;
    }

    const memberships = membersResult.data ?? [];
    let professionals = professionalsResult.data ?? [];
    const ownerMembership = memberships.find((member: any) => member.user_id === currentUser.id && member.role === 'owner');

    // O proprietário também pode atender. Cria seu cadastro profissional uma única vez.
    if (ownerMembership && !professionals.some((professional: any) => professional.member_id === ownerMembership.id)) {
      const { data: ownerProfessional, error: ownerError } = await client.from('professionals').insert({
        company_id: companyId,
        member_id: ownerMembership.id,
        display_name: currentUser.name || 'Proprietário',
        phone: currentUser.phone || null,
        default_commission_percent: 0,
      }).select('*').single();
      if (ownerError) throw ownerError;
      professionals = [...professionals, ownerProfessional];

      const hours = defaultWorkSchedule().map((day) => ({
        company_id: companyId,
        professional_id: ownerProfessional.id,
        weekday: day.dayIndex,
        is_working: day.active,
        starts_at: day.active ? day.startTime : null,
        ends_at: day.active ? day.endTime : null,
      }));
      const { error: hoursError } = await client.from('professional_hours').insert(hours);
      if (hoursError) throw hoursError;
    }

    const memberUserIds = memberships.map((member: any) => member.user_id);
    const [profilesResult, hoursResult, professionalShiftsResult] = await Promise.all([
      memberUserIds.length
        ? client.from('profiles').select('id, full_name, phone').in('id', memberUserIds)
        : Promise.resolve({ data: [], error: null } as any),
      client.from('professional_hours').select('*').eq('company_id', companyId),
      client.from('professional_work_shifts').select('*').eq('company_id', companyId).order('starts_at'),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (hoursResult.error) throw hoursResult.error;
    if (professionalShiftsResult.error) throw professionalShiftsResult.error;

    const profileById = new Map((profilesResult.data ?? []).map((profile: any) => [profile.id, profile]));
    const links = linksResult.data ?? [];
    const hours = hoursResult.data ?? [];
    const professionalShifts = professionalShiftsResult.data ?? [];

    const team: TeamMember[] = professionals.map((row: any) => {
      const membership = memberships.find((member: any) => member.id === row.member_id);
      const profile: any = membership ? profileById.get(membership.user_id) : null;
      const memberHours = hours.filter((hour: any) => hour.professional_id === row.id);
      const memberShifts = professionalShifts.filter((shift: any) => shift.professional_id === row.id);
      const scheduleRows = memberShifts.length ? memberShifts : memberHours;
      const workSchedule = scheduleRows.length
        ? WEEKDAYS.map((day) => {
            const shifts = scheduleRows
              .filter((item: any) => item.weekday === day.dayIndex && (item.is_working === undefined || item.is_working) && item.starts_at && item.ends_at)
              .sort((a: any, b: any) => String(a.starts_at).localeCompare(String(b.starts_at)))
              .map((item: any) => ({
                startTime: String(item.starts_at).slice(0, 5),
                endTime: String(item.ends_at).slice(0, 5),
              }));
            return {
              ...day,
              active: shifts.length > 0,
              startTime: shifts[0]?.startTime ?? '',
              endTime: shifts[shifts.length - 1]?.endTime ?? '',
              shifts,
            };
          })
        : defaultWorkSchedule();
      return {
        id: row.id,
        companyId,
        membershipId: membership?.id,
        name: row.display_name,
        phone: row.phone ?? profile?.phone ?? '',
        email: membership?.user_id === currentUser.id ? currentUser.email : '',
        avatarUrl: row.image_url ?? '',
        role: mapRole(membership?.role),
        defaultCommissionPercent: Number(row.default_commission_percent),
        serviceIds: links.filter((link: any) => link.professional_id === row.id).map((link: any) => link.service_id),
        workSchedule,
        active: row.is_active,
        colorToken: row.color ?? '#18181B',
      };
    });

    const serviceLinks = links;
    const services: ServiceItem[] = (servicesResult.data ?? []).map((row: any) => ({
      id: row.id,
      companyId: row.company_id,
      name: row.name,
      description: row.description ?? '',
      price: Number(row.price),
      durationMinutes: row.duration_minutes,
      defaultCommissionPercent: row.commission_percent == null ? 0 : Number(row.commission_percent),
      professionalIds: serviceLinks.filter((link: any) => link.service_id === row.id).map((link: any) => link.professional_id),
      active: row.is_active,
      imageUrl: row.image_url ?? undefined,
    }));

    const clients: Client[] = (clientsResult.data ?? []).map((row: any) => ({
      id: row.id,
      companyId: row.company_id,
      name: row.full_name,
      phone: row.phone ?? '',
      email: row.email ?? undefined,
      preferredProfessionalId: row.preferred_professional_id ?? undefined,
      totalVisits: 0,
      notes: row.notes ?? '',
      history: [],
    }));

    const dbSettings = settingsResult.data;
    const settings: CompanySettings = {
      ...INITIAL_SETTINGS,
      company: {
        ...INITIAL_SETTINGS.company,
        ...company,
        id: companyResult.data.id,
        name: companyResult.data.name,
        tradeName: companyResult.data.legal_name || companyResult.data.name,
        phone: companyResult.data.phone || '',
        email: companyResult.data.email || '',
        cnpj: companyResult.data.cnpj || '',
        address: companyResult.data.address || '',
        cityState: companyResult.data.city_state || '',
        timezone: companyResult.data.timezone || company.timezone,
        attendanceMode: companyResult.data.attendance_mode === 'queue' ? 'queue' : 'appointment',
      },
      openingHours: businessHoursResult.data?.length
        ? WEEKDAYS.map((day) => {
            const row = businessHoursResult.data.find((item: any) => item.weekday === day.dayIndex);
            return {
              ...day,
              active: row?.is_open ?? false,
              startTime: row?.is_open ? String(row.opens_at ?? '').slice(0, 5) : '',
              endTime: row?.is_open ? String(row.closes_at ?? '').slice(0, 5) : '',
            };
          })
        : INITIAL_SETTINGS.openingHours,
      bookingRules: {
        ...INITIAL_SETTINGS.bookingRules,
        slotIntervalMinutes: (dbSettings?.slot_interval_minutes ?? INITIAL_SETTINGS.bookingRules.slotIntervalMinutes) as 15 | 30 | 60,
        minAdvanceHours: Math.round((dbSettings?.min_booking_notice_minutes ?? 60) / 60),
        maxAdvanceDays: dbSettings?.max_booking_days_ahead ?? 60,
        cancellationNoticeHours: dbSettings?.cancellation_notice_hours ?? 2,
        requireClientPhoneConfirmation: dbSettings?.require_client_phone_confirmation ?? INITIAL_SETTINGS.bookingRules.requireClientPhoneConfirmation,
        allowSimultaneousPerProfessional: dbSettings?.allow_simultaneous_per_professional ?? INITIAL_SETTINGS.bookingRules.allowSimultaneousPerProfessional,
      },
      whatsapp: { ...INITIAL_SETTINGS.whatsapp, ...(dbSettings?.whatsapp ?? {}) },
      preferences: { ...INITIAL_SETTINGS.preferences, ...(dbSettings?.preferences ?? {}) },
    };

    const clientById = new Map((clientsResult.data ?? []).map((row: any) => [row.id, row]));
    const itemsByAppointment = new Map<string, any[]>();
    for (const item of appointmentItemsResult.data ?? []) {
      const current = itemsByAppointment.get(item.appointment_id) ?? [];
      current.push(item);
      itemsByAppointment.set(item.appointment_id, current);
    }
    const timezone = settings.company.timezone || 'America/Sao_Paulo';
    const paidByAppointment = new Map<string, number>();
    for (const payment of paymentsResult.data ?? []) {
      paidByAppointment.set(payment.appointment_id, (paidByAppointment.get(payment.appointment_id) ?? 0) + Number(payment.amount));
    }
    const appointments: Appointment[] = (appointmentsResult.data ?? []).map((row: any) => {
      const item = (itemsByAppointment.get(row.id) ?? [])[0];
      const clientRow: any = row.client_id ? clientById.get(row.client_id) : null;
      const dateTime = dateTimePartsInZone(row.starts_at, timezone);
      return {
        id: row.id,
        companyId: row.company_id,
        date: dateTime.date,
        startTime: dateTime.time,
        durationMinutes: item?.duration_minutes_snapshot ?? Math.max(
          1, Math.round((new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()) / 60000)
        ),
        clientId: row.client_id ?? '',
        clientName: clientRow?.full_name ?? 'Cliente não encontrado',
        clientPhone: clientRow?.phone ?? '',
        professionalId: row.professional_id,
        serviceId: item?.service_id ?? '',
        serviceName: item?.service_name_snapshot ?? 'Serviço',
        price: Number((Number(row.total_amount ?? 0) - Number(row.total_discount ?? 0)).toFixed(2)),
        commissionPercent: Number(item?.commission_percent_snapshot ?? 0),
        status: DB_TO_UI_APPOINTMENT_STATUS[row.status] ?? 'agendado',
        notes: row.notes ?? undefined,
        amountPaid: Number((paidByAppointment.get(row.id) ?? 0).toFixed(2)),
        remainingDue: Math.max(0, Number((Number(row.total_amount ?? 0) - Number(row.total_discount ?? 0) - (paidByAppointment.get(row.id) ?? 0)).toFixed(2))),
        cashRecorded: (paidByAppointment.get(row.id) ?? 0) >= Number(row.total_amount ?? 0) - Number(row.total_discount ?? 0) - 0.009,
      };
    });

    const clientsWithHistory: Client[] = clients.map((client) => {
      const history = appointments
        .filter((appointment) => appointment.clientId === client.id)
        .map((appointment) => ({
          id: appointment.id,
          date: appointment.date,
          serviceName: appointment.serviceName,
          professionalName: team.find((member) => member.id === appointment.professionalId)?.name ?? 'Profissional',
          amount: appointment.price,
          status: appointment.status,
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      const completedVisits = history.filter((visit) => visit.status === 'concluido');
      return {
        ...client,
        history,
        totalVisits: completedVisits.length,
        lastVisitDate: completedVisits[0]?.date,
      };
    });

    const cashEntries: CashEntry[] = (cashEntriesResult.data ?? []).map((row: any) => {
      const occurred = dateTimePartsInZone(row.occurred_at, timezone);
      return {
        id: row.id,
        companyId: row.company_id,
        type: row.entry_type === 'income' ? 'entrada' : 'saida',
        description: row.description ?? row.category,
        category: row.category,
        amount: Number(row.amount),
        paymentMethod: DB_TO_UI_PAYMENT_METHOD[row.payment_method] ?? 'outro',
        occurredAt: `${occurred.date} ${occurred.time}`,
        recordedByUserId: row.recorded_by,
        recordedByName: row.recorded_by === currentUser.id ? currentUser.name : 'Equipe',
        appointmentId: row.appointment_id ?? undefined,
        status: 'lancado',
      };
    });

    const paidByCommission = new Map<string, number>();
    for (const item of commissionPayoutItemsResult.data ?? []) {
      paidByCommission.set(item.commission_entry_id, (paidByCommission.get(item.commission_entry_id) ?? 0) + Number(item.amount));
    }
    const appointmentById = new Map<string, Appointment>(appointments.map((appointment) => [appointment.id, appointment] as const));
    const itemById = new Map<string, any>((appointmentItemsResult.data ?? []).map((item: any) => [item.id, item] as const));
    const commissionEntries: CommissionEntry[] = (commissionEntriesResult.data ?? []).map((row: any) => {
      const appointment = appointmentById.get(row.appointment_id);
      const item: any = itemById.get(row.appointment_item_id);
      const paidAmount = Number((paidByCommission.get(row.id) ?? 0).toFixed(2));
      const commissionAmount = Number(row.amount);
      return {
        id: row.id,
        professionalId: row.professional_id,
        professionalName: team.find((member) => member.id === row.professional_id)?.name ?? 'Profissional',
        appointmentId: row.appointment_id,
        appointmentDate: appointment?.date ?? '',
        serviceName: item?.service_name_snapshot ?? 'Serviço',
        amount: commissionAmount,
        paidAmount,
        remainingAmount: Math.max(0, Number((commissionAmount - paidAmount).toFixed(2))),
        commissionPercent: Number(row.commission_percent),
        status: row.status,
        createdAt: row.created_at,
      };
    });
    const cashEntryById = new Map<string, any>((cashEntriesResult.data ?? []).map((row: any) => [row.id, row] as const));
    const commissionPayouts: CommissionPayout[] = (commissionPayoutsResult.data ?? []).map((row: any) => {
      const cash: any = cashEntryById.get(row.cash_entry_id);
      return {
        id: row.id,
        professionalId: row.professional_id,
        professionalName: team.find((member) => member.id === row.professional_id)?.name ?? 'Profissional',
        amount: Number(cash?.amount ?? 0),
        paymentMethod: DB_TO_UI_PAYMENT_METHOD[cash?.payment_method] ?? 'outro',
        paidAt: (() => { const paid = dateTimePartsInZone(row.paid_at, timezone); return `${paid.date} ${paid.time}`; })(),
        notes: row.notes ?? undefined,
      };
    });

    return { settings, team, services, clients: clientsWithHistory, appointments, cashEntries, commissionEntries, commissionPayouts };
  },

  async saveSettings(companyId: string, settings: CompanySettings): Promise<void> {
    const client = requireSupabase();

    const { error: companyError } = await client.from('companies').update({
      name: settings.company.name.trim(),
      legal_name: settings.company.tradeName.trim() || null,
      phone: settings.company.phone.trim() || null,
      email: settings.company.email.trim() || null,
      cnpj: settings.company.cnpj.trim() || null,
      address: settings.company.address.trim() || null,
      city_state: settings.company.cityState.trim() || null,
      attendance_mode: settings.company.attendanceMode,
    }).eq('id', companyId);
    if (companyError) throw companyError;

    const { error: settingsError } = await client.from('company_settings').upsert({
      company_id: companyId,
      min_booking_notice_minutes: Math.max(0, settings.bookingRules.minAdvanceHours) * 60,
      max_booking_days_ahead: settings.bookingRules.maxAdvanceDays,
      cancellation_notice_hours: settings.bookingRules.cancellationNoticeHours,
      slot_interval_minutes: settings.bookingRules.slotIntervalMinutes,
      require_client_phone_confirmation: settings.bookingRules.requireClientPhoneConfirmation,
      allow_simultaneous_per_professional: settings.bookingRules.allowSimultaneousPerProfessional,
      whatsapp: settings.whatsapp,
      preferences: settings.preferences,
    }, { onConflict: 'company_id' });
    if (settingsError) throw settingsError;

    const { error: hoursError } = await client.from('business_hours').upsert(
      settings.openingHours.map((day) => ({
        company_id: companyId,
        weekday: day.dayIndex,
        is_open: day.active,
        opens_at: day.active ? day.startTime || null : null,
        closes_at: day.active ? day.endTime || null : null,
        break_starts_at: null,
        break_ends_at: null,
      })),
      { onConflict: 'company_id,weekday' }
    );
    if (hoursError) throw hoursError;
  },

  async saveService(companyId: string, service: ServiceItem): Promise<void> {
    const client = requireSupabase();
    const payload = {
      company_id: companyId,
      name: service.name.trim(),
      description: service.description.trim() || null,
      duration_minutes: service.durationMinutes,
      price: service.price,
      commission_percent: service.defaultCommissionPercent,
      is_active: service.active,
      image_url: service.imageUrl || null,
    };
    const result = service.id && isUuid(service.id)
      ? await client.from('services').update(payload).eq('id', service.id).eq('company_id', companyId).select('id').single()
      : await client.from('services').insert(payload).select('id').single();
    if (result.error) throw result.error;

    const { error: deleteError } = await client.from('professional_services').delete()
      .eq('company_id', companyId).eq('service_id', result.data.id);
    if (deleteError) throw deleteError;
    if (service.professionalIds.length) {
      const { error: linkError } = await client.from('professional_services').insert(
        service.professionalIds.map((professionalId) => ({
          company_id: companyId,
          service_id: result.data.id,
          professional_id: professionalId,
        }))
      );
      if (linkError) throw linkError;
    }
  },

  async setServiceActive(companyId: string, serviceId: string, active: boolean): Promise<void> {
    const { error } = await requireSupabase().from('services')
      .update({ is_active: active }).eq('id', serviceId).eq('company_id', companyId);
    if (error) throw error;
  },

  async saveTeamMember(companyId: string, member: TeamMember): Promise<void> {
    const client = requireSupabase();
    const payload = {
      company_id: companyId,
      display_name: member.name.trim(),
      phone: member.phone.trim() || null,
      image_url: member.avatarUrl || null,
      color: member.colorToken || null,
      default_commission_percent: member.defaultCommissionPercent,
      is_active: member.active,
    };
    const result = member.id && isUuid(member.id)
      ? await client.from('professionals').update(payload).eq('id', member.id).eq('company_id', companyId).select('id').single()
      : await client.from('professionals').insert(payload).select('id').single();
    if (result.error) throw result.error;
    const professionalId = result.data.id;

    const { error: deleteServicesError } = await client.from('professional_services').delete()
      .eq('company_id', companyId).eq('professional_id', professionalId);
    if (deleteServicesError) throw deleteServicesError;
    if (member.serviceIds.length) {
      const { error } = await client.from('professional_services').insert(member.serviceIds.map((serviceId) => ({
        company_id: companyId, professional_id: professionalId, service_id: serviceId,
      })));
      if (error) throw error;
    }

    // A nova tabela guarda todos os turnos. A tabela antiga recebe o primeiro turno
    // de cada dia para manter compatibilidade com versões anteriores do aplicativo.
    const shiftRows = member.workSchedule.flatMap((day) =>
      (day.shifts ?? (day.active && day.startTime && day.endTime
        ? [{ startTime: day.startTime, endTime: day.endTime }]
        : [])).map((shift) => ({
          company_id: companyId,
          professional_id: professionalId,
          weekday: day.dayIndex,
          starts_at: shift.startTime,
          ends_at: shift.endTime,
        }))
    );

    const { error: deleteShiftsError } = await client.from('professional_work_shifts')
      .delete().eq('company_id', companyId).eq('professional_id', professionalId);
    if (deleteShiftsError) throw deleteShiftsError;

    if (shiftRows.length) {
      const { error: shiftsError } = await client.from('professional_work_shifts').insert(shiftRows);
      if (shiftsError) throw shiftsError;
    }

    const legacyRows = member.workSchedule.map((day) => {
      const firstShift = (day.shifts ?? [])[0] ?? (day.active && day.startTime && day.endTime
        ? { startTime: day.startTime, endTime: day.endTime }
        : null);
      return {
        company_id: companyId,
        professional_id: professionalId,
        weekday: day.dayIndex,
        is_working: Boolean(firstShift),
        starts_at: firstShift?.startTime ?? null,
        ends_at: firstShift?.endTime ?? null,
        break_starts_at: null,
        break_ends_at: null,
      };
    });
    const { error: legacyHoursError } = await client.from('professional_hours').upsert(
      legacyRows, { onConflict: 'professional_id,weekday' }
    );
    if (legacyHoursError) throw legacyHoursError;
  },

  async setTeamMemberActive(companyId: string, professionalId: string, active: boolean): Promise<void> {
    const { error } = await requireSupabase().from('professionals')
      .update({ is_active: active }).eq('id', professionalId).eq('company_id', companyId);
    if (error) throw error;
  },

  async addCashEntry(
    companyId: string,
    entry: Omit<CashEntry, 'id' | 'companyId' | 'recordedByUserId' | 'recordedByName'>
  ): Promise<void> {
    const client = requireSupabase();
    const { data: companyRow, error: companyError } = await client.from('companies').select('timezone').eq('id', companyId).single();
    if (companyError) throw companyError;
    const [date, time] = entry.occurredAt.split(' ');
    const occurredAt = dateTimeToIsoInZone(date, time || '12:00', companyRow.timezone || 'America/Sao_Paulo');
    const { error } = await client.from('cash_entries').insert({
      company_id: companyId,
      entry_type: entry.type === 'entrada' ? 'income' : 'expense',
      category: entry.category.trim() || 'Geral',
      amount: entry.amount,
      payment_method: UI_TO_DB_PAYMENT_METHOD[entry.paymentMethod],
      occurred_at: occurredAt,
      description: entry.description.trim(),
      source: 'manual',
    });
    if (error) throw error;
  },

  async recordAppointmentPayments(companyId: string, appointmentId: string, payments: PaymentSplit[]): Promise<void> {
    const normalized = payments.map((payment) => ({
      amount: Number(payment.amount.toFixed(2)),
      method: UI_TO_DB_PAYMENT_METHOD[payment.method],
    }));
    const { data, error } = await requireSupabase().rpc('record_appointment_payments', {
      p_company_id: companyId,
      p_appointment_id: appointmentId,
      p_payments: normalized,
      p_notes: null,
    });
    if (error) throw error;
    if (!data) throw new Error('O recebimento não foi confirmado pelo banco.');
  },

  async recordCommissionPayout(
    companyId: string,
    professionalId: string,
    commissionEntryIds: string[],
    method: PaymentSplit['method'],
    amount: number,
    notes?: string
  ): Promise<void> {
    const { data, error } = await requireSupabase().rpc('record_commission_payout', {
      p_company_id: companyId,
      p_professional_id: professionalId,
      p_commission_entry_ids: commissionEntryIds,
      p_method: UI_TO_DB_PAYMENT_METHOD[method],
      p_amount: Number(amount.toFixed(2)),
      p_notes: notes?.trim() || null,
    });
    if (error) throw error;
    if (!data) throw new Error('O pagamento da comissão não foi confirmado pelo banco.');
  },

  async saveClient(companyId: string, clientData: Client): Promise<Client> {
    const client = requireSupabase();
    const payload = {
      company_id: companyId,
      full_name: clientData.name.trim(),
      phone: clientData.phone.trim() || null,
      email: clientData.email?.trim() || null,
      notes: clientData.notes.trim() || null,
      preferred_professional_id: clientData.preferredProfessionalId || null,
    };
    const result = clientData.id && isUuid(clientData.id)
      ? await client.from('clients').update(payload).eq('id', clientData.id).eq('company_id', companyId).select('id').single()
      : await client.from('clients').insert(payload).select('id').single();
    if (result.error) throw result.error;
    return { ...clientData, id: result.data.id, companyId };
  },

  async createAppointment(
    companyId: string,
    appointment: Omit<Appointment, 'id' | 'companyId'>
  ): Promise<string> {
    const client = requireSupabase();
    const { data: companyRow, error: companyError } = await client
      .from('companies').select('timezone').eq('id', companyId).single();
    if (companyError) throw companyError;
    const startsAt = dateTimeToIsoInZone(
      appointment.date,
      appointment.startTime,
      companyRow.timezone || 'America/Sao_Paulo'
    );
    const { data, error } = await client.rpc('create_appointment_with_item', {
      p_company_id: companyId,
      p_client_id: appointment.clientId,
      p_professional_id: appointment.professionalId,
      p_service_id: appointment.serviceId,
      p_starts_at: startsAt,
      p_notes: appointment.notes ?? null,
    });
    if (error) throw error;
    if (!data) throw new Error('O agendamento não retornou um identificador.');
    return data as string;
  },

  async rescheduleAppointment(
    companyId: string,
    appointment: Appointment
  ): Promise<void> {
    const client = requireSupabase();
    const { data: companyRow, error: companyError } = await client
      .from('companies').select('timezone').eq('id', companyId).single();
    if (companyError) throw companyError;
    const startsAt = dateTimeToIsoInZone(
      appointment.date,
      appointment.startTime,
      companyRow.timezone || 'America/Sao_Paulo'
    );
    const { data, error } = await client.rpc('reschedule_appointment', {
      p_company_id: companyId,
      p_appointment_id: appointment.id,
      p_professional_id: appointment.professionalId,
      p_starts_at: startsAt,
      p_notes: appointment.notes ?? null,
    });
    if (error) throw error;
    if (!data) throw new Error('O reagendamento não foi confirmado pelo banco.');
  },

  async updateAppointmentStatus(
    companyId: string,
    appointmentId: string,
    status: Appointment['status']
  ): Promise<void> {
    const dbStatus = UI_TO_DB_APPOINTMENT_STATUS[status];
    const { error } = await requireSupabase().from('appointments')
      .update({
        status: dbStatus,
        cancellation_reason: status === 'cancelado' ? 'Cancelado pela equipe' : null,
      })
      .eq('id', appointmentId)
      .eq('company_id', companyId);
    if (error) throw error;
  },

  async cancelAppointment(companyId: string, appointmentId: string): Promise<void> {
    const { error } = await requireSupabase().from('appointments')
      .update({ status: 'cancelled', cancellation_reason: 'Cancelado pela equipe' })
      .eq('id', appointmentId)
      .eq('company_id', companyId);
    if (error) throw error;
  },
};
