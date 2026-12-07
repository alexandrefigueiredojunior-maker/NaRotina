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
 * Serviço temporário de demonstração.
 *
 * ATENÇÃO:
 * - Este serviço ainda NÃO consulta nem grava dados no Supabase.
 * - Os dados retornados abaixo são exclusivamente demonstrativos e ficam em memória.
 * - Ter VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY configurados não significa que
 *   a aplicação esteja integrada ao banco.
 * - A integração real será implementada após autenticação e criação das tabelas
 *   de clientes, agendamentos, caixa e configurações, com RLS.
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
      // Indica somente se as variáveis públicas existem no ambiente.
      configured: cfg.isConfigured,
      // O serviço abaixo continua usando dados de demonstração até a integração real.
      mode: 'demo' as const,
    };
  },

  async loadWorkspace(companyId: string): Promise<WorkspaceSnapshot> {
    // Simula o carregamento para permitir validar a interface sem dados reais.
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
