import type { EventResult, WebhookContext } from "./router.ts";
import { clearBookingConversation, handleBookingFlow } from "./booking-flow.ts";
import { handleNaturalLanguageMessage } from "./natural-language.ts";
import { handleCancellationFlow } from "./cancellation-flow.ts";
import { handleProfessionalMessage } from "./professional-flow.ts";

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);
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


function extractSelectedRowId(data: Record<string, unknown>) {
  const nestedData = data.data && typeof data.data === "object" && !Array.isArray(data.data)
    ? data.data as Record<string, unknown>
    : {};
  const mediaData = data.media_data && typeof data.media_data === "object" && !Array.isArray(data.media_data)
    ? data.media_data as Record<string, unknown>
    : {};
  const message = data.message && typeof data.message === "object"
    ? data.message as Record<string, unknown>
    : {};
  const listResponse = data.listResponse && typeof data.listResponse === "object"
    ? data.listResponse as Record<string, unknown>
    : {};
  const listReply = message.listReply && typeof message.listReply === "object"
    ? message.listReply as Record<string, unknown>
    : {};
  const candidates = [
    nestedData.selected_row_id,
    nestedData.selectedRowId,
    mediaData.selected_row_id,
    mediaData.selectedRowId,
    data.selected_row_id,
    data.selectedRowId,
    listResponse.selected_row_id,
    listResponse.selectedRowId,
    listResponse.rowId,
    message.selected_row_id,
    listReply.selectedRowId,
    listReply.id,
  ];
  const selected = candidates.find((value) => typeof value === "string" && value.trim());
  return typeof selected === "string" ? selected.trim() : null;
}

function normalizeAnswer(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .trim();
}

async function findClientIds(admin: any, companyId: string, fromPhone: string) {
  const normalizedIncoming = normalizePhone(fromPhone);
  if (!/^\d{10}$/.test(normalizedIncoming)) return [];

  const { data: clients, error } = await admin
    .from("clients")
    .select("id,phone")
    .eq("company_id", companyId);
  if (error) throw error;

  return (clients ?? [])
    .filter((client: any) => client.phone && normalizePhone(String(client.phone)) === normalizedIncoming)
    .map((client: any) => client.id);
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

  const matchingClientIds = await findClientIds(admin, companyId, fromPhone);
  if (!matchingClientIds.length) return "client-not-found";

  const { data: appointments, error } = await admin
    .from("appointments")
    .select("id,client_id,starts_at")
    .eq("company_id", companyId)
    .eq("status", "scheduled")
    .eq("whatsapp_confirmation_status", "sent")
    .in("client_id", matchingClientIds)
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(2);
  if (error) throw error;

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
  const { admin, companyId, sessionId, event, data } = context;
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
  const selectedRowId = extractSelectedRowId(data);
  const fromMe = data.fromMe === true || key.fromMe === true;
  const isGroup = data.is_group === true || jid.endsWith("@g.us");
  const fromPhone = jid.split("@")[0] || null;


  let confirmationResult = "not-applicable";
  let professionalMatched = false;

  if (context.attendanceMode === 'queue' && event === 'messages.received' && !fromMe && !isGroup && fromPhone && messageText) {
    const naturalResult = await handleNaturalLanguageMessage(context, fromPhone, messageText);
    confirmationResult = naturalResult.handled ? 'queue-mode:' + naturalResult.intent : 'queue-mode-ignored';
  } else if (context.attendanceMode !== 'queue' && event === "messages.received" && !fromMe && !isGroup && fromPhone) {
  if (event === "messages.received" && !fromMe && !isGroup && fromPhone) {
    const professionalResult = await handleProfessionalMessage(context, fromPhone, messageText, selectedRowId);
    professionalMatched = professionalResult.matched;
    if (professionalMatched) confirmationResult = "professional:" + professionalResult.result;
  }

  if (context.attendanceMode !== 'queue' && event === "messages.received" && !fromMe && !isGroup && !professionalMatched) {
    if (selectedRowId) {
      confirmationResult = selectedRowId.startsWith("cancel_")
        ? await handleCancellationFlow(context, fromPhone, null, selectedRowId) ?? "cancellation-choice-ignored"
        : await handleBookingFlow(context, fromPhone, null, selectedRowId) ?? "interactive-choice-ignored";
    } else if (messageText) {
      const command = normalizeAnswer(messageText);
      if (command === "CANCELAR") {
        await clearBookingConversation(admin, companyId, fromPhone);
        confirmationResult = await handleCancellationFlow(context, fromPhone, messageText, null) ?? "cancellation-ignored";
      } else if (command === "SIM" || command === "NAO") {
        const naturalResult = await handleNaturalLanguageMessage(context, fromPhone, messageText);
        confirmationResult = naturalResult.selectedRowId
          ? await handleBookingFlow(context, fromPhone, null, naturalResult.selectedRowId) ?? "booking-choice-ignored"
          : await processConfirmationReply(admin, companyId, fromPhone, messageText);
      } else {
        const naturalResult = await handleNaturalLanguageMessage(context, fromPhone, messageText);
        if (naturalResult.selectedRowId) {
          confirmationResult = await handleBookingFlow(context, fromPhone, null, naturalResult.selectedRowId) ?? "booking-choice-ignored";
        } else if (naturalResult.intent === "cancellation") {
          await clearBookingConversation(admin, companyId, fromPhone);
          confirmationResult = await handleCancellationFlow(context, fromPhone, messageText, null) ?? "cancellation-ignored";
        } else if (naturalResult.handled) {
          confirmationResult = "natural-language:" + naturalResult.intent;
        } else {
          confirmationResult = await handleBookingFlow(context, fromPhone, messageText, null) ?? "booking-ignored";
        }
      }
    }
  }

  return {
    handler: confirmationResult === "not-applicable"
      ? event.replace(/[^a-z0-9.-]/gi, "-")
      : `appointment-message:${confirmationResult}`,
    fromPhone,
    messageType: typeof data.type === "string" ? data.type : null,
    messageText,
    fromMe,
    isGroup,
  };
}
