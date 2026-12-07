import {
  Appointment,
  CashEntry,
  Client,
  CompanySettings,
  ServiceItem,
  TeamMember,
} from '../types/domain';
import {
  INITIAL_APPOINTMENTS,
  INITIAL_CASH_ENTRIES,
  INITIAL_CLIENTS,
  INITIAL_SERVICES,
  INITIAL_SETTINGS,
  INITIAL_TEAM,
} from '../data/demoData';
import { getSupabaseConfig } from './supabaseClient';

/**
 * Interface de serviço multiempresa preparada para integração futura com Supabase.
 * Todos os métodos recebem `companyId` para garantir isolamento por empresa.
 * Nesta fase de interface inicial, opera com dados demonstrativos em memória.
 */
export interface WorkspaceSnapshot {
  settings: CompanySettings;
  team: TeamMember[];
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  cashEntries: CashEntry[];
}

export const narotinaService = {
  getIntegrationStatus() {
    const cfg = getSupabaseConfig();
    return {
      provider: 'supabase' as const,
      configured: cfg.isConfigured,
      mode: cfg.isConfigured ? ('ready' as const) : ('demo' as const),
    };
  },

  async loadWorkspace(companyId: string): Promise<WorkspaceSnapshot> {
    // Em produção, as consultas ao Supabase filtrarão por `companyId` via RLS e contexto da sessão.
    await new Promise((resolve) => setTimeout(resolve, 260));

    return {
      settings: INITIAL_SETTINGS,
      team: INITIAL_TEAM.filter((item) => item.companyId === companyId),
      services: INITIAL_SERVICES.filter((item) => item.companyId === companyId),
      clients: INITIAL_CLIENTS.filter((item) => item.companyId === companyId),
      appointments: INITIAL_APPOINTMENTS.filter((item) => item.companyId === companyId),
      cashEntries: INITIAL_CASH_ENTRIES.filter((item) => item.companyId === companyId),
    };
  },
};
