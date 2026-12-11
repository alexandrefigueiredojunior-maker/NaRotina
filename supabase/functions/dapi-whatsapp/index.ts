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

async function readProviderPayload(response: Response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { raw }; }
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
    if (!/^[0-9a-f-]{36}$/i.test(companyId) || !["status", "qr", "connect", "send", "configure_webhook"].includes(action)) {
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

    let { data: integration, error: integrationError } = await admin.from("company_whatsapp_integrations")
      .select("instance_name,status")
      .eq("company_id", companyId)
      .maybeSingle();
    if (integrationError) throw integrationError;

    // O primeiro clique provisiona a sessão da própria empresa; o cliente não depende do suporte.
    if (!integration?.instance_name && action === "connect") {
      const instanceName = `narotina-${companyId.replace(/-/g, "")}`;
      const { data: createdIntegration, error: createIntegrationError } = await admin
        .from("company_whatsapp_integrations")
        .insert({ company_id: companyId, instance_name: instanceName, status: "not_connected" })
        .select("instance_name,status")
        .single();

      if (createIntegrationError?.code === "23505") {
        const { data: existingIntegration, error: retryLookupError } = await admin
          .from("company_whatsapp_integrations")
          .select("instance_name,status")
          .eq("company_id", companyId)
          .single();
        if (retryLookupError) throw retryLookupError;
        integration = existingIntegration;
      } else if (createIntegrationError) {
        throw createIntegrationError;
      } else {
        integration = createdIntegration;
      }
    }

    if (!integration?.instance_name) {
      if (action === "status") return json({ configured: false, status: "not_connected", connectedPhone: null });
      return json({ error: "Não foi possível preparar a conexão desta barbearia." }, 500);
    }

    const baseUrl = (Deno.env.get("DAPI_BASE_URL") ?? "https://api.d-api.cloud").replace(/\/$/, "");
    const sessionId = encodeURIComponent(integration.instance_name);

    if (action === "send") {
      const to = String(body.to ?? "").replace(/\D/g, "");
      const message = String(body.message ?? "").trim();
      if (!/^\d{10,15}$/.test(to)) return json({ error: "Informe um WhatsApp válido com DDI e DDD." }, 400);
      if (!message || message.length > 4000) return json({ error: "A mensagem deve ter entre 1 e 4.000 caracteres." }, 400);
      if (integration.status !== "connected") return json({ error: "Conecte o WhatsApp da barbearia antes de enviar mensagens." }, 409);

      const response = await fetch(`${baseUrl}/api/v1/messages/send/text`, {
        method: "POST",
        headers: { Authorization: dapiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId: integration.instance_name, to, text: message }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = await readProviderPayload(response);
      if (!response.ok) {
        console.error("[dapi-whatsapp] send failed", { status: response.status, companyId });
        return json({ error: "A D-API recusou o envio da mensagem.", providerStatus: response.status }, 502);
      }
      return json({ sent: true, provider: payload });
    }

    const webhookToken = Deno.env.get("DAPI_WEBHOOK_TOKEN") ?? "";
    const webhookUrl = webhookToken.length >= 32
      ? `${supabaseUrl.endsWith("/") ? supabaseUrl.slice(0, -1) : supabaseUrl}/functions/v1/dapi-whatsapp-webhook/${encodeURIComponent(webhookToken)}`
      : "";

    if (action === "configure_webhook") {
      if (!webhookUrl) return json({ error: "Configure o segredo DAPI_WEBHOOK_TOKEN no backend (mínimo 32 caracteres)." }, 503);
      const response = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}/webhook-config`, {
        method: "POST",
        headers: { Authorization: dapiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          enabled: true,
          type: "per_event",
          events: {
            "messages.received": { enabled: true, webhookUrl },
            "messages.sent": { enabled: true, webhookUrl },
            "message.delivered": { enabled: true, webhookUrl },
            "message.read": { enabled: true, webhookUrl },
            "connection.status": { enabled: true, webhookUrl },
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = await readProviderPayload(response);
      if (!response.ok) {
        console.error("[dapi-whatsapp] webhook configuration failed", { status: response.status, companyId });
        return json({ error: "Não foi possível configurar o webhook na D-API.", providerStatus: response.status }, 502);
      }
      return json({ configured: true, webhook: payload });
    }

    if (action === "connect") {
      if (!webhookUrl) return json({ error: "Configure o segredo DAPI_WEBHOOK_TOKEN no backend (mínimo 32 caracteres)." }, 503);

      // Primeiro consulta a sessão. Se ainda não existir na D-API, cria uma sessão QR.
      let sessionResponse = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}`, {
        method: "GET",
        headers: { Authorization: dapiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      let sessionPayload = await readProviderPayload(sessionResponse);

      if (sessionResponse.status === 404) {
        sessionResponse = await fetch(`${baseUrl}/api/v1/sessions`, {
          method: "POST",
          headers: { Authorization: dapiKey, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            sessionId: integration.instance_name,
            type: "unofficial",
            webhookUrl,
          }),
          signal: AbortSignal.timeout(20000),
        });
        sessionPayload = await readProviderPayload(sessionResponse);
      }

      if (!sessionResponse.ok) {
        console.error("[dapi-whatsapp] session create/read failed", { status: sessionResponse.status, companyId });
        return json({
          error: sessionResponse.status === 409
            ? "A sessão já existe na D-API, mas não foi possível consultá-la. Atualize o status e tente novamente."
            : "A D-API não conseguiu criar ou consultar a sessão.",
          providerStatus: sessionResponse.status,
        }, 502);
      }

      const getSessionStatus = (payload: any) => {
        const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
        const session = data?.session && typeof data.session === "object" ? data.session : data;
        return String(session?.status ?? session?.connectionStatus ?? data?.status ?? "").trim().toLowerCase();
      };

      let providerStatus = getSessionStatus(sessionPayload);
      if (providerStatus === "disconnected") {
        const reconnectResponse = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}/connect`, {
          method: "GET",
          headers: { Authorization: dapiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(15000),
        });
        const reconnectPayload = await readProviderPayload(reconnectResponse);
        if (!reconnectResponse.ok) {
          console.error("[dapi-whatsapp] reconnect failed", { status: reconnectResponse.status, companyId });
          return json({ error: "A D-API não conseguiu reabrir a sessão.", providerStatus: reconnectResponse.status }, 502);
        }
        providerStatus = getSessionStatus(reconnectPayload) || "connecting";
      }

      // Garante que todos os eventos sejam enviados ao mesmo webhook central.
      const webhookResponse = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}/webhook-config`, {
        method: "POST",
        headers: { Authorization: dapiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          enabled: true,
          type: "per_event",
          events: {
            "messages.received": { enabled: true, webhookUrl },
            "messages.sent": { enabled: true, webhookUrl },
            "message.delivered": { enabled: true, webhookUrl },
            "message.read": { enabled: true, webhookUrl },
            "connection.status": { enabled: true, webhookUrl },
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!webhookResponse.ok) {
        const webhookError = await readProviderPayload(webhookResponse);
        console.error("[dapi-whatsapp] webhook setup during connect failed", { status: webhookResponse.status, companyId });
        return json({ error: "A sessão foi criada, mas não foi possível configurar o recebimento de eventos na D-API.", providerStatus: webhookResponse.status, details: webhookError }, 502);
      }

      if (providerStatus === "connected") {
        const data = sessionPayload?.data && typeof sessionPayload.data === "object" ? sessionPayload.data : sessionPayload;
        const phone = data?.phoneNumber ?? data?.phone ?? data?.connectedPhone ?? null;
        const { error: updateError } = await admin.from("company_whatsapp_integrations").update({
          status: "connected",
          ...(typeof phone === "string" ? { connected_phone: phone } : {}),
          last_status_at: new Date().toISOString(),
          last_connected_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }).eq("company_id", companyId);
        if (updateError) throw updateError;
        return json({ configured: true, status: "connected", connectedPhone: typeof phone === "string" ? phone : null });
      }

      const qrResponse = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}/qr`, {
        method: "GET",
        headers: { Authorization: dapiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      const qrPayload = await readProviderPayload(qrResponse);
      if (!qrResponse.ok && qrResponse.status !== 409) {
        console.error("[dapi-whatsapp] QR request failed", { status: qrResponse.status, companyId });
        return json({ error: "A sessão foi iniciada, mas não foi possível consultar o QR Code.", providerStatus: qrResponse.status }, 502);
      }

      const qrData = qrPayload?.data && typeof qrPayload.data === "object" ? qrPayload.data : qrPayload;
      const qrImage = qrData?.qrCodeImage ?? null;
      const currentStatus = getSessionStatus(qrPayload) || providerStatus || "connecting";
      const persistStatus = currentStatus === "connected" ? "connected" : "connecting";
      const { error: updateError } = await admin.from("company_whatsapp_integrations").update({
        status: persistStatus,
        last_status_at: new Date().toISOString(),
        ...(persistStatus === "connected" ? { last_connected_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      }).eq("company_id", companyId);
      if (updateError) throw updateError;

      return json({
        configured: true,
        status: persistStatus,
        qrCodeImage: typeof qrImage === "string" ? qrImage : null,
        qrPending: typeof qrImage !== "string",
      });
    }

    const endpoint = action === "qr"
      ? `${baseUrl}/api/v1/sessions/${sessionId}/qr`
      : `${baseUrl}/api/v1/sessions/${sessionId}`;
    const dapiResponse = await fetch(endpoint, {
      method: "GET",
      headers: { Authorization: dapiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    const payload = await readProviderPayload(dapiResponse);
    if (!dapiResponse.ok) {
      console.error("[dapi-whatsapp] provider error", { status: dapiResponse.status, companyId });
      return json({ error: "A D-API não conseguiu atender à solicitação.", providerStatus: dapiResponse.status }, 502);
    }

    if (action === "qr") {
      const qrData = payload?.data && typeof payload.data === "object" ? payload.data : {};
      const qrImage = qrData.qrCodeImage ?? payload.qrCodeImage;
      if (typeof qrImage !== "string") return json({ error: "A D-API ainda não disponibilizou o QR Code. Atualize em alguns segundos." }, 409);
      return json({ qrCodeImage: qrImage, status: String(qrData.status ?? payload.status ?? "connecting").toLowerCase() });
    }

    const providerData = payload?.data && typeof payload.data === "object" ? payload.data : {};
    const sessionData = providerData.session && typeof providerData.session === "object" ? providerData.session : {};
    const rawStatus = sessionData.status ?? providerData.status ?? payload.status ?? providerData.connectionStatus ?? payload.connectionStatus;
    const providerStatus = typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "";
    const rawPhone = sessionData.phoneNumber ?? providerData.phoneNumber ?? payload.phoneNumber ??
      sessionData.phone ?? providerData.phone ?? payload.phone ?? providerData.connectedPhone ?? payload.connectedPhone;
    const connectedPhone = typeof rawPhone === "string" ? rawPhone : null;
    const validStatuses = ["not_connected", "connecting", "connected", "disconnected", "logged_out", "error"];
    const normalizedStatus = validStatuses.includes(providerStatus) ? providerStatus : null;

    if (normalizedStatus) {
      const { error: updateError } = await admin.from("company_whatsapp_integrations").update({
        status: normalizedStatus,
        ...(connectedPhone ? { connected_phone: connectedPhone } : {}),
        last_status_at: new Date().toISOString(),
        ...(normalizedStatus === "connected" ? { last_connected_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      }).eq("company_id", companyId);
      if (updateError) throw updateError;
    }

    // Não reutiliza um status antigo do banco se a D-API não reconhecer o retorno.
    return json({
      configured: true,
      status: normalizedStatus ?? "error",
      connectedPhone,
      providerStatus: providerStatus || null,
      statusRecognized: normalizedStatus !== null,
    });
  } catch (error) {
    console.error("[dapi-whatsapp] unexpected error", error instanceof Error ? error.message : String(error));
    return json({ error: "Não foi possível concluir a operação do WhatsApp." }, 500);
  }
});
