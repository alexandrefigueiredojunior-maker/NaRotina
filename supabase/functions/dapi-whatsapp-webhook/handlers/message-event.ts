import type { EventResult, WebhookContext } from "./router.ts";

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);

  // No Brasil, compara o celular com e sem o nono dígito após o DDD.
  // A comparação continua exata após a canonicalização; não usa sufixos.
  if (digits.length === 11 && digits[2] === "9") {
    digits = `${digits.slice(0, 2)}${digits.slice(3)}`;
  }

  return digits;
}

function extractText(data: Record<string, unknown>) {
  const message = data.message && typeof data.message === "object"
    ? data.message as Record<string, unknown>
    : {};
  const extended = message.extendedTextMessage && typeof message.extendedTextMessage === "object"
    ? message.extendedTextMessage as Record<string, unknown>
    : {};
  const conversation = message.conversation;
  const candidates = [
    typeof data.message === "string" ? data.message : null,
    typeof message.text === "string" ? message.text : null,
    typeof extended.text === "string" ? extended.text : null,
    typeof conversation === "string" ? conversation : null,
    typeof data.text === "string" ? data.text : null,
    typeof data.body === "string" ? data.body : null,
  ];
  return candidates.find((value) => typeof value === "string" && value.trim())?.trim() ?? null;
}

function normalizeAnswer(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .trim();
}

async function processConfirmationReply(
  admin: any,
  companyId: string,
  fromPhone: string | null,
  messageText: string | null,
) {
  if (!fromPhone || !messageText) return "ignored";
  const answer = normalizeAnswer(messageText);
  if (!["SIM", "NAO"].includes(answer)) return "not-a-confirmation";

  const normalizedIncoming = normalizePhone(fromPhone);
  if (!/^\d{10}$/.test(normalizedIncoming)) return "invalid-phone";

  const { data: clients, error: clientsError } = await admin
    .from("clients")
    .select("id,phone")
    .eq("company_id", companyId);
  if (clientsError) throw clientsError;

  const matchingClientIds = (clients ?? [])
    .filter((client: any) => client.phone && normalizePhone(String(client.phone)) === normalizedIncoming)
    .map((client: any) => client.id);
  if (!matchingClientIds.length) return "client-not-found";

  const { data: appointments, error: appointmentsError } = await admin
    .from("appointments")
    .select("id,client_id,starts_at")
    .eq("company_id", companyId)
    .eq("status", "scheduled")
    .eq("whatsapp_confirmation_status", "sent")
    .in("client_id", matchingClientIds)
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(2);
  if (appointmentsError) throw appointmentsError;

  // Não adivinha quando o mesmo telefone possui mais de um agendamento pendente.
  if (!appointments?.length) return "no-pending-appointment";
  if (appointments.length !== 1) return "ambiguous-pending-appointments";

  const appointment = appointments[0];
  const accepted = answer === "SIM";
  const { data: updated, error: updateError } = await admin
    .from("appointments")
    .update({
      status: accepted ? "confirmed" : "cancelled",
      whatsapp_confirmation_status: accepted ? "confirmed" : "declined",
      cancellation_reason: accepted ? null : "Cancelado pelo cliente via WhatsApp",
    })
    .eq("id", appointment.id)
    .eq("company_id", companyId)
    .eq("status", "scheduled")
    .eq("whatsapp_confirmation_status", "sent")
    .select("id")
    .maybeSingle();
  if (updateError) throw updateError;
  return updated?.id ? (accepted ? "appointment-confirmed" : "appointment-cancelled") : "already-processed";
}

export async function handleMessageEvent(context: WebhookContext): Promise<EventResult> {
  const { admin, companyId, event, data } = context;
  const from = data.from && typeof data.from === "object"
    ? data.from as Record<string, unknown>
    : {};
  const key = data.key && typeof data.key === "object"
    ? data.key as Record<string, unknown>
    : {};
  const jid = typeof from.jid === "string"
    ? from.jid
    : typeof key.remoteJid === "string" ? key.remoteJid : "";
  const messageText = extractText(data);
  const fromMe = data.fromMe === true || key.fromMe === true;
  const isGroup = data.is_group === true || jid.endsWith("@g.us");
  const fromPhone = jid.split("@")[0] || null;

  let confirmationResult = "not-applicable";
  if (event === "messages.received" && !fromMe && !isGroup) {
    confirmationResult = await processConfirmationReply(admin, companyId, fromPhone, messageText);
  }

  return {
    handler: confirmationResult === "not-applicable"
      ? event.replace(/[^a-z0-9.-]/gi, "-")
      : `appointment-confirmation:${confirmationResult}`,
    fromPhone,
    messageType: typeof data.type === "string" ? data.type : null,
    messageText,
    fromMe,
    isGroup,
  };
}
