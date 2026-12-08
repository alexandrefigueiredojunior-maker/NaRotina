import { Company, CompanySettings, Appointment, CashEntry, Client, ServiceItem, TeamMember } from '../types/domain';
import { INITIAL_SETTINGS } from '../data/demoData';

export interface WorkspaceSnapshot {
  settings: CompanySettings;
  team: TeamMember[];
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  cashEntries: CashEntry[];
}

/**
 * Nesta etapa, a autenticação e o vínculo da empresa são reais.
 * Os módulos operacionais ainda não foram conectados às tabelas; por isso
 * retornamos coleções vazias em vez de exibir os dados fictícios do protótipo.
 */
export const narotinaService = {
  getIntegrationStatus() {
    return { provider: 'supabase' as const, configured: true, mode: 'auth' as const };
  },

  async loadWorkspace(_companyId: string, company: Company): Promise<WorkspaceSnapshot> {
    return {
      settings: {
        ...INITIAL_SETTINGS,
        company: {
          ...INITIAL_SETTINGS.company,
          ...company,
          tradeName: company.name,
        },
      },
      team: [],
      services: [],
      clients: [],
      appointments: [],
      cashEntries: [],
    };
  },
};
