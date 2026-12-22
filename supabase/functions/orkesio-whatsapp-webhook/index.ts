import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatchWebhookEvent } from "./handlers/router.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function verifyOrkesioSignature(rawBody: string, req: Request): Promise<boolean> {
  const secret = Deno.env.get("ORKESIO_WEBHOOK_SECRET") ?? "";
  const webhookId = req.headers.get("webhook-id") ?? "";
  const timestamp = req.headers.get("webhook-timestamp") ?? "";
  const signatures = req.headers.get("webhook-signature") ?? "";
  if (!secret.startsWith("whsec_") || !webhookId || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  try {
    const keyBytes = Uint8Array.from(atob(secret.slice(6)), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signed = new TextEncoder().encode(webhookId + "." + timestamp + "." + rawBody);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
    const expected = toBase64(digest);
    return signatures.split(" ").some(value => value.startsWith("v1,") && constantTimeEqual(value.slice(3), expected));
  } catch { return false; }
}
function normalizeOrkesioEvent(payload: Record<string, unknown>) {
  const data = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data) ? payload.data as Record<string, unknown> : {};
  const message = data.message && typeof data.message === "object" && !Array.isArray(data.message) ? data.message as Record<string, unknown> : {};
  const chat = data.chat && typeof data.chat === "object" && !Array.isArray(data.chat) ? data.chat as Record<string, unknown> : {};
  const author = message.author && typeof message.author === "object" && !Array.isArray(message.author) ? message.author as Record<string, unknown> : {};
  const inbox = payload.inbox && typeof payload.inbox === "object" && !Array.isArray(payload.inbox) ? payload.inbox as Record<string, unknown> : {};

  const type = String(payload.type ?? "");
  const inboxId = typeof inbox.id === "string" ? inbox.id : "";
  const chatId = typeof message.chat_id === "string" ? message.chat_id : typeof chat.id === "string" ? chat.id : "";
  const direction = String(message.direction ?? "in");
  const isGroup = chat.type === "group" || chatId.endsWith("@g.us");
  const authorId = typeof author.id === "string" ? author.id : "";
  const authorPhone = typeof author.phone === "string" ? author.phone : "";
  const senderJid = authorId || (authorPhone ? authorPhone + "@s.whatsapp.net" : "");
  const messageType = typeof message.type === "string" ? message.type : "";
  const selectedOption = typeof message.option_id === "string" ? message.option_id : "";
  const selectedText = typeof message.text === "string" ? message.text : typeof message.preview === "string" ? message.preview : "";

  let event = type;
  if (type === "message.received") event = "messages.received";
  else if (type === "message.sent") event = "messages.sent";
  else if (type === "message.status" || type === "message.failed") event = "message.delivered";
  else if (type === "inbox.status") event = "connection.status";

  const normalizedData: Record<string, unknown> = {
    id: typeof message.id === "string" ? message.id : undefined,
    from: { jid: senderJid },
    key: { remoteJid: chatId, fromMe: direction === "out" },
    to: isGroup ? { jid: chatId } : {},
    chatId, is_group: isGroup, fromMe: direction === "out",
    type: messageType,
    message: { text: selectedText, type: messageType, ...(selectedOption ? { option_id: selectedOption } : {}) },
    text: selectedText,
    ...(selectedOption ? { option_id: selectedOption, selectedRowId: selectedOption } : {}),
  };

  if (type === "inbox.status") {
    const statusData = data.status && typeof data.status === "object" ? data.status as Record<string, unknown> : data;
    const rawStatus = String(statusData.status ?? statusData.state ?? "").toLowerCase();
    const statusMap: Record<string, string> = {
      connected: "connected", online: "connected", ready: "connected",
      connecting: "connecting", disconnected: "disconnected", offline: "disconnected",
      logged_out: "logged_out", loggedout: "logged_out", error: "error",
    };
    normalizedData.status = statusMap[rawStatus] ?? "disconnected";
    normalizedData.phone = typeof inbox.phone === "string" ? inbox.phone : null;
  }
  return { event, inboxId, data: normalizedData, sourceMessage: message };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const rawBody = await req.text();
  if (!(await verifyOrkesioSignature(rawBody, req))) return json({ error: "Invalid webhook signature" }, 401);

  let payload: Record<string, unknown>;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON" }, 400); }
  const { event, inboxId, data, sourceMessage } = normalizeOrkesioEvent(payload);
  if (!event || !inboxId) return json({ error: "Missing event or inbox.id" }, 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Backend configuration error" }, 503);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: integration, error: lookupError } = await admin.from("company_whatsapp_integrations")
      .select("company_id").eq("instance_name", inboxId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!integration?.company_id) return json({ error: "Unknown inbox" }, 404);

    const { data: companyConfig, error: companyConfigError } = await admin.from("companies")
      .select("attendance_mode").eq("id", integration.company_id).maybeSingle();
    if (companyConfigError) throw companyConfigError;

    const providerMessageId = typeof sourceMessage.id === "string" ? sourceMessage.id : null;
    const providerEventId = typeof payload.id === "string" ? payload.id : null;
    if (providerEventId) {
      const { data: previousEvent, error: duplicateCheckError } = await admin.from("company_whatsapp_events")
        .select("id").eq("company_id", integration.company_id).eq("session_id", inboxId)
        .eq("trace_id", providerEventId).limit(1).maybeSingle();
      if (duplicateCheckError) throw duplicateCheckError;
      if (previousEvent) return json({ received: true, duplicate: true });
    }

    const handled = await dispatchWebhookEvent({
      admin, companyId: integration.company_id,
      attendanceMode: companyConfig?.attendance_mode === "queue" ? "queue" : "appointment",
      sessionId: inboxId, event, payload, data,
    });
    const providerEventKey = providerEventId ?? inboxId + ":" + event + ":" + (providerMessageId ?? JSON.stringify(data));
    const { error: insertError } = await admin.from("company_whatsapp_events").insert({
      company_id: integration.company_id, session_id: inboxId,
      provider_event_key: providerEventKey, provider_message_id: providerMessageId,
      event_type: event, from_phone: handled.fromPhone, message_type: handled.messageType,
      message_text: handled.messageText, from_me: handled.fromMe, is_group: handled.isGroup,
      trace_id: providerEventId, payload,
      received_at: typeof payload.created_at === "string" ? payload.created_at : new Date().toISOString(),
    });
    if (insertError && insertError.code !== "23505") throw insertError;
    return json({ received: true, routedTo: handled.handler, duplicate: insertError?.code === "23505" });
  } catch (error) {
    console.error("[orkesio-webhook-router] processing failed", error instanceof Error ? error.message : String(error));
    return json({ error: "Temporary processing failure" }, 503);
  }
});
