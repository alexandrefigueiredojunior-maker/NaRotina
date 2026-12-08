import { Company, CompanySettings, Appointment, CashEntry, Client, ServiceItem, TeamMember } from '../types/domain';
import { INITIAL_SETTINGS } from '../data/demoData';
import { supabase } from './supabaseClient';

export interface WorkspaceSnapshot {
  settings: CompanySettings;
  team: TeamMember[];
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  cashEntries: CashEntry[];
}

function requireSupabase() {
  if (!supabase) throw new Error('A conexão com o Supabase não está configurada.');
  return supabase;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export const narotinaService = {
  getIntegrationStatus() {
    return { provider: 'supabase' as const, configured: true, mode: 'operational' as const };
  },

  async loadWorkspace(companyId: string, company: Company): Promise<WorkspaceSnapshot> {
    const client = requireSupabase();
    const [servicesResult, clientsResult, settingsResult, linksResult] = await Promise.all([
      client.from('services').select('*').eq('company_id', companyId).order('display_order'),
      client.from('clients').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
      client.from('company_settings').select('*').eq('company_id', companyId).maybeSingle(),
      client.from('professional_services').select('professional_id, service_id').eq('company_id', companyId),
    ]);
    for (const result of [servicesResult, clientsResult, settingsResult, linksResult]) {
      if (result.error) throw result.error;
    }

    const serviceLinks = linksResult.data ?? [];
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
        tradeName: company.name,
      },
      bookingRules: {
        ...INITIAL_SETTINGS.bookingRules,
        slotIntervalMinutes: (dbSettings?.slot_interval_minutes ?? INITIAL_SETTINGS.bookingRules.slotIntervalMinutes) as 15 | 30 | 60,
        minAdvanceHours: Math.round((dbSettings?.min_booking_notice_minutes ?? 60) / 60),
        maxAdvanceDays: dbSettings?.max_booking_days_ahead ?? 60,
        cancellationNoticeHours: dbSettings?.cancellation_notice_hours ?? 2,
      },
    };

    return {
      settings,
      team: [],
      services,
      clients,
      appointments: [],
      cashEntries: [],
    };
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
    };
    const result = service.id && isUuid(service.id)
      ? await client.from('services').update(payload).eq('id', service.id).eq('company_id', companyId).select('id').single()
      : await client.from('services').insert(payload).select('id').single();
    if (result.error) throw result.error;
  },

  async setServiceActive(companyId: string, serviceId: string, active: boolean): Promise<void> {
    const { error } = await requireSupabase()
      .from('services')
      .update({ is_active: active })
      .eq('id', serviceId)
      .eq('company_id', companyId);
    if (error) throw error;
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
};
