/**
 * Camada de configuração e preparação para o cliente Supabase.
 *
 * IMPORTANTE:
 * - Não armazene chaves secretas (service_role) no frontend.
 * - Utilize apenas variáveis públicas VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.
 * - O schema do banco Supabase existente será mapeado nos adaptadores de serviço
 *   sem criação ou alteração de tabelas pelo frontend.
 */

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
  isConfigured: boolean;
}

export function getSupabaseConfig(): SupabaseRuntimeConfig {
  const url = import.meta.env.VITE_SUPABASE_URL ?? '';
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

  return {
    url,
    anonKey,
    isConfigured: Boolean(url.trim() && anonKey.trim()),
  };
}

export interface MultiTenantContextHeader {
  companyId: string;
  userId: string;
}
