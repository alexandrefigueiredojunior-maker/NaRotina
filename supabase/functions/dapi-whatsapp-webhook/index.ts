import { createClient } from "npm:@supabase/supabase-js@2";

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
  if (!userAgent.includes("Deliverify-Webhook")) {
    return json({ error: "Invalid webhook sender" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Backend configuration error" }, 503);

  let payload: Record<string, any>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const event = String(payload.event ?? "");
  const sessionId = String(payload.sessionId ?? "");
  const data = payload.data && typeof payload.data === "object" ? payload.data : {};
  if (!event || !sessionId) return json({ error: "Missing event or sessionId" }, 400);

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

    if (event === "connection.status") {
      const status = String(data.status ?? "").toLowerCase();
      if (["connected", "connecting", "disconnected", "logged_out", "error"].includes(status)) {
        const phone = typeof data.phone === "string" ? data.phone : null;
        const { error } = await admin.from("company_whatsapp_integrations").update({
          status,
          connected_phone: phone,
          last_status_at: new Date().toISOString(),
          ...(status === "connected" ? { last_connected_at: new Date().toISOString() } : {}),
          updated_at: new Date().toISOString(),
        }).eq("company_id", integration.company_id);
        if (error) throw error;
      }
    }

    const providerMessageId = typeof data.id === "string" ? data.id : null;
    const traceId = typeof payload.traceId === "string" ? payload.traceId : null;
    const timestamp = String(payload.timestamp ?? data.timestamp ?? "");
    const eventKeyPart = providerMessageId ?? traceId ?? timestamp;
    const providerEventKey = `${sessionId}:${event}:${eventKeyPart || JSON.stringify(data)}`;
    const from = data.from && typeof data.from === "object" ? data.from : {};
    const fromJid = typeof from.jid === "string" ? from.jid : "";
    const fromPhone = fromJid.split("@")[0] || null;
    const messageText = typeof data.message === "string"
      ? data.message
      : data.message && typeof data.message.text === "string" ? data.message.text : null;

    const { error: insertError } = await admin.from("company_whatsapp_events").insert({
      company_id: integration.company_id,
      session_id: sessionId,
      provider_event_key: providerEventKey,
      provider_message_id: providerMessageId,
      event_type: event,
      from_phone: fromPhone,
      message_type: typeof data.type === "string" ? data.type : null,
      message_text: messageText,
      from_me: data.fromMe === true,
      is_group: data.is_group === true,
      trace_id: traceId,
      payload,
      received_at: typeof payload.timestamp === "string" ? payload.timestamp : new Date().toISOString(),
    });

    if (insertError && insertError.code !== "23505") throw insertError;
    return json({ received: true, duplicate: insertError?.code === "23505" });
  } catch (error) {
    console.error("[dapi-whatsapp-webhook] processing failed", error instanceof Error ? error.message : String(error));
    return json({ error: "Temporary processing failure" }, 503);
  }
});
