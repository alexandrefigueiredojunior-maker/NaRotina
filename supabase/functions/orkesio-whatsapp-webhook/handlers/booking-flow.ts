import type { WebhookContext } from "./router.ts";

type Slot = { starts_at: string; label: string; professional_id: string };
type BookingState = {
  clientName?: string;
  serviceId?: string;
  serviceName?: string;
  servicePage?: number;
  professionalIds?: string[];
  professionalName?: string;
  professionalPage?: number;
  dateOffset?: number;
  selectedDate?: string;
  slots?: Slot[];
  slotPage?: number;
  selectedSlot?: Slot;
};

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function phoneKey(value: string) {
  let valueDigits = digits(value);
  if (valueDigits.startsWith("00")) valueDigits = valueDigits.slice(2);
  if (valueDigits.startsWith("55")) valueDigits = valueDigits.slice(2);
  if (valueDigits.length === 11 && valueDigits[2] === "9") {
    valueDigits = valueDigits.slice(0, 2) + valueDigits.slice(3);
  }
  return valueDigits;
}

function dateAtOffset(date: string, offset: number) {
  const value = new Date(date + "T12:00:00.000Z");
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function localDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(value + "T12:00:00.000Z"));
}

function money(value: unknown) {
  const amount = Number(value ?? 0);
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function sendText(sessionId: string, to: string, text: string) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : digits(to);
  const response = await fetch(baseUrl + "/messages", {
    method: "POST", headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "text", text }), signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    console.error("[orkesio-booking] text send rejected", { status: response.status, body: (await response.text()).slice(0, 400) });
    throw new Error("Falha ao enviar mensagem pela Orkesio.");
  }
}
async function sendList(sessionId: string, to: string, companyName: string, title: string, description: string, sectionTitle: string, rows: { rowId: string; title: string; description?: string }[]) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  if (!rows.length || rows.length > 10) throw new Error("Lista interativa fora do limite de opções.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : digits(to);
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
    console.error("[orkesio-booking] list send rejected", { status: response.status, response: body.slice(0, 500) });
    throw new Error("A Orkesio recusou a lista interativa.");
  }
}

async function sendCarousel(
  sessionId: string,
  to: string,
  text: string,
  cards: { type: "image"; url: string; text: string; choices: { id: string; title: string }[] }[],
) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) throw new Error("ORKESIO_API_KEY não configurada.");
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("ORKESIO_BASE_URL não configurada.");
  if (cards.length < 2 || cards.length > 10) throw new Error("Carrossel fora do limite de cartões.");
  const recipient = to.endsWith("@g.us") || to.endsWith("@s.whatsapp.net") || to.endsWith("@lid") ? to : digits(to);
  const response = await fetch(baseUrl + "/messages", {
    method: "POST",
    headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "carousel", text, cards }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("[orkesio-booking] carousel send rejected", { status: response.status, response: body.slice(0, 500) });
    throw new Error("A Orkesio recusou o carrossel interativo.");
  }
}

const CAROUSEL_FALLBACK_IMAGE = "https://placehold.co/640x480/jpeg?text=Foto+nao+cadastrada";

async function getCompany(admin: any, companyId: string) {
  const { data, error } = await admin.from("companies")
    .select("id,slug,name,timezone")
    .eq("id", companyId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.slug) throw new Error("Barbearia não encontrada.");
  return data;
}

async function getConversation(admin: any, companyId: string, key: string) {
  const { data, error } = await admin.from("whatsapp_booking_conversations")
    .select("id,phone,step,context,expires_at")
    .eq("company_id", companyId)
    .eq("phone_key", key)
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
  key: string,
  step: string,
  context: BookingState,
) {
  const { error } = await admin.from("whatsapp_booking_conversations").upsert({
    company_id: companyId,
    phone_key: key,
    phone,
    step,
    context,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: "company_id,phone_key" });
  if (error) throw error;
}

export async function clearBookingConversation(admin: any, companyId: string, fromPhone: string | null) {
  if (!fromPhone) return;
  const key = phoneKey(fromPhone);
  if (!key) return;
  const { error } = await admin.from("whatsapp_booking_conversations")
    .delete()
    .eq("company_id", companyId)
    .eq("phone_key", key);
  if (error) throw error;
}

async function showServices(
  admin: any,
  sessionId: string,
  phone: string,
  company: any,
  state: BookingState,
) {
  const { data: services, error } = await admin.from("services")
    .select("id,name,description,price,duration_minutes,image_url")
    .eq("company_id", company.id)
    .eq("is_active", true)
    .order("display_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  if (!services?.length) {
    await sendText(sessionId, phone, "No momento, esta barbearia não possui serviços disponíveis para agendamento.");
    return;
  }

  const page = Math.max(0, state.servicePage ?? 0);
  const pageSize = 8;
  const start = page * pageSize;
  const visible = services.slice(start, start + pageSize);
  const cards = visible.map((service: any) => ({
    type: "image" as const,
    url: typeof service.image_url === "string" && service.image_url.trim() ? service.image_url : CAROUSEL_FALLBACK_IMAGE,
    text: String(service.name).slice(0, 120) + "\n" + money(service.price),
    choices: [{ id: "svc_" + service.id, title: "Selecionar serviço" }],
  }));
  if (start + pageSize < services.length) cards.push({
    type: "image" as const, url: CAROUSEL_FALLBACK_IMAGE, text: "Ver mais serviços",
    choices: [{ id: "svc_next", title: "Próxima página" }],
  });
  if (page > 0) cards.push({
    type: "image" as const, url: CAROUSEL_FALLBACK_IMAGE, text: "Voltar aos serviços anteriores",
    choices: [{ id: "svc_prev", title: "Página anterior" }],
  });

  await saveConversation(admin, company.id, phone, phoneKey(phone), "service", state);
  if (cards.length === 1) {
    const service = visible[0];
    await sendList(sessionId, phone, company.name, "Vamos agendar! 💈", "Escolha o serviço que deseja realizar.", "Serviços", [
      { rowId: "svc_" + service.id, title: String(service.name).slice(0, 24), description: money(service.price) },
    ]);
    return;
  }
  await sendCarousel(sessionId, phone, "Vamos agendar! 💈\nEscolha o serviço que deseja realizar.", cards);
}

async function showProfessionals(
  admin: any,
  sessionId: string,
  phone: string,
  company: any,
  state: BookingState,
) {
  const { data: links, error: linksError } = await admin.from("professional_services")
    .select("professional_id")
    .eq("company_id", company.id)
    .eq("service_id", state.serviceId);
  if (linksError) throw linksError;
  const ids = [...new Set((links ?? []).map((item: any) => item.professional_id).filter(Boolean))];
  const { data: professionals, error } = ids.length
    ? await admin.from("professionals").select("id,display_name,image_url").eq("company_id", company.id).eq("is_active", true).in("id", ids).order("display_name")
    : { data: [], error: null };
  if (error) throw error;
  if (!professionals?.length) {
    await sendText(sessionId, phone, "Não encontrei profissionais ativos para esse serviço. Escolha outro serviço.");
    await showServices(admin, sessionId, phone, company, {});
    return;
  }

  state.professionalIds = professionals.map((p: any) => p.id);
  const page = Math.max(0, state.professionalPage ?? 0);
  const pageSize = 7;
  const start = page * pageSize;
  const visible = professionals.slice(start, start + pageSize);
  const cards: { type: "image"; url: string; text: string; choices: { id: string; title: string }[] }[] = visible.map((professional: any) => ({
    type: "image",
    url: typeof professional.image_url === "string" && professional.image_url.trim() ? professional.image_url : CAROUSEL_FALLBACK_IMAGE,
    text: String(professional.display_name).slice(0, 120),
    choices: [{ id: "pro_" + professional.id, title: "Selecionar profissional" }],
  }));
  if (start + pageSize < professionals.length) cards.push({
    type: "image", url: CAROUSEL_FALLBACK_IMAGE, text: "Ver mais profissionais",
    choices: [{ id: "pro_next", title: "Próxima página" }],
  });
  if (page > 0) cards.push({
    type: "image", url: CAROUSEL_FALLBACK_IMAGE, text: "Voltar aos profissionais anteriores",
    choices: [{ id: "pro_prev", title: "Página anterior" }],
  });

  await saveConversation(admin, company.id, phone, phoneKey(phone), "professional", state);
  if (cards.length === 1) {
    const professional = visible[0];
    await sendList(sessionId, phone, company.name, "Escolha o profissional", "Quem você prefere para esse serviço?", "Profissionais", [
      { rowId: "pro_" + professional.id, title: String(professional.display_name).slice(0, 24) },
    ]);
    return;
  }
  await sendCarousel(sessionId, phone, "Escolha o profissional\nQuem você prefere para esse serviço?", cards);
}

async function getSlotsForDate(admin: any, slug: string, serviceId: string, professionalIds: string[], date: string) {
  const results = await Promise.all(professionalIds.map(async (professionalId) => {
    const { data, error } = await admin.rpc("get_public_booking_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_professional_id: professionalId,
      p_date: date,
    });
    if (error) throw error;
    return { professionalId, slots: Array.isArray(data) ? data : [] };
  }));

  const byTime = new Map<string, Slot>();
  for (const result of results) {
    for (const slot of result.slots as any[]) {
      const startsAt = String(slot.starts_at ?? "");
      const label = String(slot.label ?? "");
      if (startsAt && label && !byTime.has(startsAt)) {
        byTime.set(startsAt, { starts_at: startsAt, label, professional_id: result.professionalId });
      }
    }
  }
  return [...byTime.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

async function showDates(
  admin: any,
  sessionId: string,
  phone: string,
  company: any,
  state: BookingState,
) {
  const { data: settings, error } = await admin.from("company_settings")
    .select("max_booking_days_ahead")
    .eq("company_id", company.id)
    .maybeSingle();
  if (error) throw error;
  const maxDays = Math.max(1, Math.min(90, Number(settings?.max_booking_days_ahead ?? 60)));
  const today = localDate(company.timezone || "America/Sao_Paulo");
  const offset = Math.max(0, state.dateOffset ?? 0);
  const days = Array.from({ length: 7 }, (_, index) => offset + index)
    .filter((day) => day <= maxDays);
  const rows: { rowId: string; title: string; description?: string }[] = [];

  for (const dayOffset of days) {
    const date = dateAtOffset(today, dayOffset);
    const slots = await getSlotsForDate(admin, company.slug, state.serviceId!, state.professionalIds ?? [], date);
    if (slots.length) {
      rows.push({ rowId: "date_" + date, title: dateLabel(date), description: slots.length + " horário(s) disponível(is)" });
    }
  }

  if (offset + 7 <= maxDays) rows.push({ rowId: "date_next", title: "Próximos dias" });
  if (offset > 0) rows.push({ rowId: "date_prev", title: "Dias anteriores" });

  if (!rows.length) {
    await sendText(sessionId, phone, "Não encontrei horários disponíveis nesse período. Vou mostrar os próximos dias.");
    if (offset + 7 <= maxDays) {
      state.dateOffset = offset + 7;
      await showDates(admin, sessionId, phone, company, state);
    } else {
      await sendText(sessionId, phone, "Não há horários disponíveis nos próximos dias. Tente novamente mais tarde ou fale diretamente com a barbearia.");
    }
    return;
  }

  await saveConversation(admin, company.id, phone, phoneKey(phone), "date", state);
  await sendList(sessionId, phone, company.name, "Escolha o dia", "Veja os dias com horários disponíveis para o serviço escolhido.", "Datas disponíveis", rows);
}

async function showSlots(
  admin: any,
  sessionId: string,
  phone: string,
  company: any,
  state: BookingState,
) {
  const slots = await getSlotsForDate(admin, company.slug, state.serviceId!, state.professionalIds ?? [], state.selectedDate!);
  state.slots = slots;
  if (!slots.length) {
    await sendText(sessionId, phone, "Os horários desse dia acabaram de ficar indisponíveis. Escolha outra data.");
    await showDates(admin, sessionId, phone, company, state);
    return;
  }

  const page = Math.max(0, state.slotPage ?? 0);
  const start = page * 8;
  const visible = slots.slice(start, start + 8);
  const rows: { rowId: string; title: string; description?: string }[] = visible.map((slot, index) => ({
    rowId: "slot_" + (start + index),
    title: slot.label,
  }));
  if (page > 0) rows.push({ rowId: "slot_prev", title: "Horários anteriores" });
  if (start + 8 < slots.length) rows.push({ rowId: "slot_next", title: "Ver mais horários" });

  await saveConversation(admin, company.id, phone, phoneKey(phone), "slot", state);
  await sendList(sessionId, phone, company.name, "Horários disponíveis", "Escolha um horário para " + dateLabel(state.selectedDate!), "Horários", rows);
}

async function showBookingConfirmation(
  admin: any,
  sessionId: string,
  phone: string,
  company: any,
  state: BookingState,
) {
  const slot = state.selectedSlot;
  if (!slot) throw new Error("Horário selecionado não encontrado.");
  await saveConversation(admin, company.id, phone, phoneKey(phone), "confirm", state);
  await sendList(
    sessionId,
    phone,
    company.name,
    "Confirme seu agendamento",
    state.serviceName + " com " + state.professionalName + " em " + dateLabel(state.selectedDate!) + " às " + slot.label + ".",
    "Confirmar",
    [
      { rowId: "booking_confirm", title: "Confirmar agendamento" },
      { rowId: "booking_change_time", title: "Escolher outro horário" },
      { rowId: "booking_change_professional", title: "Trocar profissional" },
      { rowId: "booking_change_service", title: "Trocar serviço" },
      { rowId: "booking_cancel", title: "Cancelar" },
    ],
  );
}

export async function handleBookingFlow(
  context: WebhookContext,
  fromPhone: string | null,
  messageText: string | null,
  selectedRowId: string | null,
): Promise<string | null> {
  if (!fromPhone || !/^\d{10,15}$/.test(digits(fromPhone))) return null;
  const { admin, companyId, sessionId } = context;
  const key = phoneKey(fromPhone);
  if (key.length !== 10) return null;

  const company = await getCompany(admin, companyId);
  const { data: companySettings, error: settingsError } = await admin.from("company_settings")
    .select("whatsapp")
    .eq("company_id", companyId)
    .maybeSingle();
  if (settingsError) throw settingsError;
  if (companySettings?.whatsapp?.enabled !== true) return "booking-disabled";

  const { data: integration, error: integrationError } = await admin.from("company_whatsapp_integrations")
    .select("status")
    .eq("company_id", companyId)
    .maybeSingle();
  if (integrationError) throw integrationError;
  if (integration?.status !== "connected") return "whatsapp-not-connected";

  let conversation = await getConversation(admin, companyId, key);
  const isStart = !!messageText && /^(AGENDAR|MARCAR|AGENDAMENTO|HORARIO|HORARIOS)$/i.test(
    messageText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(),
  );

  if (isStart) {
    await clearBookingConversation(admin, companyId, fromPhone);
    conversation = null;
    selectedRowId = null;
  }

  if (!conversation) {
    const { data: client, error: clientError } = await admin.rpc("get_public_booking_client", {
      p_slug: company.slug,
      p_phone: fromPhone,
    });
    if (clientError) throw clientError;
    if (client?.found && client.full_name) {
      const state: BookingState = { clientName: String(client.full_name), servicePage: 0 };
      await showServices(admin, sessionId, fromPhone, company, state);
      return "booking-started";
    }
    const state: BookingState = {};
    await saveConversation(admin, companyId, fromPhone, key, "name", state);
    await sendText(sessionId, fromPhone, "Olá! 😊 Vamos fazer seu agendamento. Para começar, me diga seu nome completo.");
    return "booking-name-requested";
  }

  const state = (conversation.context ?? {}) as BookingState;
  const step = String(conversation.step ?? "");

  if (step === "name") {
    const name = messageText?.trim() ?? "";
    if (!name || name.length < 2 || name.length > 100) {
      await sendText(sessionId, fromPhone, "Por favor, envie seu nome completo para continuar.");
      return "booking-awaiting-name";
    }
    state.clientName = name;
    state.servicePage = 0;
    await showServices(admin, sessionId, fromPhone, company, state);
    return "booking-name-saved";
  }

  if (!selectedRowId) {
    if (step === "service") await showServices(admin, sessionId, fromPhone, company, state);
    else if (step === "professional") await showProfessionals(admin, sessionId, fromPhone, company, state);
    else if (step === "date") await showDates(admin, sessionId, fromPhone, company, state);
    else if (step === "slot") await showSlots(admin, sessionId, fromPhone, company, state);
    else if (step === "confirm") await showBookingConfirmation(admin, sessionId, fromPhone, company, state);
    else await showServices(admin, sessionId, fromPhone, company, state);
    return "booking-menu-repeated";
  }

  if (step === "service") {
    if (selectedRowId === "svc_next") state.servicePage = (state.servicePage ?? 0) + 1;
    else if (selectedRowId === "svc_prev") state.servicePage = Math.max(0, (state.servicePage ?? 0) - 1);
    else if (selectedRowId.startsWith("svc_")) {
      const serviceId = selectedRowId.slice(4);
      const { data: service, error } = await admin.from("services")
        .select("id,name")
        .eq("id", serviceId)
        .eq("company_id", companyId)
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      if (!service) {
        await showServices(admin, sessionId, fromPhone, company, state);
        return "booking-service-invalid";
      }
      state.serviceId = service.id;
      state.serviceName = service.name;
      state.professionalPage = 0;
      state.dateOffset = 0;
      await showProfessionals(admin, sessionId, fromPhone, company, state);
      return "booking-service-selected";
    } else {
      await showServices(admin, sessionId, fromPhone, company, state);
      return "booking-invalid-service-choice";
    }
    await showServices(admin, sessionId, fromPhone, company, state);
    return "booking-service-page";
  }

  if (step === "professional") {
    if (selectedRowId === "pro_next") state.professionalPage = (state.professionalPage ?? 0) + 1;
    else if (selectedRowId === "pro_prev") state.professionalPage = Math.max(0, (state.professionalPage ?? 0) - 1);
    else if (selectedRowId === "pro_any") {
      state.professionalName = "qualquer profissional";
      state.professionalIds = state.professionalIds ?? [];
      state.professionalName = "qualquer profissional";
      state.selectedDate = undefined;
      state.selectedSlot = undefined;
      state.slots = undefined;
      state.slotPage = 0;
      state.dateOffset = 0;
      await showDates(admin, sessionId, fromPhone, company, state);
      return "booking-any-professional";
    } else if (selectedRowId.startsWith("pro_")) {
      const professionalId = selectedRowId.slice(4);
      const { data: professional, error } = await admin.from("professionals")
        .select("id,display_name")
        .eq("id", professionalId)
        .eq("company_id", companyId)
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      if (!professional || !(state.professionalIds ?? []).includes(professional.id)) {
        await showProfessionals(admin, sessionId, fromPhone, company, state);
        return "booking-professional-invalid";
      }
      state.professionalIds = [professional.id];
      state.professionalName = professional.display_name;
      state.selectedDate = undefined;
      state.selectedSlot = undefined;
      state.slots = undefined;
      state.slotPage = 0;
      state.dateOffset = 0;
      await showDates(admin, sessionId, fromPhone, company, state);
      return "booking-professional-selected";
    } else {
      await showProfessionals(admin, sessionId, fromPhone, company, state);
      return "booking-invalid-professional-choice";
    }
    await showProfessionals(admin, sessionId, fromPhone, company, state);
    return "booking-professional-page";
  }

  if (step === "date") {
    if (selectedRowId === "date_next") state.dateOffset = (state.dateOffset ?? 0) + 7;
    else if (selectedRowId === "date_prev") state.dateOffset = Math.max(0, (state.dateOffset ?? 0) - 7);
    else if (selectedRowId.startsWith("date_")) {
      const date = selectedRowId.slice(5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        await showDates(admin, sessionId, fromPhone, company, state);
        return "booking-invalid-date";
      }
      state.selectedDate = date;
      state.slotPage = 0;
      await showSlots(admin, sessionId, fromPhone, company, state);
      return "booking-date-selected";
    } else {
      await showDates(admin, sessionId, fromPhone, company, state);
      return "booking-invalid-date-choice";
    }
    await showDates(admin, sessionId, fromPhone, company, state);
    return "booking-date-page";
  }

  if (step === "slot") {
    if (selectedRowId === "slot_next") state.slotPage = (state.slotPage ?? 0) + 1;
    else if (selectedRowId === "slot_prev") state.slotPage = Math.max(0, (state.slotPage ?? 0) - 1);
    else if (selectedRowId.startsWith("slot_")) {
      const index = Number(selectedRowId.slice(5));
      const slot = state.slots?.[index];
      if (!slot) {
        await showSlots(admin, sessionId, fromPhone, company, state);
        return "booking-slot-invalid";
      }
      state.selectedSlot = slot;
      const { data: professional, error } = await admin.from("professionals")
        .select("display_name")
        .eq("id", slot.professional_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      state.professionalName = professional?.display_name ?? state.professionalName ?? "profissional";
      await showBookingConfirmation(admin, sessionId, fromPhone, company, state);
      return "booking-slot-selected";
    } else {
      await showSlots(admin, sessionId, fromPhone, company, state);
      return "booking-invalid-slot-choice";
    }
    await showSlots(admin, sessionId, fromPhone, company, state);
    return "booking-slot-page";
  }

  if (step === "confirm") {
    if (selectedRowId === "booking_cancel") {
      await clearBookingConversation(admin, companyId, fromPhone);
      await sendText(sessionId, fromPhone, "Tudo bem! Não finalizei o agendamento. Quando quiser, envie AGENDAR para começar novamente.");
      return "booking-cancelled";
    }
    if (selectedRowId === "booking_change_service") {
      state.servicePage = 0;
      state.professionalIds = undefined;
      state.professionalName = undefined;
      state.selectedDate = undefined;
      state.selectedSlot = undefined;
      state.slots = undefined;
      state.slotPage = 0;
      await showServices(admin, sessionId, fromPhone, company, state);
      return "booking-change-service";
    }
    if (selectedRowId === "booking_change_professional") {
      state.professionalPage = 0;
      state.selectedDate = undefined;
      state.selectedSlot = undefined;
      state.slots = undefined;
      state.slotPage = 0;
      state.dateOffset = 0;
      await showProfessionals(admin, sessionId, fromPhone, company, state);
      return "booking-change-professional";
    }
    if (selectedRowId === "booking_change_time") {
      state.slotPage = 0;
      await showSlots(admin, sessionId, fromPhone, company, state);
      return "booking-change-time";
    }
    if (selectedRowId === "booking_confirm") {
      const slot = state.selectedSlot;
      if (!slot || !state.clientName || !state.serviceId) throw new Error("Dados incompletos para confirmar agendamento.");
      const { data, error } = await admin.rpc("create_whatsapp_booking", {
        p_slug: company.slug,
        p_service_id: state.serviceId,
        p_professional_id: slot.professional_id,
        p_starts_at: slot.starts_at,
        p_client_name: state.clientName,
        p_client_phone: fromPhone,
        p_notes: "Agendamento solicitado pelo WhatsApp",
      });
      if (error) {
        console.error("[whatsapp-booking] appointment creation failed", error.message);
        if (String(error.message ?? "").toLowerCase().includes("horário") || String(error.message ?? "").toLowerCase().includes("reservado")) {
          await sendText(sessionId, fromPhone, "Esse horário acabou de ser ocupado. Vou atualizar as opções disponíveis.");
          await showSlots(admin, sessionId, fromPhone, company, state);
          return "booking-slot-conflict";
        }
        throw error;
      }
      await clearBookingConversation(admin, companyId, fromPhone);
      await sendText(
        sessionId,
        fromPhone,
        "Pronto, " + state.clientName + "! Seu pedido de agendamento foi registrado. 💈\n\n" +
          state.serviceName + " com " + state.professionalName + "\n" +
          dateLabel(state.selectedDate!) + " às " + slot.label + "\n\n" +
          "Você receberá uma mensagem de confirmação. Responda SIM para confirmar ou NÃO para recusar o horário.",
      );
      return "booking-created:" + String(data?.appointment_id ?? "ok");
    }
  }

  await showServices(admin, sessionId, fromPhone, company, {});
  return "booking-flow-restarted";
}
