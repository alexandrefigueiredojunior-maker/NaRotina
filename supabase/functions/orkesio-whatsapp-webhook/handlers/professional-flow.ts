import type { WebhookContext } from "./router.ts";

type MenuRow = { rowId: string; title: string; description?: string };
type AgendaPeriod = { start: string; end: string; label: string };

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length === 11 && digits[2] === "9") digits = digits.slice(0, 2) + digits.slice(3);
  return digits;
}
function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function dateInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
function addDays(date: string, amount: number) {
  const value = new Date(date + "T12:00:00.000Z");
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
function zonedMidnight(date: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const guess = new Date(Date.UTC(year, month - 1, day));
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(guess);
  const values: Record<string, number> = {};
  for (const part of parts) if (part.type !== "literal") values[part.type] = Number(part.value);
  const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
  return new Date(Date.UTC(year, month - 1, day) - (represented - guess.getTime())).toISOString();
}
function dateLabel(date: string, timeZone = "UTC") {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}
function timeLabel(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}
function requestedPeriod(message: string, timeZone: string): AgendaPeriod | null {
  const text = normalizeText(message);
  const today = dateInZone(new Date(), timeZone);
  let startDate = today;
  let endDate = addDays(today, 1);
  let label = "de hoje";
  if (/\b(amanha)\b/.test(text)) {
    startDate = addDays(today, 1); endDate = addDays(startDate, 1); label = "de amanhã";
  } else if (/\b(semana|esta semana|essa semana|proxima semana|semana que vem)\b/.test(text)) {
    const weekday = new Date(today + "T12:00:00.000Z").getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const nextWeek = /proxima semana|semana que vem/.test(text);
    startDate = addDays(today, mondayOffset + (nextWeek ? 7 : 0));
    endDate = addDays(startDate, 7);
    label = nextWeek ? "da próxima semana" : "desta semana";
  } else if (/\b(proximos 7 dias|proximos sete dias)\b/.test(text)) {
    startDate = today; endDate = addDays(today, 7); label = "dos próximos 7 dias";
  } else if (/\b(mes|mensal)\b/.test(text)) {
    startDate = today.slice(0, 8) + "01";
    const [year, month] = startDate.split("-").map(Number);
    endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    label = "deste mês";
  } else {
    const weekdays: Record<string, number> = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
    const found = Object.entries(weekdays).find(([name]) => new RegExp("\\b" + name + "(?:-feira)?\\b").test(text));
    const explicit = text.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{4}))?\b/);
    const dayOnly = text.match(/\bdia\s+(\d{1,2})\b/);
    if (explicit || dayOnly) {
      let year = Number(explicit?.[3] ?? today.slice(0, 4));
      let month = Number(explicit?.[2] ?? today.slice(5, 7));
      let day = Number(explicit?.[1] ?? dayOnly?.[1]);
      let candidate = new Date(Date.UTC(year, month - 1, day));
      if (!explicit && candidate < new Date(today + "T00:00:00.000Z")) {
        month += 1;
        if (month > 12) { month = 1; year += 1; }
        candidate = new Date(Date.UTC(year, month - 1, day));
      }
      if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) return null;
      const date = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      startDate = date; endDate = addDays(date, 1); label = "de " + dateLabel(date);
    } else if (found) {
      const current = new Date(today + "T12:00:00.000Z").getUTCDay();
      let offset = (found[1] - current + 7) % 7;
      if (offset === 0 && /proxima|que vem/.test(text)) offset = 7;
      startDate = addDays(today, offset); endDate = addDays(startDate, 1); label = "de " + found[0];
    } else if (!/\b(hoje|agenda|agendamentos|horarios|compromissos)\b/.test(text)) return null;
  }
  return { start: zonedMidnight(startDate, timeZone), end: zonedMidnight(endDate, timeZone), label };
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
  if (!response.ok) throw new Error("Falha ao enviar resposta ao profissional pela Orkesio: " + response.status);
}
async function sendList(sessionId: string, to: string, companyName: string, title: string, description: string, sectionTitle: string, rows: MenuRow[]) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  if (!rows.length || rows.length > 10) throw new Error("Lista interativa fora do limite de opções.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : to.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST", headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      to: recipient, type: "list", text: title.slice(0, 60) + "\n" + description.slice(0, 1024),
      button_text: "Ver opções", footer: companyName.slice(0, 60),
      choices: rows.map(row => ({ id: row.rowId, title: row.title.slice(0, 24), section: sectionTitle.slice(0, 24), ...(row.description ? { description: row.description.slice(0, 72) } : {}) })),
    }), signal: AbortSignal.timeout(15000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("[orkesio-professional] list send failed", { status: response.status, body: body.slice(0, 400) });
    throw new Error("Falha ao enviar menu interativo pela Orkesio.");
  }
}

function statusLabel(status: string) {
  const labels: Record<string, string> = { scheduled: "Aguardando confirmação", confirmed: "Confirmado", in_progress: "Em atendimento", completed: "Concluído" };
  return labels[status] ?? status;
}
async function getConversation(admin: any, companyId: string, key: string) {
  const { data, error } = await admin.from("whatsapp_booking_conversations").select("id,phone,step,context,expires_at")
    .eq("company_id", companyId).eq("phone_key", key).maybeSingle();
  if (error) throw error;
  if (data && new Date(data.expires_at).getTime() <= Date.now()) {
    await admin.from("whatsapp_booking_conversations").delete().eq("id", data.id);
    return null;
  }
  return data;
}
async function saveConversation(admin: any, companyId: string, phone: string, key: string, step: string, context: Record<string, unknown>) {
  const { error } = await admin.from("whatsapp_booking_conversations").upsert({
    company_id: companyId, phone_key: key, phone, step, context,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: "company_id,phone_key" });
  if (error) throw error;
}
async function clearConversation(admin: any, companyId: string, key: string) {
  const { error } = await admin.from("whatsapp_booking_conversations").delete().eq("company_id", companyId).eq("phone_key", key);
  if (error) throw error;
}
async function getAppointmentsForDay(admin: any, companyId: string, professionalId: string, date: string, timezone: string) {
  const { data, error } = await admin.from("appointments")
    .select("id,client_id,starts_at,ends_at,status,total_amount,total_discount")
    .eq("company_id", companyId).eq("professional_id", professionalId)
    .in("status", ["scheduled", "confirmed", "in_progress"])
    .gte("starts_at", zonedMidnight(date, timezone)).lt("starts_at", zonedMidnight(addDays(date, 1), timezone))
    .order("starts_at", { ascending: true }).limit(100);
  if (error) throw error;
  return data ?? [];
}
async function showDateMenu(context: WebhookContext, professional: any, phone: string, key: string, state: Record<string, any>, dates: string[], title: string, description: string) {
  const { admin, companyId, sessionId } = context;
  const page = Math.max(0, Number(state.page ?? 0));
  const start = page * 8;
  const visible = dates.slice(start, start + 8);
  const rows: MenuRow[] = visible.map((date) => ({ rowId: "pro_date_" + date, title: dateLabel(date, "UTC"), description: date }));
  if (page > 0) rows.push({ rowId: "pro_dates_prev", title: "Datas anteriores" });
  if (start + 8 < dates.length) rows.push({ rowId: "pro_dates_next", title: "Próximas datas" });
  await saveConversation(admin, companyId, phone, key, String(state.step), { ...state, dates, page });
  await sendList(sessionId, phone, professional.companyName, title, description, "Datas", rows);
}
async function showAppointmentMenu(context: WebhookContext, professional: any, phone: string, key: string, date: string, state: Record<string, any>) {
  const { admin, companyId, sessionId } = context;
  const timezone = professional.timezone || "America/Sao_Paulo";
  const appointments = await getAppointmentsForDay(admin, companyId, professional.id, date, timezone);
  if (!appointments.length) {
    await sendText(sessionId, phone, "Não há agendamentos ativos nessa data. Vou mostrar as datas novamente.");
    return showCancellationDates(context, professional, phone, key, { ...state, page: 0 });
  }
  const ids = appointments.map((item: any) => item.id);
  const clientIds = [...new Set(appointments.map((item: any) => item.client_id).filter(Boolean))];
  const { data: clients, error } = clientIds.length
    ? await admin.from("clients").select("id,full_name").eq("company_id", companyId).in("id", clientIds)
    : { data: [], error: null };
  if (error) throw error;
  const names = new Map((clients ?? []).map((item: any) => [item.id, item.full_name]));
  const page = Math.max(0, Number(state.appointmentPage ?? 0));
  const start = page * 8;
  const visible = appointments.slice(start, start + 8);
  const rows: MenuRow[] = visible.map((item: any) => ({
    rowId: "pro_appt_" + item.id,
    title: timeLabel(item.starts_at, timezone) + " " + String(names.get(item.client_id) || "Cliente").slice(0, 12),
    description: statusLabel(item.status),
  }));
  if (page > 0) rows.push({ rowId: "pro_appts_prev", title: "Anteriores" });
  if (start + 8 < appointments.length) rows.push({ rowId: "pro_appts_next", title: "Próximos" });
  await saveConversation(admin, companyId, phone, key, "professional_appointment", { ...state, selectedDate: date, appointmentIds: ids, appointmentPage: page });
  await sendList(sessionId, phone, professional.companyName, "Agendamentos de " + dateLabel(date, "UTC"), "Selecione o atendimento que deseja gerenciar.", "Agendamentos", rows);
}
async function showCancellationDates(context: WebhookContext, professional: any, phone: string, key: string, state: Record<string, any>) {
  const { admin, companyId, sessionId } = context;
  const today = dateInZone(new Date(), professional.timezone);
  const { data: appointments, error } = await admin.from("appointments")
    .select("starts_at").eq("company_id", companyId).eq("professional_id", professional.id)
    .in("status", ["scheduled", "confirmed", "in_progress"]).gte("starts_at", zonedMidnight(today, professional.timezone))
    .order("starts_at", { ascending: true }).limit(1000);
  if (error) throw error;
  const dates = [...new Set((appointments ?? []).map((item: any) => dateInZone(new Date(item.starts_at), professional.timezone)))];
  if (!dates.length) {
    await clearConversation(admin, companyId, key);
    await sendText(sessionId, phone, "Não encontrei agendamentos futuros ativos na sua agenda.");
    return;
  }
  await showDateMenu(context, professional, phone, key, { ...state, step: "professional_dates" }, dates, "Escolha a data", "Selecione o dia que deseja consultar ou gerenciar.");
}
async function showActionMenu(context: WebhookContext, professional: any, phone: string, key: string, appointment: any, clientName: string) {
  const { admin, companyId, sessionId } = context;
  await saveConversation(admin, companyId, phone, key, "professional_action", { appointmentId: appointment.id, clientName });
  await sendList(sessionId, phone, professional.companyName, "O que deseja fazer?", clientName + " — " + timeLabel(appointment.starts_at, professional.timezone), "Ações", [
    { rowId: "pro_action_cancel", title: "Cancelar agendamento" },
    { rowId: "pro_action_message", title: "Mandar mensagem" },
    { rowId: "pro_action_edit", title: "Editar data e horário" },
  ]);
}
async function showEditDates(context: WebhookContext, professional: any, phone: string, key: string, state: Record<string, any>) {
  const { admin, companyId, sessionId } = context;
  const today = dateInZone(new Date(), professional.timezone);
  const { data: settings, error: settingsError } = await admin.from("company_settings").select("max_booking_days_ahead").eq("company_id", companyId).maybeSingle();
  if (settingsError) throw settingsError;
  const maxDays = Math.min(90, Math.max(7, Number(settings?.max_booking_days_ahead ?? 60)));
  const { data: configuredShifts, error: shiftsError } = await admin.from("professional_work_shifts")
    .select("weekday").eq("company_id", companyId).eq("professional_id", professional.id);
  if (shiftsError) throw shiftsError;
  const { data: professionalHours, error: hoursError } = configuredShifts?.length
    ? { data: [], error: null }
    : await admin.from("professional_hours")
      .select("weekday,is_working").eq("company_id", companyId).eq("professional_id", professional.id).eq("is_working", true);
  if (hoursError) throw hoursError;
  const weekdays = new Set([
    ...(configuredShifts ?? []).map((item: any) => Number(item.weekday)),
    ...(professionalHours ?? []).map((item: any) => Number(item.weekday)),
  ]);
  const dates: string[] = [];
  for (let offset = 0; offset <= maxDays; offset++) {
    const date = addDays(today, offset);
    const weekday = new Date(date + "T12:00:00.000Z").getUTCDay();
    if (weekdays.has(weekday)) dates.push(date);
  }
  if (!dates.length) {
    await sendText(sessionId, phone, "Não encontrei dias de trabalho disponíveis na sua grade para reagendar.");
    return;
  }
  const nextState = { ...state, step: "professional_edit_dates", page: 0, dates };
  const visible = dates.slice(0, 8);
  const rows: MenuRow[] = visible.map((date) => ({ rowId: "pro_edit_date_" + date, title: dateLabel(date, "UTC"), description: date }));
  if (dates.length > 8) rows.push({ rowId: "pro_edit_dates_next", title: "Próximas datas" });
  await saveConversation(admin, companyId, phone, key, "professional_edit_dates", nextState);
  await sendList(sessionId, phone, professional.companyName, "Escolha a nova data", "Vou mostrar somente horários livres para esse atendimento.", "Datas disponíveis", rows);
}
async function showEditSlots(context: WebhookContext, professional: any, phone: string, key: string, state: Record<string, any>, date: string) {
  const { admin, companyId, sessionId } = context;
  const { data: item, error: itemError } = await admin.from("appointment_items")
    .select("service_id,duration_minutes_snapshot").eq("company_id", companyId).eq("appointment_id", state.appointmentId)
    .order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (itemError) throw itemError;
  if (!item?.service_id || !item.duration_minutes_snapshot) {
    await sendText(sessionId, phone, "Não consegui identificar o serviço desse agendamento para calcular a duração.");
    return;
  }
  const { data: company, error: companyError } = await admin.from("companies").select("slug").eq("id", companyId).maybeSingle();
  if (companyError) throw companyError;
  const { data: rawSlots, error: slotsError } = await admin.rpc("get_public_booking_slots", {
    p_slug: company.slug, p_service_id: item.service_id, p_professional_id: professional.id, p_date: date,
  });
  if (slotsError) throw slotsError;
  const slots = Array.isArray(rawSlots) ? rawSlots : [];
  if (!slots.length) {
    await sendText(sessionId, phone, "Não há horários livres nessa data. Escolha outra.");
    return showEditDates(context, professional, phone, key, { ...state, page: 0 });
  }
  const rows: MenuRow[] = slots.slice(0, 8).map((slot: any, index: number) => ({ rowId: "pro_edit_slot_" + index, title: String(slot.label) }));
  if (slots.length > 8) rows.push({ rowId: "pro_edit_slots_next", title: "Próximos horários" });
  await saveConversation(admin, companyId, phone, key, "professional_edit_slots", { ...state, serviceId: item.service_id, selectedDate: date, slots, slotPage: 0, duration: item.duration_minutes_snapshot });
  await sendList(sessionId, phone, professional.companyName, "Escolha o novo horário", "Horários livres em " + dateLabel(date, "UTC") + ".", "Horários", rows);
}
async function handleSelection(context: WebhookContext, professional: any, phone: string, key: string, state: Record<string, any>, step: string, rowId: string) {
  const { admin, companyId, sessionId } = context;
  if (step === "professional_dates") {
    if (rowId === "pro_dates_next" || rowId === "pro_dates_prev") {
      const page = Math.max(0, Number(state.page ?? 0) + (rowId.endsWith("next") ? 1 : -1));
      return showDateMenu(context, professional, phone, key, { ...state, page }, state.dates ?? [], "Escolha a data", "Selecione o dia que deseja consultar ou gerenciar.");
    }
    if (rowId.startsWith("pro_date_")) return showAppointmentMenu(context, professional, phone, key, rowId.slice(9), state);
  }
  if (step === "professional_appointment" && (rowId === "pro_appts_next" || rowId === "pro_appts_prev")) {
    const page = Math.max(0, Number(state.appointmentPage ?? 0) + (rowId.endsWith("next") ? 1 : -1));
    return showAppointmentMenu(context, professional, phone, key, String(state.selectedDate), { ...state, appointmentPage: page });
  }
  if (step === "professional_appointment" && rowId.startsWith("pro_appt_")) {
    const appointmentId = rowId.slice(9);
    if (!(state.appointmentIds ?? []).includes(appointmentId)) return showCancellationDates(context, professional, phone, key, {});
    const { data: appointment, error } = await admin.from("appointments")
      .select("id,client_id,starts_at,status").eq("id", appointmentId).eq("company_id", companyId)
      .eq("professional_id", professional.id).maybeSingle();
    if (error) throw error;
    if (!appointment || ["cancelled", "no_show", "completed"].includes(appointment.status)) {
      await sendText(sessionId, phone, "Esse agendamento não está mais disponível para alteração.");
      return showCancellationDates(context, professional, phone, key, {});
    }
    const { data: client, error: clientError } = await admin.from("clients").select("full_name,phone")
      .eq("id", appointment.client_id).eq("company_id", companyId).maybeSingle();
    if (clientError) throw clientError;
    await showActionMenu(context, professional, phone, key, appointment, client?.full_name ?? "Cliente");
    return;
  }
  if (step === "professional_action") {
    const appointmentId = String(state.appointmentId ?? "");
    const { data: appointment, error } = await admin.from("appointments")
      .select("id,client_id,starts_at,ends_at,status").eq("id", appointmentId)
      .eq("company_id", companyId).eq("professional_id", professional.id).maybeSingle();
    if (error) throw error;
    if (!appointment || ["cancelled", "no_show", "completed"].includes(appointment.status)) {
      await sendText(sessionId, phone, "Esse agendamento não pode mais ser alterado.");
      await clearConversation(admin, companyId, key);
      return;
    }
    if (rowId === "pro_action_cancel") {
      const { data: updated, error: updateError } = await admin.from("appointments")
        .update({ status: "cancelled", cancellation_reason: "Cancelado pelo profissional via WhatsApp" })
        .eq("id", appointment.id).eq("company_id", companyId).eq("professional_id", professional.id)
        .in("status", ["scheduled", "confirmed", "in_progress"]).select("id").maybeSingle();
      if (updateError) throw updateError;
      await clearConversation(admin, companyId, key);
      await sendText(sessionId, phone, updated?.id
        ? "Agendamento cancelado. A mensagem de cancelamento foi colocada na fila para o cliente. ✅"
        : "O agendamento já havia sido alterado. Não fiz nenhuma nova alteração.");
      return;
    }
    if (rowId === "pro_action_message") {
      const { data: client, error: clientError } = await admin.from("clients").select("full_name,phone")
        .eq("id", appointment.client_id).eq("company_id", companyId).maybeSingle();
      if (clientError) throw clientError;
      const clientPhone = client?.phone ? String(client.phone).replace(/\D/g, "") : "";
      if (!clientPhone) {
        await sendText(sessionId, phone, "Esse cliente não possui telefone cadastrado.");
      } else {
        const intlPhone = clientPhone.startsWith("55") ? clientPhone : "55" + clientPhone;
        await sendText(sessionId, phone, "Cliente: " + (client?.full_name ?? "Cliente") + "\n+" + intlPhone + "\nhttps://wa.me/" + intlPhone);
      }
      await clearConversation(admin, companyId, key);
      return;
    }
    if (rowId === "pro_action_edit") return showEditDates(context, professional, phone, key, { appointmentId: appointment.id });
  }
  if (step === "professional_edit_dates") {
    if (rowId === "pro_edit_dates_next" || rowId === "pro_edit_dates_prev") {
      const page = Math.max(0, Number(state.page ?? 0) + (rowId.endsWith("next") ? 1 : -1));
      const dates = state.dates ?? [];
      const start = page * 8;
      const rows: MenuRow[] = dates.slice(start, start + 8).map((date: string) => ({ rowId: "pro_edit_date_" + date, title: dateLabel(date, "UTC"), description: date }));
      if (page > 0) rows.push({ rowId: "pro_edit_dates_prev", title: "Datas anteriores" });
      if (start + 8 < dates.length) rows.push({ rowId: "pro_edit_dates_next", title: "Próximas datas" });
      await saveConversation(admin, companyId, phone, key, step, { ...state, page });
      await sendList(sessionId, phone, professional.companyName, "Escolha a nova data", "Selecione a data para o novo horário.", "Datas disponíveis", rows);
      return;
    }
    if (rowId.startsWith("pro_edit_date_")) return showEditSlots(context, professional, phone, key, state, rowId.slice(14));
  }
  if (step === "professional_edit_slots") {
    if (rowId === "pro_edit_slots_next" || rowId === "pro_edit_slots_prev") {
      const page = Math.max(0, Number(state.slotPage ?? 0) + (rowId.endsWith("next") ? 1 : -1));
      const slots = state.slots ?? [];
      const start = page * 8;
      const rows: MenuRow[] = slots.slice(start, start + 8).map((slot: any, index: number) => ({ rowId: "pro_edit_slot_" + (start + index), title: String(slot.label) }));
      if (page > 0) rows.push({ rowId: "pro_edit_slots_prev", title: "Horários anteriores" });
      if (start + 8 < slots.length) rows.push({ rowId: "pro_edit_slots_next", title: "Próximos horários" });
      await saveConversation(admin, companyId, phone, key, step, { ...state, slotPage: page });
      await sendList(sessionId, phone, professional.companyName, "Escolha o novo horário", "Horários livres em " + dateLabel(String(state.selectedDate), "UTC") + ".", "Horários", rows);
      return;
    }
    if (rowId.startsWith("pro_edit_slot_")) {
      const index = Number(rowId.slice(14));
      const slot = state.slots?.[index];
      if (!slot?.starts_at) return showEditSlots(context, professional, phone, key, state, String(state.selectedDate));
      const { data: freshSlots, error: freshError } = await admin.rpc("get_public_booking_slots", {
        p_slug: professional.slug, p_service_id: state.serviceId, p_professional_id: professional.id, p_date: state.selectedDate,
      });
      if (freshError) throw freshError;
      const stillAvailable = (Array.isArray(freshSlots) ? freshSlots : []).some((item: any) => new Date(item.starts_at).getTime() === new Date(slot.starts_at).getTime());
      if (!stillAvailable) {
        await sendText(sessionId, phone, "Esse horário acabou de ser ocupado. Escolha outro.");
        return showEditSlots(context, professional, phone, key, state, String(state.selectedDate));
      }
      const { data: appointmentItem, error: itemError } = await admin.from("appointment_items")
        .select("duration_minutes_snapshot").eq("company_id", companyId).eq("appointment_id", state.appointmentId)
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (itemError) throw itemError;
      const endsAt = new Date(new Date(slot.starts_at).getTime() + Number(appointmentItem?.duration_minutes_snapshot ?? 0) * 60000).toISOString();
      const { data: updated, error: updateError } = await admin.from("appointments")
        .update({ starts_at: slot.starts_at, ends_at: endsAt })
        .eq("id", state.appointmentId).eq("company_id", companyId).eq("professional_id", professional.id)
        .in("status", ["scheduled", "confirmed"]).select("id").maybeSingle();
      if (updateError) {
        if (updateError.code === "23P01" || /intervalo|horário|horario/i.test(updateError.message ?? "")) {
          await sendText(sessionId, phone, "Esse horário não está mais disponível. Escolha outro.");
          return showEditSlots(context, professional, phone, key, state, String(state.selectedDate));
        }
        throw updateError;
      }
      await clearConversation(admin, companyId, key);
      await sendText(sessionId, phone, updated?.id
        ? "Agendamento atualizado para " + dateLabel(String(state.selectedDate), "UTC") + " às " + String(slot.label) + ". ✅"
        : "O agendamento foi alterado por outra ação e não foi atualizado.");
      return;
    }
  }
  await sendText(sessionId, phone, "Não consegui identificar essa opção. Envie novamente o pedido para abrir o menu.");
}
export async function handleProfessionalMessage(
  context: WebhookContext,
  fromPhone: string,
  message: string | null,
  selectedRowId: string | null = null,
): Promise<{ matched: boolean; result: string }> {
  const { admin, companyId, sessionId } = context;
  const phoneKey = normalizePhone(fromPhone);
  if (!/^\d{10}$/.test(phoneKey)) return { matched: false, result: "invalid-phone" };
  const { data: professionals, error: professionalError } = await admin.from("professionals")
    .select("id,display_name,phone").eq("company_id", companyId).eq("is_active", true);
  if (professionalError) throw professionalError;
  const matches = (professionals ?? []).filter((professional: any) => professional.phone && normalizePhone(String(professional.phone)) === phoneKey);
  if (!matches.length) return { matched: false, result: "not-professional" };
  if (matches.length > 1) {
    console.error("[whatsapp-professional] duplicate phone mapping", { companyId, professionalIds: matches.map((item: any) => item.id) });
    await sendText(sessionId, fromPhone, "Este WhatsApp está vinculado a mais de um profissional. Peça à administração para corrigir os telefones cadastrados antes de continuar.");
    return { matched: true, result: "ambiguous-professional" };
  }
  const { data: company, error: companyError } = await admin.from("companies").select("timezone,name,slug").eq("id", companyId).maybeSingle();
  if (companyError) throw companyError;
  const professional = { ...matches[0], companyName: company?.name ?? "Agenda", timezone: company?.timezone || "America/Sao_Paulo", slug: company?.slug };
  const conversation = await getConversation(admin, companyId, phoneKey);
  const step = String(conversation?.step ?? "");
  const state = (conversation?.context ?? {}) as Record<string, any>;
  const text = message ?? "";
  const normalized = normalizeText(text);
  const isCancelIntent = /\b(cancelar|cancela|cancelamento|desmarcar|desmarca|desmarque|desmarquei|liberar horario|liberar o horario|nao vou conseguir|nao vou poder|nao poderei ir|nao poderei comparecer|nao posso comparecer)\b/.test(normalized);
  const isEditIntent = /\b(editar|alterar|mudar|remarcar|reagendar)\b/.test(normalized);
  const isAgendaIntent = /\b(agenda|agendamentos|horarios|compromissos)\b/.test(normalized);

  if (selectedRowId && step.startsWith("professional_")) {
    await handleSelection(context, professional, fromPhone, phoneKey, state, step, selectedRowId);
    return { matched: true, result: "professional-menu-selection:" + step };
  }
  if (step.startsWith("professional_") && !selectedRowId && !isCancelIntent && !isEditIntent && !isAgendaIntent) {
    if (step === "professional_edit_slots" && /^\d{1,2}:\d{2}$/.test(text.trim())) {
      const index = (state.slots ?? []).findIndex((slot: any) => String(slot.label) === text.trim());
      if (index >= 0) {
        await handleSelection(context, professional, fromPhone, phoneKey, state, step, "pro_edit_slot_" + index);
        return { matched: true, result: "professional-edit-slot-text" };
      }
    }
    if (step === "professional_action" && /cancelar|mensagem|editar/i.test(normalized)) {
      const action = /cancelar/.test(normalized) ? "pro_action_cancel" : /mensagem/.test(normalized) ? "pro_action_message" : "pro_action_edit";
      await handleSelection(context, professional, fromPhone, phoneKey, state, step, action);
      return { matched: true, result: "professional-action-text" };
    }
    await sendText(sessionId, fromPhone, "Você tem um menu de agenda em andamento. Selecione uma opção no menu enviado ou envie CANCELAR para recomeçar.");
    return { matched: true, result: "professional-awaiting-selection" };
  }
  if (isCancelIntent) {
    await showCancellationDates(context, professional, fromPhone, phoneKey, {});
    return { matched: true, result: "professional-cancellation-menu" };
  }
  if (isEditIntent && step.startsWith("professional_")) {
    if (state.appointmentId) return showEditDates(context, professional, fromPhone, phoneKey, state).then(() => ({ matched: true, result: "professional-edit-menu" }));
  }
  const period = requestedPeriod(text, professional.timezone);
  if (period || isAgendaIntent) {
    const selectedPeriod = period ?? requestedPeriod("hoje", professional.timezone)!;
    const { data: appointments, error: appointmentsError } = await admin.from("appointments")
      .select("id,client_id,starts_at,ends_at,status,total_amount,total_discount").eq("company_id", companyId)
      .eq("professional_id", professional.id).not("status", "in", '("cancelled","no_show")')
      .gte("starts_at", selectedPeriod.start).lt("starts_at", selectedPeriod.end)
      .order("starts_at", { ascending: true }).limit(100);
    if (appointmentsError) throw appointmentsError;
    if (!appointments?.length) {
      await sendText(sessionId, fromPhone, "Sua agenda " + selectedPeriod.label + " está livre. 😊");
      return { matched: true, result: "agenda-empty" };
    }
    const clientIds = [...new Set(appointments.map((item: any) => item.client_id).filter(Boolean))];
    const { data: clients, error: clientsError } = clientIds.length ? await admin.from("clients").select("id,full_name").eq("company_id", companyId).in("id", clientIds) : { data: [], error: null };
    if (clientsError) throw clientsError;
    const names = new Map((clients ?? []).map((item: any) => [item.id, item.full_name]));
    const lines = appointments.map((item: any, index: number) =>
      (index + 1) + ". *" + timeLabel(item.starts_at, professional.timezone) + "–" + timeLabel(item.ends_at, professional.timezone) + "* — " + (names.get(item.client_id) || "Cliente") + "\n   " + statusLabel(item.status));
    const total = appointments.reduce((sum: number, item: any) => sum + Number(item.total_amount ?? 0) - Number(item.total_discount ?? 0), 0);
    await sendText(sessionId, fromPhone, "📅 *Sua agenda " + selectedPeriod.label + "*\n\n" + lines.join("\n\n") + "\n\n*Total:* " + appointments.length + "\n*Valor previsto:* " + new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(total));
    return { matched: true, result: "agenda-shown" };
  }
  await sendText(sessionId, fromPhone, "Olá, " + professional.display_name + "! 💈\n\nPosso consultar sua agenda (ex.: *agenda de sexta*), cancelar agendamentos, abrir a conversa com um cliente ou editar data e horário.\n\nExemplo: *Quero cancelar um horário*.");
  return { matched: true, result: "professional-help" };
}
