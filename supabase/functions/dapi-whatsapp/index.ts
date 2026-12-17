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

function extractSessionDetails(payload: any) {
  const objects: any[] = [];
  const seen = new Set<any>();
  const visit = (value: any, depth = 0) => {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 6) return;
    seen.add(value);
    objects.push(value);
    for (const key of ["data", "session", "payload", "connection", "instance", "result"]) visit(value[key], depth + 1);
  };
  visit(payload);
  const aliases: Record<string, string> = {
    ready: "connected", open: "connected", online: "connected", authenticated: "connected",
    scan_qr: "connecting", qr: "connecting", qr_pending: "connecting", waiting_for_qr: "connecting", initializing: "connecting", pending: "connecting",
    closed: "disconnected", offline: "disconnected", logout: "logged_out", loggedout: "logged_out",
  };
  let rawStatus: unknown = null;
  for (const object of [...objects].reverse()) {
    const candidate = object.status ?? object.connectionStatus ?? object.connection_state ?? object.connectionState ?? object.sessionStatus ?? object.state;
    if (typeof candidate === "string" && candidate.trim()) { rawStatus = candidate; break; }
  }
  let status = typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "";
  status = aliases[status] ?? status;
  if (!status) {
    for (const object of [...objects].reverse()) if (typeof object.connected === "boolean") { status = object.connected ? "connected" : "disconnected"; break; }
  }
  let phone: string | null = null;
  for (const object of [...objects].reverse()) {
    const candidate = object.phoneNumber ?? object.connectedPhone ?? object.phone ?? object.wid ?? object.me?.id;
    if (typeof candidate === "string" && candidate.trim()) { phone = candidate; break; }
  }
  return { status, phone };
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
    if (!/^[0-9a-f-]{36}$/i.test(companyId) || !["status", "qr", "connect", "disconnect", "send", "configure_webhook", "list_groups"].includes(action)) {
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

    // As instâncias são provisionadas manualmente na D-API e vinculadas à empresa
    // pelo instance_name cadastrado no Supabase. Esta função nunca cria instâncias.
    if (!integration?.instance_name?.trim()) {
      if (action === "status") return json({ configured: false, status: "not_connected", connectedPhone: null });
      return json({
        error: "Nenhuma instância da D-API foi cadastrada para esta barbearia. Cadastre o ID em company_whatsapp_integrations.instance_name.",
        code: "WHATSAPP_INSTANCE_NOT_CONFIGURED",
      }, 409);
    }

    const baseUrl = (Deno.env.get("DAPI_BASE_URL") ?? "https://api.d-api.cloud").replace(/\/$/, "");
    const sessionId = encodeURIComponent(integration.instance_name);

    if (action === "list_groups") {
      if (integration.status !== "connected") {
        return json({ error: "Conecte o WhatsApp antes de buscar os grupos." }, 409);
      }

      const response = await fetch(`${baseUrl}/api/v1/groups/list?sessionId=${sessionId}`, {
        method: "GET",
        headers: { Authorization: dapiKey, Accept: "application/json", "Cache-Control": "no-cache" },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const payload = await readProviderPayload(response);
      if (!response.ok) {
        console.error("[dapi-whatsapp] list groups failed", { status: response.status, companyId });
        return json({
          error: response.status === 404 || response.status === 405
            ? "A listagem de grupos não está disponível para esta conexão da D-API. Ela requer uma conexão não oficial por QR Code."
            : "A D-API não conseguiu listar os grupos desta conexão.",
          providerStatus: response.status,
        }, 502);
      }

      const candidates = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.groups)
            ? payload.groups
            : Array.isArray(payload?.data?.groups)
              ? payload.data.groups
              : [];
      const groups = candidates.map((group: any) => {
        const id = String(group?.id ?? group?.groupId ?? group?.jid ?? "").trim();
        const name = String(group?.name ?? group?.subject ?? group?.groupName ?? id).trim();
        return { id, name };
      }).filter((group: { id: string; name: string }) => group.id.endsWith("@g.us"));

      return json({ groups });
    }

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


    if (action === "disconnect") {
      const response = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}/disconnect`, {
        method: "POST",
        headers: { Authorization: dapiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      const payload = await readProviderPayload(response);
      if (!response.ok) {
        console.error("[dapi-whatsapp] disconnect failed", { status: response.status, companyId });
        return json({
          error: "A D-API não conseguiu desconectar o WhatsApp. A sessão foi mantida.",
          providerStatus: response.status,
        }, 502);
      }

      const { error: updateError } = await admin.from("company_whatsapp_integrations").update({
        status: "disconnected",
        last_status_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("company_id", companyId);
      if (updateError) throw updateError;

      return json({ configured: true, status: "disconnected", disconnected: true, provider: payload });
    }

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

      // Consulta exclusivamente a instância já cadastrada manualmente na D-API.
      const sessionResponse = await fetch(`${baseUrl}/api/v1/sessions/${sessionId}`, {
        method: "GET",
        headers: { Authorization: dapiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      const sessionPayload = await readProviderPayload(sessionResponse);

      if (sessionResponse.status === 404) {
        return json({
          error: "O ID cadastrado no Supabase não foi encontrado na D-API. Confira o instance_name e o ID da instância.",
          code: "WHATSAPP_INSTANCE_NOT_FOUND",
          providerStatus: 404,
        }, 409);
      }
      if (!sessionResponse.ok) {
        console.error("[dapi-whatsapp] session lookup failed", { status: sessionResponse.status, companyId });
        return json({
          error: "A D-API não conseguiu consultar a instância cadastrada.",
          providerStatus: sessionResponse.status,
        }, 502);
      }

      const sessionDetails = extractSessionDetails(sessionPayload);
      let providerStatus = sessionDetails.status;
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
        providerStatus = extractSessionDetails(reconnectPayload).status || "connecting";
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
        const phone = sessionDetails.phone;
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
      const currentStatus = extractSessionDetails(qrPayload).status || providerStatus || "connecting";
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
      headers: { Authorization: dapiKey, Accept: "application/json", "Cache-Control": "no-cache" },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const payload = await readProviderPayload(dapiResponse);
    if (!dapiResponse.ok) {
      console.error("[dapi-whatsapp] provider error", { status: dapiResponse.status, companyId, action });
      if (action === "status" && dapiResponse.status === 404) {
        return json({ error: "O ID cadastrado no Supabase não foi encontrado na D-API. Confira o instance_name desta barbearia.", code: "WHATSAPP_INSTANCE_NOT_FOUND", providerStatus: 404 }, 409);
      }
      return json({ error: "A D-API não conseguiu atender à solicitação.", providerStatus: dapiResponse.status }, 502);
    }

    if (action === "qr") {
      const qrData = payload?.data && typeof payload.data === "object" ? payload.data : {};
      const qrImage = qrData.qrCodeImage ?? payload.qrCodeImage;
      if (typeof qrImage !== "string") return json({ error: "A D-API ainda não disponibilizou o QR Code. Atualize em alguns segundos." }, 409);
      return json({ qrCodeImage: qrImage, status: String(qrData.status ?? payload.status ?? "connecting").toLowerCase() });
    }

    // Consulta sempre o estado atual diretamente na D-API; o banco é apenas espelho.
    const sessionDetails = extractSessionDetails(payload);
    const effectiveStatus = sessionDetails.status;
    const connectedPhone = sessionDetails.phone;
    const validStatuses = ["not_connected", "connecting", "connected", "disconnected", "logged_out"];
    const normalizedStatus = validStatuses.includes(effectiveStatus) ? effectiveStatus : null;
    if (!normalizedStatus) {
      console.error("[dapi-whatsapp] unrecognized session status", {
        companyId,
        responseKeys: payload && typeof payload === "object" ? Object.keys(payload) : [],
      });
      return json({
        error: "A D-API respondeu, mas não foi possível identificar o status atual da sessão.",
        statusRecognized: false,
      }, 502);
    }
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
      providerStatus: effectiveStatus || null,
      statusRecognized: normalizedStatus !== null,
    });
  } catch (error) {
    console.error("[dapi-whatsapp] unexpected error", error instanceof Error ? error.message : String(error));
    return json({ error: "Não foi possível concluir a operação do WhatsApp." }, 500);
  }
});
