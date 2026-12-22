import type { EventResult, WebhookContext } from "./router.ts";
import { clearBookingConversation, handleBookingFlow } from "./booking-flow.ts";
import { handleNaturalLanguageMessage } from "./natural-language.ts";
import { handleCancellationFlow } from "./cancellation-flow.ts";
import { handleProfessionalMessage } from "./professional-flow.ts";
function renderWhatsAppTemplate(template: string, values: Record<string, string>): string {
  const normalizedValues = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, String(value ?? "")]),
  );
  let rendered = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(normalizedValues, key) ? normalizedValues[key] : "",
  );

  const legacyAliases: Record<string, string> = {
    cliente: normalizedValues.nome ?? "",
    horario: normalizedValues.hora ?? "",
    barbearia: normalizedValues.barbearia ?? "",
    servico: normalizedValues.servico ?? "",
    profissional: normalizedValues.profissional ?? "",
    data: normalizedValues.data ?? "",
  };
  for (const [key, value] of Object.entries(legacyAliases)) {
    rendered = rendered.replaceAll("{" + key + "}", value);
  }
  return rendered.trim();
}


const DEFAULT_AWAY_TEMPLATE = "Olá, {{nome}}! Obrigado por entrar em contato com a {{barbearia}}. No momento estamos fora do horário de atendimento. Nosso horário de funcionamento é:\n{{resumo_horarios}}. Assim que retornarmos, responderemos sua mensagem. 😊";

const WEEKDAY_NAMES = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

function getLocalBusinessTime(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    weekday: weekdays[values.weekday] ?? new Date().getUTCDay(),
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}

function timeToMinutes(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{2}:\d{2}/.test(value)) return null;
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return hours * 60 + minutes;
}

function formatBusinessHours(rows: any[]) {
  if (!rows.length) return "Consulte nossos canais para confirmar os horários.";
  return rows.map((row) => {
    const day = WEEKDAY_NAMES[Number(row.weekday)] ?? "Dia";
    if (!row.is_open) return day + ": fechado";
    const start = String(row.opens_at ?? "").slice(0, 5);
    const end = String(row.closes_at ?? "").slice(0, 5);
    let line = day + ": " + start + " às " + end;
    if (row.break_starts_at && row.break_ends_at) {
      line += " (intervalo das " + String(row.break_starts_at).slice(0, 5) + " às " + String(row.break_ends_at).slice(0, 5) + ")";
    }
    return line;
  }).join("\n");
}

async function sendAwayMessageIfClosed(
  admin: any,
  companyId: string,
  sessionId: string,
  phone: string,
): Promise<boolean> {
  const [companyResult, hoursResult, settingsResult, clientsResult] = await Promise.all([
    admin.from("companies").select("name,timezone").eq("id", companyId).maybeSingle(),
    admin.from("business_hours").select("weekday,is_open,opens_at,closes_at,break_starts_at,break_ends_at").eq("company_id", companyId).order("weekday"),
    admin.from("company_settings").select("whatsapp").eq("company_id", companyId).maybeSingle(),
    admin.from("clients").select("full_name,phone").eq("company_id", companyId),
  ]);
  for (const result of [companyResult, hoursResult, settingsResult, clientsResult]) {
    if (result.error) throw result.error;
  }

  const timezone = companyResult.data?.timezone || "America/Sao_Paulo";
  const local = getLocalBusinessTime(timezone);
  const today = (hoursResult.data ?? []).find((row: any) => Number(row.weekday) === local.weekday);

  // Sem horários cadastrados, não presumimos que a empresa esteja fechada.
  if (!today) return false;

  let isOpen = false;
  if (today.is_open) {
    const opensAt = timeToMinutes(today.opens_at);
    const closesAt = timeToMinutes(today.closes_at);
    const breakStartsAt = timeToMinutes(today.break_starts_at);
    const breakEndsAt = timeToMinutes(today.break_ends_at);
    isOpen = opensAt !== null && closesAt !== null && local.minutes >= opensAt && local.minutes < closesAt;
    if (isOpen && breakStartsAt !== null && breakEndsAt !== null &&
      local.minutes >= breakStartsAt && local.minutes < breakEndsAt) {
      isOpen = false;
    }
  }
  if (isOpen) return false;

  const client = (clientsResult.data ?? []).find((item: any) =>
    item.phone && normalizePhone(String(item.phone)) === normalizePhone(phone)
  );
  const template = settingsResult.data?.whatsapp?.templateBotAway;
  const configuredTemplate = typeof template === "string" && template.trim()
    ? template
    : DEFAULT_AWAY_TEMPLATE;
  const text = renderWhatsAppTemplate(configuredTemplate, {
    nome: String(client?.full_name || "Olá"),
    barbearia: String(companyResult.data?.name || "nossa barbearia"),
    resumo_horarios: formatBusinessHours(hoursResult.data ?? []),
  });

  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) {
    console.error("[whatsapp-away] ORKESIO_API_KEY não configurada");
    return false;
  }
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = phone.endsWith("@g.us") || phone.endsWith("@s.whatsapp.net") || phone.endsWith("@lid") ? phone : phone.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST",
    headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "text", text }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    console.error("[whatsapp-away] envio recusado", { status: response.status });
    return false;
  }
  return true;
}

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length === 11 && digits[2] === "9") {
    digits = `${digits.slice(0, 2)}${digits.slice(3)}`;
  }
  return digits;
}


function ignoredMediaType(data: Record<string, unknown>): "image" | "sticker" | null {
  const message = data.message && typeof data.message === "object"
    ? data.message as Record<string, unknown>
    : {};
  const nestedMessage = message.message && typeof message.message === "object"
    ? message.message as Record<string, unknown>
    : {};
  const rawTypes = [
    data.type,
    data.messageType,
    data.message_type,
    message.type,
    nestedMessage.type,
  ].filter((value): value is string => typeof value === "string")
    .map((value) => value.toLowerCase().replace(/[^a-z]/g, ""));

  if (
    Object.prototype.hasOwnProperty.call(message, "stickerMessage") ||
    Object.prototype.hasOwnProperty.call(nestedMessage, "stickerMessage") ||
    rawTypes.some((value) => value.includes("sticker"))
  ) return "sticker";

  if (
    Object.prototype.hasOwnProperty.call(message, "imageMessage") ||
    Object.prototype.hasOwnProperty.call(nestedMessage, "imageMessage") ||
    rawTypes.some((value) => value === "image" || value.includes("imagem") || value.includes("imagemessage"))
  ) return "image";

  return null;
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
    message.option_id,
    data.option_id,
    data.selectedRowId,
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
    .select("id,client_id,starts_at,created_at")
    .eq("company_id", companyId)
    .eq("status", "scheduled")
    .eq("whatsapp_confirmation_status", "sent")
    .in("client_id", matchingClientIds)
    .gte("starts_at", new Date().toISOString())
    // Quando há mais de um pedido pendente, SIM/NÃO responde à
    // confirmação enviada mais recentemente para este WhatsApp.
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;

  if (!appointments?.length) return "no-pending-appointment";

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
  const to = data.to && typeof data.to === "object"
    ? data.to as Record<string, unknown>
    : {};
  const fromJid = typeof from.jid === "string" ? from.jid : "";
  const remoteJid = typeof key.remoteJid === "string" ? key.remoteJid : "";
  // A D-API envia mensagens de grupo com o remetente em from.jid e o
  // identificador do grupo em to.jid / from.groupJid.
  const groupJid = [
    remoteJid,
    to.jid,
    to.groupJid,
    from.groupJid,
    data.chatId,
    data.groupId,
    data.groupJid,
  ].find((value) => typeof value === "string" && value.endsWith("@g.us"));
  const jid = typeof groupJid === "string" ? groupJid : fromJid || remoteJid;
  const messageText = extractText(data);
  const selectedRowId = extractSelectedRowId(data);
  const fromMe = data.fromMe === true || key.fromMe === true;
  const isGroup = data.is_group === true || jid.endsWith("@g.us");
  const fromPhone = jid.split("@")[0] || null;
  const ignoredMedia = event === "messages.received" && !fromMe ? ignoredMediaType(data) : null;

  // Imagens e figurinhas não entram no atendimento nem acionam o Gemini.
  // O evento continua registrado para diagnóstico, sem enviar resposta ao cliente.
  if (ignoredMedia) {
    return {
      handler: "media-message-ignored:" + ignoredMedia,
      fromPhone: jid || null,
      messageType: ignoredMedia,
      messageText: null,
      fromMe,
      isGroup,
    };
  }

  if (isGroup) {
    // Mensagens de grupo só são processadas quando o grupo foi explicitamente
    // autorizado nas configurações desta empresa.
    if (event !== "messages.received" || fromMe || !messageText) {
      return {
        handler: "group-message-ignored",
        fromPhone: jid || null,
        messageType: typeof data.type === "string" ? data.type : null,
        messageText,
        fromMe,
        isGroup: true,
      };
    }

    const { data: whatsappSettings, error: whatsappSettingsError } = await admin
      .from("company_settings")
      .select("whatsapp")
      .eq("company_id", companyId)
      .maybeSingle();
    if (whatsappSettingsError) throw whatsappSettingsError;

    const groupConfig = whatsappSettings?.whatsapp ?? {};
    const authorizedGroupId = typeof groupConfig.whatsappGroupId === "string"
      ? groupConfig.whatsappGroupId.trim()
      : "";
    if (groupConfig.groupAttendanceEnabled !== true || !authorizedGroupId || jid !== authorizedGroupId) {
      return {
        handler: "group-ignored-not-authorized",
        fromPhone: jid || null,
        messageType: typeof data.type === "string" ? data.type : null,
        messageText,
        fromMe,
        isGroup: true,
      };
    }

    const groupResult = await handleNaturalLanguageMessage(context, jid, messageText, { isGroup: true });
    return {
      handler: groupResult.handled ? "group-message:" + groupResult.intent : "group-message-ignored",
      fromPhone: jid,
      messageType: typeof data.type === "string" ? data.type : null,
      messageText,
      fromMe,
      isGroup: true,
    };
  }

  let confirmationResult = "not-applicable";
  let professionalMatched = false;
  let awayMessageSent = false;

  if (context.attendanceMode === 'queue' && event === 'messages.received' && !fromMe && !isGroup && fromPhone && messageText) {
    // A resposta de ausência não pode bloquear perguntas sobre fila, serviços,
    // preços ou funcionamento. Ela é usada apenas quando a mensagem é uma
    // saudação isolada (ex.: "Oi" ou "Opa").
    const normalizedGreeting = messageText
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    const isOnlyGreeting = /^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)[!.?,\s]*$/.test(normalizedGreeting);

    if (isOnlyGreeting) {
      awayMessageSent = await sendAwayMessageIfClosed(admin, companyId, sessionId, fromPhone);
    }

    if (awayMessageSent) {
      confirmationResult = 'away-message';
    } else {
      const naturalResult = await handleNaturalLanguageMessage(context, fromPhone, messageText);
      confirmationResult = naturalResult.handled ? 'queue-mode:' + naturalResult.intent : 'queue-mode-ignored';
    }
  } else if (context.attendanceMode !== 'queue' && event === "messages.received" && !fromMe && !isGroup && fromPhone) {
    const professionalResult = await handleProfessionalMessage(context, fromPhone, messageText, selectedRowId);
    professionalMatched = professionalResult.matched;
    if (professionalMatched) confirmationResult = "professional:" + professionalResult.result;
  }

  if (context.attendanceMode !== 'queue' && event === "messages.received" && !fromMe && !isGroup && !professionalMatched && fromPhone && messageText) {
    // No modo agendamento, a mensagem de ausência é enviada apenas para uma
    // saudação isolada. Perguntas e comandos devem continuar no fluxo normal,
    // mesmo quando a barbearia estiver fechada.
    const normalizedGreeting = messageText
      .normalize("NFD")
      .replace(/[\\u0300-\\u036f]/g, "")
      .toLowerCase()
      .trim();
    const isOnlyGreeting = /^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)[!.?,\\s]*$/.test(normalizedGreeting);

    if (isOnlyGreeting) {
      awayMessageSent = await sendAwayMessageIfClosed(admin, companyId, sessionId, fromPhone);
    }
    if (awayMessageSent) confirmationResult = 'away-message';
  }

  if (context.attendanceMode !== 'queue' && event === "messages.received" && !fromMe && !isGroup && !professionalMatched && !awayMessageSent) {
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