import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sessão não encontrada." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  const dapiKey = Deno.env.get("DAPI_API_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Configuração do Supabase incompleta." }, 500);
  if (!dapiKey) return json({ error: "A chave da D-API ainda não foi configurada no backend." }, 503);

  const token = authorization.slice(7);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sessão inválida ou expirada." }, 401);

    const body = await req.json();
    const companyId = String(body.companyId ?? "");
    const action = String(body.action ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(companyId) || !["status", "qr"].includes(action)) {
      return json({ error: "Solicitação inválida." }, 400);
    }

    const { data: member, error: memberError } = await admin.from("company_members")
      .select("role, permissions, is_active")
      .eq("company_id", companyId)
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (memberError) throw memberError;
    const allowed = member?.is_active === true && (
      member.role === "owner" || member.permissions?.manage_settings === true
    );
    if (!allowed) return json({ error: "Você não tem permissão para gerenciar a conexão do WhatsApp." }, 403);

    const { data: integration, error: integrationError } = await admin.from("company_whatsapp_integrations")
      .select("instance_name")
      .eq("company_id", companyId)
      .maybeSingle();
    if (integrationError) throw integrationError;
    if (!integration?.instance_name) {
      if (action === "status") return json({ configured: false, status: "not_connected", connectedPhone: null });
      return json({ error: "A instância desta empresa ainda não foi cadastrada pelo suporte." }, 404);
    }

    const baseUrl = (Deno.env.get("DAPI_BASE_URL") ?? "https://api.d-api.cloud").replace(/\/$/, "");
    const endpoint = action === "qr"
      ? `${baseUrl}/api/v1/sessions/${encodeURIComponent(integration.instance_name)}/qr`
      : `${baseUrl}/api/v1/sessions/${encodeURIComponent(integration.instance_name)}`;
    const dapiResponse = await fetch(endpoint, {
      method: "GET",
      headers: { Authorization: dapiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    const raw = await dapiResponse.text();
    let payload: Record<string, unknown> = {};
    try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { raw }; }
    if (!dapiResponse.ok) {
      console.error("[dapi-whatsapp] provider error", { status: dapiResponse.status, companyId });
      return json({ error: "A D-API não conseguiu atender à solicitação.", providerStatus: dapiResponse.status }, 502);
    }

    if (action === "qr") {
      const qrImage = typeof payload.qrCodeImage === "string" ? payload.qrCodeImage : null;
      if (!qrImage) return json({ error: "A D-API ainda não disponibilizou o QR Code. Atualize em alguns segundos." }, 409);
      return json({ qrCodeImage: qrImage, status: String(payload.status ?? "connecting") });
    }

    const status = String(payload.status ?? "not_connected").toLowerCase();
    const connectedPhone = typeof payload.phone === "string" ? payload.phone : null;
    const normalizedStatus = ["connected", "connecting", "disconnected", "logged_out"].includes(status)
      ? status : "error";
    const { error: updateError } = await admin.from("company_whatsapp_integrations").update({
      status: normalizedStatus,
      connected_phone: connectedPhone,
      last_status_at: new Date().toISOString(),
      ...(normalizedStatus === "connected" ? { last_connected_at: new Date().toISOString() } : {}),
      updated_at: new Date().toISOString(),
    }).eq("company_id", companyId);
    if (updateError) throw updateError;

    return json({ configured: true, status: normalizedStatus, connectedPhone });
  } catch (error) {
    console.error("[dapi-whatsapp] unexpected error", error instanceof Error ? error.message : String(error));
    return json({ error: "Não foi possível consultar a conexão do WhatsApp." }, 500);
  }
});