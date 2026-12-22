import type { WebhookContext } from "./router.ts";

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length === 11 && digits[2] === "9") digits = digits.slice(0, 2) + digits.slice(3);
  return digits;
}

async function sendText(sessionId: string, to: string, text: string) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : to.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST", headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "text", text }), signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Falha ao enviar resposta de cancelamento pela Orkesio.");
}
async function sendList(sessionId: string, to: string, companyName: string, rows: { rowId: string; title: string; description?: string }[]) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  if (!rows.length || rows.length > 10) throw new Error("Lista interativa fora do limite de opções.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : to.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST", headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      to: recipient, type: "list",
      text: "Cancelar agendamento\nSelecione qual agendamento deseja cancelar. Nenhum horário será cancelado antes da sua escolha.",
      button_text: "Ver agendamentos", footer: companyName.slice(0, 60),
      choices: rows.map(row => ({ id: row.rowId, title: row.title.slice(0, 24), section: "Seus agendamentos", ...(row.description ? { description: row.description.slice(0, 72) } : {}) })),
    }), signal: AbortSignal.timeout(15000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("[orkesio-cancellation] list rejected", { status: response.status, response: body.slice(0, 500) });
    throw new Error("A Orkesio recusou a lista de agendamentos para cancelamento.");
  }
}

async function findClientIds(admin: any, companyId: string, fromPhone: string) {
  const phone = normalizePhone(fromPhone);
  if (!/^\d{10}$/.test(phone)) return [];
  const { data, error } = await admin.from("clients").select("id,phone").eq("company_id", companyId);
  if (error) throw error;
  return (data ?? [])
    .filter((client: any) => client.phone && normalizePhone(String(client.phone)) === phone)
    .map((client: any) => client.id);
}

async function getConversation(admin: any, companyId: string, phoneKey: string) {
  const { data, error } = await admin.from("whatsapp_booking_conversations")
    .select("id,step,context,expires_at")
    .eq("company_id", companyId)
    .eq("phone_key", phoneKey)
    .maybeSingle();
  if (error) throw error;
  if (data && new Date(data.expires_at).getTime() <= Date.now()) {
    await admin.from("whatsapp_booking_conversations").delete().eq("id", data.id);
    return null;
  }
  return data;
}

async function saveConversation(
  admin: any,
  companyId: string,
  phone: string,
  phoneKey: string,
  context: Record<string, unknown>,
) {
  const { error } = await admin.from("whatsapp_booking_conversations").upsert({
    company_id: companyId,
    phone_key: phoneKey,
    phone,
    step: "cancellation",
    context,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: "company_id,phone_key" });
  if (error) throw error;
}

async function showAppointments(
  context: WebhookContext,
  fromPhone: string,
  clientIds: string[],
  appointmentIds?: string[],
  page = 0,
) {
  const { admin, companyId, sessionId } = context;
  const { data: company, error: companyError } = await admin.from("companies")
    .select("name,timezone")
    .eq("id", companyId)
    .maybeSingle();
  if (companyError) throw companyError;

  let appointments: any[] = [];
  if (appointmentIds?.length) {
    const { data, error } = await admin.from("appointments")
      .select("id,starts_at,status,professional_id")
      .eq("company_id", companyId)
      .in("id", appointmentIds)
      .in("client_id", clientIds)
      .in("status", ["scheduled", "confirmed"])
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true });
    if (error) throw error;
    appointments = data ?? [];
  } else {
    const { data, error } = await admin.from("appointments")
      .select("id,starts_at,status,professional_id")
      .eq("company_id", companyId)
      .in("client_id", clientIds)
      .in("status", ["scheduled", "confirmed"])
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(100);
    if (error) throw error;
    appointments = data ?? [];
  }

  if (!appointments.length) {
    await sendText(sessionId, fromPhone, "Não encontrei agendamentos futuros ativos vinculados a este WhatsApp.");
    return "no-upcoming-appointment";
  }

  const professionalIds = [...new Set(appointments.map((item: any) => item.professional_id).filter(Boolean))];
  const { data: professionals, error: professionalsError } = professionalIds.length
    ? await admin.from("professionals").select("id,display_name").eq("company_id", companyId).in("id", professionalIds)
    : { data: [], error: null };
  if (professionalsError) throw professionalsError;
  const professionalNames = new Map((professionals ?? []).map((item: any) => [item.id, item.display_name]));

  const ids = appointments.map((item: any) => item.id);
  const key = normalizePhone(fromPhone);
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(appointments.length / pageSize));
  const safePage = Math.max(0, Math.min(page, pageCount - 1));
  const visible = appointments.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const timezone = company?.timezone || "America/Sao_Paulo";
  const rows = visible.map((appointment: any) => {
    const start = new Date(appointment.starts_at);
    const date = new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone, day: "2-digit", month: "2-digit",
    }).format(start);
    const time = new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(start);
    const status = appointment.status === "confirmed" ? "Confirmado" : "Aguardando confirmação";
    const professional = professionalNames.get(appointment.professional_id) || "Profissional";
    return {
      rowId: "cancel_" + appointment.id,
      title: (date + " às " + time).slice(0, 24),
      description: String(professional) + " • " + status,
    };
  });
  if (safePage > 0) rows.push({ rowId: "cancel_prev", title: "Agendamentos anteriores" });
  if (safePage + 1 < pageCount) rows.push({ rowId: "cancel_next", title: "Próximos agendamentos" });

  await saveConversation(admin, companyId, fromPhone, key, {
    appointmentIds: ids,
    page: safePage,
  });
  await sendList(sessionId, fromPhone, company?.name || "Barbearia", rows);
  return "cancellation-menu-shown";
}

export async function handleCancellationFlow(
  context: WebhookContext,
  fromPhone: string | null,
  messageText: string | null,
  selectedRowId: string | null,
): Promise<string | null> {
  if (!fromPhone) return "invalid-phone";
  const { admin, companyId, sessionId } = context;
  const phoneKey = normalizePhone(fromPhone);
  const clientIds = await findClientIds(admin, companyId, fromPhone);
  if (!clientIds.length) {
    await sendText(sessionId, fromPhone, "Não consegui localizar um cadastro vinculado a este WhatsApp. Confira se está usando o mesmo número informado no agendamento.");
    return "no-matching-client";
  }

  const conversation = await getConversation(admin, companyId, phoneKey);
  const state = conversation?.step === "cancellation"
    ? (conversation.context ?? {}) as { appointmentIds?: string[]; page?: number }
    : null;

  if (selectedRowId === "cancel_next" || selectedRowId === "cancel_prev") {
    if (!state?.appointmentIds?.length) {
      return await showAppointments(context, fromPhone, clientIds);
    }
    const nextPage = (state.page ?? 0) + (selectedRowId === "cancel_next" ? 1 : -1);
    return await showAppointments(context, fromPhone, clientIds, state.appointmentIds, nextPage);
  }

  if (selectedRowId?.startsWith("cancel_")) {
    const appointmentId = selectedRowId.slice("cancel_".length);
    if (!state?.appointmentIds?.includes(appointmentId)) {
      await sendText(sessionId, fromPhone, "Essa opção expirou. Vou atualizar seus agendamentos.");
      return await showAppointments(context, fromPhone, clientIds);
    }

    const { data: appointment, error: appointmentError } = await admin.from("appointments")
      .select("id,status,whatsapp_confirmation_status")
      .eq("id", appointmentId)
      .eq("company_id", companyId)
      .in("client_id", clientIds)
      .in("status", ["scheduled", "confirmed"])
      .gte("starts_at", new Date().toISOString())
      .maybeSingle();
    if (appointmentError) throw appointmentError;
    if (!appointment) {
      await sendText(sessionId, fromPhone, "Esse agendamento não está mais disponível para cancelamento. Vou atualizar sua lista.");
      return await showAppointments(context, fromPhone, clientIds);
    }

    const update: Record<string, unknown> = {
      status: "cancelled",
      cancellation_reason: "Cancelado pelo cliente via WhatsApp",
    };
    if (appointment.whatsapp_confirmation_status === "sent") {
      update.whatsapp_confirmation_status = "declined";
    }
    const { data: updated, error: updateError } = await admin.from("appointments")
      .update(update)
      .eq("id", appointmentId)
      .eq("company_id", companyId)
      .in("client_id", clientIds)
      .in("status", ["scheduled", "confirmed"])
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;

    await admin.from("whatsapp_booking_conversations").delete()
      .eq("company_id", companyId).eq("phone_key", phoneKey);
    if (!updated?.id) {
      await sendText(sessionId, fromPhone, "Esse agendamento já foi atualizado. Vou consultar seus horários novamente.");
      return await showAppointments(context, fromPhone, clientIds);
    }
    await sendText(sessionId, fromPhone, "Pronto! Seu agendamento foi cancelado com sucesso. O horário foi liberado na agenda. Se quiser marcar novamente, envie AGENDAR. 😊");
    return "appointment-cancelled";
  }

  if (state && conversation?.step === "cancellation" && messageText) {
    const text = messageText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (/cancel|desmar|nao vou|não poderei|nao poderei/.test(text)) {
      return await showAppointments(context, fromPhone, clientIds, state.appointmentIds, state.page ?? 0);
    }
  }

  return await showAppointments(context, fromPhone, clientIds);
}
