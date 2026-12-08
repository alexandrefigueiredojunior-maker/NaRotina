import { createClient } from '@supabase/supabase-js';

export interface SupabaseRuntimeConfig {
  url: string;
  publishableKey: string;
  isConfigured: boolean;
}

export function getSupabaseConfig(): SupabaseRuntimeConfig {
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const publishableKey = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();
  return { url, publishableKey, isConfigured: Boolean(url && publishableKey) };
}

const config = getSupabaseConfig();

export const supabase = config.isConfigured
  ? createClient(config.url, config.publishableKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    })
  : null;
