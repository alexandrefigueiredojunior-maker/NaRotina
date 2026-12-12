import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatchWebhookEvent } from "./handlers/router.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const configuredToken = Deno.env.get("DAPI_WEBHOOK_TOKEN") ?? "";
  const pathToken = decodeURIComponent(new URL(req.url).pathname.split("/").filter(Boolean).at(-1) ?? "");
  if (configuredToken.length < 32 || pathToken !== configuredToken) {
    return json({ error: "Unauthorized" }, 401);
  }

  const userAgent = req.headers.get("user-agent") ?? "";
  if (!userAgent.includes("Deliverify-WhatsApp-API")) {
    return json({ error: "Invalid webhook sender" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Backend configuration error" }, 503);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const event = String(payload.event ?? "");
  const sessionId = String(payload.sessionId ?? "");
  if (!event || !sessionId) return json({ error: "Missing event or sessionId" }, 400);

  const data = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
    ? payload.data as Record<string, unknown>
    : {};

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: integration, error: lookupError } = await admin
      .from("company_whatsapp_integrations")
      .select("company_id")
      .eq("instance_name", sessionId)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!integration?.company_id) return json({ error: "Unknown session" }, 404);

    const { data: companyConfig, error: companyConfigError } = await admin
      .from("companies")
      .select("attendance_mode")
      .eq("id", integration.company_id)
      .maybeSingle();
    if (companyConfigError) throw companyConfigError;

    const providerMessageId = typeof data.id === "string" ? data.id : null;
    if (providerMessageId) {
      const { data: previousEvent, error: duplicateCheckError } = await admin
        .from("company_whatsapp_events")
        .select("id")
        .eq("company_id", integration.company_id)
        .eq("session_id", sessionId)
        .eq("event_type", event)
        .eq("provider_message_id", providerMessageId)
        .limit(1)
        .maybeSingle();
      if (duplicateCheckError) throw duplicateCheckError;
      if (previousEvent) return json({ received: true, duplicate: true });
    }

    // A roteadora centraliza a validação e encaminha cada tipo de evento ao seu processador.
    const handled = await dispatchWebhookEvent({
      admin,
      companyId: integration.company_id,
      attendanceMode: companyConfig?.attendance_mode === 'queue' ? 'queue' : 'appointment',
      sessionId,
      event,
      payload,
      data,
    });

    const traceId = typeof payload.traceId === "string" ? payload.traceId : null;
    const timestamp = String(payload.timestamp ?? data.timestamp ?? "");
    const eventKeyPart = providerMessageId ?? traceId ?? timestamp;
    const providerEventKey = `${sessionId}:${event}:${eventKeyPart || JSON.stringify(data)}`;

    const { error: insertError } = await admin.from("company_whatsapp_events").insert({
      company_id: integration.company_id,
      session_id: sessionId,
      provider_event_key: providerEventKey,
      provider_message_id: providerMessageId,
      event_type: event,
      from_phone: handled.fromPhone,
      message_type: handled.messageType,
      message_text: handled.messageText,
      from_me: handled.fromMe,
      is_group: handled.isGroup,
      trace_id: traceId,
      payload,
      received_at: typeof payload.timestamp === "string" ? payload.timestamp : new Date().toISOString(),
    });

    if (insertError && insertError.code !== "23505") throw insertError;
    return json({
      received: true,
      routedTo: handled.handler,
      duplicate: insertError?.code === "23505",
    });
  } catch (error) {
    console.error("[dapi-webhook-router] processing failed", error instanceof Error ? error.message : String(error));
    return json({ error: "Temporary processing failure" }, 503);
  }
});
