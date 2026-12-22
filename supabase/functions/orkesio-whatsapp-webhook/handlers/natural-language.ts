import type { WebhookContext } from "./router.ts";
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

type Intent =
  | "greeting"
  | "thanks"
  | "opening_hours"
  | "services"
  | "prices"
  | "location"
  | "queue_status"
  | "booking"
  | "cancellation"
  | "unknown";


function renderBotTemplate(template: string, values: Record<string, string>) {
  return renderWhatsAppTemplate(template, values);
}

function dateLabel(value?: string) {
  if (!value) return "";
  const date = new Date(value + "T12:00:00.000Z");
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

async function getBotTemplateValues(admin: any, companyId: string, fromPhone: string, companyName: string, state: Record<string, any>) {
  const { data: clients, error } = await admin.from("clients")
    .select("full_name,phone")
    .eq("company_id", companyId);
  if (error) throw error;
  const client = (clients ?? []).find((item: any) =>
    item.phone && phoneKey(String(item.phone)) === phoneKey(fromPhone)
  );
  const selectedSlot = state.selectedSlot ?? null;
  return {
    nome: String(state.clientName || client?.full_name || "cliente"),
    barbearia: companyName || "nossa barbearia",
    servico: String(state.serviceName || ""),
    profissional: String(state.professionalName || ""),
    data: dateLabel(state.selectedDate),
    hora: String(selectedSlot?.label || "").slice(0, 5),
    link_agendamento: "",
    endereco: "",
    telefone: "",
  };
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function phoneKey(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length === 11 && digits[2] === "9") digits = digits.slice(0, 2) + digits.slice(3);
  return digits;
}

function fallbackIntent(message: string): Intent {
  const text = normalize(message);
  if (/\b(fila|esperando|aguardando|minha vez|minha senha|quantas pessoas|quantos na fila|quantas na fila|tem quantos|tem quantas|quanto tempo|demora|previsao de atendimento|previsao da fila|situacao da fila|movimento da fila)\b/.test(text)) return "queue_status";
  if (/\b(cancelar|cancela|cancelamento|cancelado|cancelei|desmarcar|desmarque|desmarquei|nao vou conseguir|nao vou poder ir|nao poderei|nao posso ir|nao vou poder comparecer|liberar meu horario|liberar o horario)\b/.test(text)) return "cancellation";
  if (/\b(quanto custa|qual o preco|quais os precos|valor do|valores|preco do|precos)\b/.test(text)) return "prices";
  if (/\b(servicos|o que voces fazem|quais cortes|quais procedimentos)\b/.test(text)) return "services";
  if (/\b(onde fica|qual o endereco|endereco|localizacao|como chegar)\b/.test(text)) return "location";
  if (/\b(abrir|abre|abrem|atende|atendem|aberto|aberta|funciona|funcionamento|fecha|fecham|horario de funcionamento)\b/.test(text)) return "opening_hours";
  if (/\b(agendar|agendamento|marcar|marca um horario|quero cortar|quero fazer|tem horario|disponibilidade)\b/.test(text)) return "booking";
  if (/\b(obrigad[oa]|valeu|agradeco|agradecido)\b/.test(text)) return "thanks";
  if (/^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)(\b|[!.?, ]|$)/.test(text)) return "greeting";
  return "unknown";
}

async function classifyIntent(message: string, activeStep: string | null): Promise<Intent> {
  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (!apiKey) return fallbackIntent(message);

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
  const prompt = [
    "Classifique a intenção da mensagem de um cliente de uma barbearia. Interprete o significado, não exija correspondência literal com frases formais.",
    "Reconheça linguagem informal de WhatsApp, abreviações, erros de digitação, letras repetidas e variações fonéticas.",
    "Saudações incluem: oi, oii, oiii, oie, oiee, olá, olaaa, eai, e aí, opa, bom dia, boa tarde e boa noite, mesmo com pontuação ou letras repetidas.",
    "Exemplos: 'oii' => greeting; 'eaiii' => greeting; 'tudo bem?' => greeting; 'tem gente esperando?' => queue_status; 'tem quantos na fila?' => queue_status; 'quantas pessoas tem na fila?' => queue_status; 'como tá a fila?' => queue_status; 'quanto tá o corte?' => prices; 'vocês tão abertos?' => opening_hours; 'abre amanhã?' => opening_hours.",
    "Se a mensagem for apenas uma saudação informal, classifique como greeting, nunca unknown.",
    "Responda somente JSON válido no formato {\"intent\":\"...\"}.",
    "Intenções permitidas: greeting, thanks, opening_hours, services, prices, location, queue_status, booking, cancellation, unknown.",
    "Perguntas sobre fila presencial, pessoas aguardando, tempo de espera, vez do cliente ou situação da fila são queue_status.",
    "Não confunda pergunta de preço com agendamento.",
    "Perguntas sobre abrir/fechar em determinado dia são opening_hours.",
    "Pedido para marcar, reservar ou consultar disponibilidade de horário é booking.",
    "Classifique como cancellation quando o cliente quiser cancelar ou desmarcar um agendamento, disser que não poderá comparecer ou pedir para liberar o horário. Exemplos: 'preciso cancelar meu horário', 'quero desmarcar', 'não vou conseguir ir', 'não poderei comparecer'.",
    "Se houver um fluxo de agendamento em andamento, considere se a mensagem é uma resposta à etapa atual.",
    "Etapa atual do agendamento: " + (activeStep || "nenhuma"),
    "Mensagem: " + message,
  ].join("\n");

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!response.ok) {
      console.error("[whatsapp-intent] Gemini request failed", { status: response.status });
      return fallbackIntent(message);
    }
    const payload = await response.json();
    const output = payload?.candidates?.[0]?.content?.parts?.map((part: any) => part.text ?? "").join("") ?? "";
    const parsed = JSON.parse(output);
    const allowed: Intent[] = ["greeting", "thanks", "opening_hours", "services", "prices", "location", "queue_status", "booking", "cancellation", "unknown"];
    if (parsed.intent === "unknown") {
      const fallback = fallbackIntent(message);
      console.info("[whatsapp-intent] Gemini returned unknown; fallback used", { fallback });
      return fallback;
    }
    if (allowed.includes(parsed.intent)) {
      console.info("[whatsapp-intent] Gemini classified", { intent: parsed.intent });
      return parsed.intent;
    }
    console.warn("[whatsapp-intent] Gemini returned invalid intent; fallback used");
    return fallbackIntent(message);
  } catch (error) {
    console.error("[whatsapp-intent] classification fallback", error instanceof Error ? error.message : String(error));
    return fallbackIntent(message);
  }
}

async function sendOpeningHoursCarousel(sessionId: string, phone: string, urls: string[]) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!apiKey || !baseUrl) throw new Error("Integração Orkesio não configurada.");
  // O dia já está escrito dentro da arte; não repetir como legenda do card.
  const cards = urls.slice(0, 10).map((url) => ({
    type: "image",
    url,
  }));
  if (cards.length < 2) return false;
  const recipient = phone.endsWith("@g.us") || phone.endsWith("@s.whatsapp.net") || phone.endsWith("@lid") ? phone : phone.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST",
    headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "carousel", text: "Confira nossos horários de funcionamento:", cards }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("[whatsapp-intent] opening-hours carousel rejected", { status: response.status, response: body.slice(0, 500) });
    return false;
  }
  return true;
}

async function sendServicesCarousel(admin: any, companyId: string, sessionId: string, phone: string, currency: string) {
  const { data: services, error } = await admin.from("services")
    .select("name,price,image_url")
    .eq("company_id", companyId)
    .eq("is_active", true)
    .order("display_order", { ascending: true })
    .limit(10);
  if (error) throw error;
  // A Orkesio exige pelo menos dois cartões. Com menos serviços, usamos a resposta textual personalizada.
  if (!services || services.length < 2) return false;

  const safeCurrency = /^[A-Z]{3}$/.test(currency) ? currency : "BRL";
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: safeCurrency });
  const fallbackImage = "https://placehold.co/640x480/jpeg?text=Foto+nao+cadastrada";
  const cards = services.map((service: any) => ({
    type: "image",
    url: typeof service.image_url === "string" && /^https:\/\//.test(service.image_url)
      ? service.image_url
      : fallbackImage,
    text: String(service.name ?? "Serviço").slice(0, 80) + " — " +
      (service.price !== null && service.price !== undefined ? money.format(Number(service.price)) : "Consulte o valor"),
  }));

  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!apiKey || !baseUrl) throw new Error("Integração Orkesio não configurada.");
  const recipient = phone.endsWith("@g.us") || phone.endsWith("@s.whatsapp.net") || phone.endsWith("@lid")
    ? phone
    : phone.replace(/\D/g, "");
  const response = await fetch(baseUrl + "/messages", {
    method: "POST",
    headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ to: recipient, type: "carousel", text: "", cards }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("[whatsapp-intent] services carousel rejected", { status: response.status, response: body.slice(0, 500) });
    return false;
  }
  return true;
}

async function sendReply(sessionId: string, phone: string, text: string) {
  const apiKey = Deno.env.get("ORKESIO_API_KEY") ?? "";
  if (!apiKey) return;
  const baseUrl = (Deno.env.get("ORKESIO_BASE_URL") ?? "").replace(/\/$/, "");
  if (!baseUrl) return;
  try {
    const recipient = phone.endsWith("@g.us") || phone.endsWith("@s.whatsapp.net") || phone.endsWith("@lid") ? phone : phone.replace(/\D/g, "");
    const response = await fetch(baseUrl + "/messages", {
      method: "POST",
      headers: { token: apiKey, inboxid: sessionId, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ to: recipient, type: "text", text }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) console.error("[whatsapp-intent] reply rejected", { status: response.status });
  } catch (error) {
    console.error("[whatsapp-intent] reply failed", error instanceof Error ? error.message : String(error));
  }
}

function localWeekday(timezone: string, offset = 0) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
  }).format(now);
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return (weekdays[parts] + offset) % 7;
}

function requestedWeekday(message: string, timezone: string): number | null {
  const text = normalize(message);
  const names: Record<string, number> = {
    domingo: 0, segunda: 1, "segunda-feira": 1, terca: 2, "terca-feira": 2,
    quarta: 3, "quarta-feira": 3, quinta: 4, "quinta-feira": 4,
    sexta: 5, "sexta-feira": 5, sabado: 6,
  };
  for (const [name, day] of Object.entries(names)) {
    if (text.includes(name)) return day;
  }
  if (text.includes("amanha")) return localWeekday(timezone, 1);
  if (text.includes("hoje")) return localWeekday(timezone, 0);
  return null;
}

const WEEKDAY_NAMES = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

function formatTime(value: string | null) {
  return value ? value.slice(0, 5) : "";
}

async function answerOpeningHours(admin: any, companyId: string, timezone: string, message: string, customTemplate?: string, templateValues: Record<string, string> = {}) {
  const day = requestedWeekday(message, timezone);
  let query = admin.from("business_hours")
    .select("weekday,is_open,opens_at,closes_at,break_starts_at,break_ends_at")
    .eq("company_id", companyId)
    .order("weekday", { ascending: true });
  if (day !== null) query = query.eq("weekday", day);
  const { data, error } = await query;
  if (error) throw error;
  if (!data?.length) {
    const summary = "Ainda não encontrei os horários de funcionamento cadastrados. Posso pedir para a equipe confirmar essa informação.";
    return customTemplate?.trim() ? renderBotTemplate(customTemplate, { ...templateValues, resumo_horarios: summary }) : summary;
  }
  const lines = data.map((row: any) => {
    const name = WEEKDAY_NAMES[Number(row.weekday)] ?? "Dia";
    if (!row.is_open) return name + ": fechado";
    let line = name + ": " + formatTime(row.opens_at) + " às " + formatTime(row.closes_at);
    if (row.break_starts_at && row.break_ends_at) {
      line += " (intervalo das " + formatTime(row.break_starts_at) + " às " + formatTime(row.break_ends_at) + ")";
    }
    return line;
  });
  let summary: string;
  if (day !== null) {
    const label = WEEKDAY_NAMES[day];
    const normalizedMessage = normalize(message);
    const dayPrefix = normalizedMessage.includes("amanha") ? "Amanhã" : normalizedMessage.includes("hoje") ? "Hoje" : label.charAt(0).toUpperCase() + label.slice(1);
    summary = data[0].is_open
      ? "Sim! 😊 " + dayPrefix + " funcionamos das " + formatTime(data[0].opens_at) + " às " + formatTime(data[0].closes_at) + "."
      : "Não, " + dayPrefix.toLowerCase() + " estaremos fechados. " + label.charAt(0).toUpperCase() + label.slice(1) + " não temos atendimento.";
  } else {
    summary = lines.join("\n");
  }
  return customTemplate?.trim()
    ? renderBotTemplate(customTemplate, { ...templateValues, resumo_horarios: summary })
    : day !== null ? summary : "Nosso horário de funcionamento é:\n" + summary;
}

async function getCurrentBusinessHoursStatus(admin: any, companyId: string, timezone: string): Promise<{ isOpen: boolean; hours: string } | null> {
  const { data, error } = await admin.from("business_hours")
    .select("weekday,is_open,opens_at,closes_at,break_starts_at,break_ends_at")
    .eq("company_id", companyId);
  if (error) throw error;
  if (!data?.length) return null;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone || "America/Sao_Paulo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdays[values.weekday];
  const nowMinutes = Number(values.hour) * 60 + Number(values.minute);
  const today = data.find((row: any) => Number(row.weekday) === weekday);
  if (!today || !today.is_open) return { isOpen: false, hours: "não há atendimento hoje" };

  const toMinutes = (value: unknown): number | null => {
    if (typeof value !== "string" || !/^\d{2}:\d{2}/.test(value)) return null;
    const [h, m] = value.slice(0, 5).split(":").map(Number);
    return h * 60 + m;
  };
  const opens = toMinutes(today.opens_at);
  const closes = toMinutes(today.closes_at);
  if (opens === null || closes === null) return null;
  const breakStart = toMinutes(today.break_starts_at);
  const breakEnd = toMinutes(today.break_ends_at);
  const inBreak = breakStart !== null && breakEnd !== null && nowMinutes >= breakStart && nowMinutes < breakEnd;
  const isOpen = nowMinutes >= opens && nowMinutes < closes && !inBreak;
  const hours = String(today.opens_at).slice(0, 5) + " às " + String(today.closes_at).slice(0, 5);
  return { isOpen, hours: inBreak ? "em intervalo; retorno às " + String(today.break_ends_at).slice(0, 5) : hours };
}

async function answerQueueStatus(admin: any, companyId: string, customTemplate?: string, templateValues: Record<string, string> = {}) {
  const { data, error } = await admin.from("walk_in_queue")
    .select("status,duration_minutes_snapshot,checked_in_at")
    .eq("company_id", companyId)
    .in("status", ["waiting", "called", "in_progress"])
    .order("checked_in_at", { ascending: true });
  if (error) throw error;

  const entries = data ?? [];
  const waiting = entries.filter((item: any) => item.status === "waiting");
  const called = entries.filter((item: any) => item.status === "called");
  const inProgress = entries.filter((item: any) => item.status === "in_progress");
  const ahead = waiting.length;
  const minutes = waiting.reduce((total: number, item: any) =>
    total + Math.max(0, Number(item.duration_minutes_snapshot) || 0), 0);

  if (!entries.length) {
    const summary = "No momento, não há clientes registrados aguardando na fila.";
    return customTemplate?.trim()
      ? renderBotTemplate(customTemplate, { ...templateValues, resumo_fila: summary, pessoas_aguardando: "0", pessoas_chamadas: "0", atendimentos_em_andamento: "0", tempo_estimado: "0 minutos" })
      : summary + " 😊";
  }

  const parts = ["Neste momento, temos " + ahead + (ahead === 1 ? " pessoa aguardando" : " pessoas aguardando") + " na fila."];
  if (called.length) parts.push(called.length + (called.length === 1 ? " já foi chamada" : " já foram chamadas") + ".");
  if (inProgress.length) parts.push(inProgress.length + (inProgress.length === 1 ? " atendimento em andamento" : " atendimentos em andamento") + ".");
  if (ahead > 0 && minutes > 0) {
    const hours = Math.floor(minutes / 60);
    const remaining = minutes % 60;
    const estimate = hours > 0 ? hours + "h" + (remaining ? " " + remaining + "min" : "") : minutes + " minutos";
    parts.push("Pela duração dos serviços registrados, a espera acumulada estimada para quem está aguardando é de aproximadamente " + estimate + ". Esse tempo pode variar.");
  } else if (ahead === 0) {
    parts.push("Não há pessoas aguardando para entrar; os atendimentos já chamados ou em andamento podem estar sendo finalizados.");
  }
  const summary = parts.join(" ");
  return customTemplate?.trim()
    ? renderBotTemplate(customTemplate, {
        ...templateValues,
        resumo_fila: summary,
        pessoas_aguardando: String(ahead),
        pessoas_chamadas: String(called.length),
        atendimentos_em_andamento: String(inProgress.length),
        tempo_estimado: ahead > 0 ? String(minutes) + " minutos" : "0 minutos",
      })
    : summary + " 😊";
}

async function answerServices(admin: any, companyId: string, currency: string, includePrices: boolean, attendanceMode: "appointment" | "queue", customTemplate?: string, templateValues: Record<string, string> = {}) {
  const { data, error } = await admin.from("services")
    .select("name,description,price,duration_minutes")
    .eq("company_id", companyId)
    .eq("is_active", true)
    .order("display_order", { ascending: true })
    .limit(15);
  if (error) throw error;
  if (!data?.length) {
    const emptyList = "No momento não encontrei serviços ativos cadastrados. Posso pedir para a equipe te ajudar.";
    return customTemplate?.trim()
      ? renderBotTemplate(customTemplate, { ...templateValues, lista_servicos: emptyList })
      : emptyList;
  }
  const safeCurrency = /^[A-Z]{3}$/.test(currency) ? currency : "BRL";
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: safeCurrency });
  const lines = data.map((service: any) => {
    let line = "• " + service.name;
    if (includePrices && service.price !== null && service.price !== undefined) line += " — " + money.format(Number(service.price));
    return line;
  });
  const nextStep = attendanceMode === "queue"
    ? "\n\nPara entrar na fila, é necessário comparecer à barbearia. Nossa equipe fará seu cadastro presencialmente. 💈"
    : "\n\nSe quiser, posso te ajudar a agendar. 💈";
  const serviceList = lines.join("\n");
  const customReply = customTemplate?.trim()
    ? renderBotTemplate(customTemplate, { ...templateValues, lista_servicos: serviceList })
    : (includePrices ? "Claro! Estes são os serviços e valores cadastrados:\n" : "Temos estes serviços disponíveis:\n") + serviceList;
  return customReply + nextStep;
}

export async function handleNaturalLanguageMessage(
  context: WebhookContext,
  fromPhone: string,
  message: string,
  options: { isGroup?: boolean } = {},
): Promise<{ handled: boolean; intent: Intent; activeStep: string | null; selectedRowId: string | null }> {
  const { admin, companyId, sessionId } = context;
  const key = phoneKey(fromPhone);
  const { data: conversation, error: conversationError } = options.isGroup
    ? { data: null, error: null }
    : await admin.from("whatsapp_booking_conversations")
      .select("step,context")
      .eq("company_id", companyId)
      .eq("phone_key", key)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
  if (conversationError) throw conversationError;
  const activeStep = options.isGroup || context.attendanceMode === 'queue'
    ? null
    : conversation?.step ? String(conversation.step) : null;
  const state = (conversation?.context ?? {}) as Record<string, any>;
  const text = normalize(message);

  if (options.isGroup && (text === "sim" || text === "nao")) {
    await sendReply(sessionId, fromPhone, "Respostas SIM/NÃO não confirmam nem cancelam agendamentos em grupos. Para tratar um horário, fale diretamente com a barbearia no privado. 😊");
    return { handled: true, intent: "unknown", activeStep: null, selectedRowId: null };
  }

  // SIM/NÃO são respostas transacionais: só pertencem ao fluxo guiado
  // quando há uma conversa aguardando a confirmação do novo agendamento.
  // Fora dessa etapa, deixe processConfirmationReply tratar a confirmação
  // de um agendamento já registrado, sem enviar uma resposta genérica do Gemini.
  if ((text === "sim" || text === "nao") && activeStep !== "confirm") {
    return { handled: false, intent: "unknown", activeStep, selectedRowId: null };
  }

  if (activeStep === "service") {
    const { data: services, error } = await admin.from("services").select("id,name")
      .eq("company_id", companyId).eq("is_active", true);
    if (error) throw error;
    const match = (services ?? []).find((item: any) => normalize(String(item.name)) === text);
    if (match) return { handled: false, intent: "booking", activeStep, selectedRowId: "svc_" + match.id };
  }
  if (activeStep === "professional") {
    if (/^(qualquer um|qualquer uma|tanto faz|indiferente|o primeiro disponivel)$/.test(text)) {
      return { handled: false, intent: "booking", activeStep, selectedRowId: "pro_any" };
    }
    const ids = Array.isArray(state.professionalIds) ? state.professionalIds : [];
    if (ids.length) {
      const { data: professionals, error } = await admin.from("professionals")
        .select("id,display_name").eq("company_id", companyId).in("id", ids);
      if (error) throw error;
      const match = (professionals ?? []).find((item: any) => normalize(String(item.display_name)) === text);
      if (match) return { handled: false, intent: "booking", activeStep, selectedRowId: "pro_" + match.id };
    }
  }
  if (activeStep === "slot" && Array.isArray(state.slots)) {
    const time = text.match(/(?:^|\D)([01]?\d|2[0-3])[:h]([0-5]\d)(?:\D|$)/);
    if (time) {
      const wanted = String(time[1]).padStart(2, "0") + ":" + time[2];
      const index = state.slots.findIndex((slot: any) => String(slot.label).slice(0, 5) === wanted);
      if (index >= 0) return { handled: false, intent: "booking", activeStep, selectedRowId: "slot_" + index };
    }
  }
  if (activeStep === "confirm") {
    if (/^(sim|confirmo|pode confirmar|confirmar)$/.test(text)) {
      return { handled: false, intent: "booking", activeStep, selectedRowId: "booking_confirm" };
    }
    if (/^(trocar|trocar horario|outro horario)$/.test(text)) {
      return { handled: false, intent: "booking", activeStep, selectedRowId: "booking_change_time" };
    }
    if (/^(trocar profissional|mudar profissional|outro profissional|quero outro profissional)$/.test(text)) {
      return { handled: false, intent: "booking", activeStep, selectedRowId: "booking_change_professional" };
    }
    if (/^(nao|cancelar|desistir)$/.test(text)) {
      return { handled: false, intent: "booking", activeStep, selectedRowId: "booking_cancel" };
    }
  }

  const intent = await classifyIntent(message, activeStep);

  if (options.isGroup && (intent === "booking" || intent === "cancellation")) {
    const privateReply = context.attendanceMode === "queue"
      ? "Nosso atendimento é por fila presencial e não realizamos agendamentos ou cancelamentos pelo WhatsApp. Você pode consultar os serviços, valores e a fila por aqui. 😊"
      : "Para agendar ou cancelar, fale com a barbearia em uma conversa privada no WhatsApp. Assim conseguimos localizar o cadastro correto com segurança. 😊";
    await sendReply(sessionId, fromPhone, privateReply);
    return { handled: true, intent, activeStep: null, selectedRowId: null };
  }

  if (options.isGroup && context.attendanceMode === "appointment" && intent === "queue_status") {
    await sendReply(
      sessionId,
      fromPhone,
      "Nosso atendimento funciona por agendamento, não trabalhamos com fila presencial. 😊 Posso ajudar você a consultar horários disponíveis.",
    );
    return { handled: true, intent, activeStep: null, selectedRowId: null };
  }

  if (context.attendanceMode === 'queue' && intent === "queue_status") {
    const [configResult, companyResult] = await Promise.all([
      admin.from("company_settings").select("whatsapp").eq("company_id", companyId).maybeSingle(),
      admin.from("companies").select("name,timezone").eq("id", companyId).maybeSingle(),
    ]);
    if (configResult.error) throw configResult.error;
    if (companyResult.error) throw companyResult.error;
    const businessStatus = await getCurrentBusinessHoursStatus(
      admin,
      companyId,
      companyResult.data?.timezone || "America/Sao_Paulo",
    );

    // Fora do expediente, não divulgar a fila como se estivesse em atendimento.
    // Enviar somente uma resposta de estabelecimento fechado.
    if (businessStatus && !businessStatus.isOpen) {
      const closedReply = businessStatus.hours.startsWith("não há atendimento")
        ? "Estamos fechados hoje. A consulta da fila fica disponível durante o horário de atendimento."
        : businessStatus.hours.startsWith("em intervalo")
          ? "Estamos em intervalo no momento. " + businessStatus.hours + ". A consulta da fila estará disponível quando o atendimento retornar."
          : "Estamos fechados no momento. Hoje nosso horário de atendimento é das " + businessStatus.hours + ". A consulta da fila fica disponível durante o expediente.";
      await sendReply(sessionId, fromPhone, closedReply);
      return { handled: true, intent, activeStep: null, selectedRowId: null };
    }

    const values = await getBotTemplateValues(admin, companyId, fromPhone, companyResult.data?.name ?? "nossa barbearia", state);
    const queueReply = await answerQueueStatus(admin, companyId, configResult.data?.whatsapp?.templateBotQueueStatus, values);
    await sendReply(sessionId, fromPhone, queueReply);
    return { handled: true, intent, activeStep: null, selectedRowId: null };
  }

  if (context.attendanceMode === 'queue' && (intent === 'booking' || intent === 'cancellation')) {
    const { data: configRow, error: configError } = await admin.from("company_settings").select("whatsapp").eq("company_id", companyId).maybeSingle();
    if (configError) throw configError;
    const configured = configRow?.whatsapp?.templateBotQueueBooking;
    const { data: companyRow, error: companyError } = await admin.from("companies").select("name,address,city_state,phone").eq("id", companyId).maybeSingle();
    if (companyError) throw companyError;
    const values = await getBotTemplateValues(admin, companyId, fromPhone, companyRow?.name ?? "nossa barbearia", state);
    values.endereco = [companyRow?.address, companyRow?.city_state].filter(Boolean).join(" - ");
    values.telefone = companyRow?.phone ?? "";
    const reply = typeof configured === "string" && configured.trim()
      ? renderBotTemplate(configured, values)
      : 'Nosso atendimento é por fila presencial, sem agendamento pelo WhatsApp. 😊 Você pode consultar nossos serviços, valores, endereço e funcionamento por aqui.';
    await sendReply(sessionId, fromPhone, reply);
    return { handled: true, intent, activeStep: null, selectedRowId: null };
  }

  if (intent === "booking" || activeStep === "name") {
    return { handled: false, intent: "booking", activeStep, selectedRowId: null };
  }

  if (intent === "cancellation") return { handled: false, intent, activeStep, selectedRowId: null };

  const [companyResult, settingsResult] = await Promise.all([
    admin.from("companies").select("name,timezone,currency,address,city_state,phone").eq("id", companyId).maybeSingle(),
    admin.from("company_settings").select("whatsapp").eq("company_id", companyId).maybeSingle(),
  ]);
  if (companyResult.error) throw companyResult.error;
  if (settingsResult.error) throw settingsResult.error;
  const company = companyResult.data;
  const botConfig = settingsResult.data?.whatsapp ?? {};
  const template = (key: string, fallback: string) => {
    const configured = botConfig[key];
    return typeof configured === "string" && configured.trim() ? configured : fallback;
  };
  const values = await getBotTemplateValues(admin, companyId, fromPhone, company?.name ?? "nossa barbearia", state);
  values.endereco = [company?.address, company?.city_state].filter(Boolean).join(" - ");
  values.telefone = company?.phone ?? "";

  let reply = "";
  if (intent === "greeting") {
    const fallback = context.attendanceMode === 'queue'
      ? "Olá! 😊 Que bom falar com você. Posso informar nossos serviços, valores, endereço, funcionamento e situação da fila."
      : "Olá! 😊 Que bom falar com você. Como posso ajudar? Posso informar nossos serviços, valores e horários ou fazer um agendamento.";
    reply = renderBotTemplate(template("templateBotGreeting", fallback), values);
  } else if (intent === "thanks") {
    reply = renderBotTemplate(template("templateBotThanks", "Por nada! 😊 Se precisar de mais alguma coisa, é só chamar."), values);
  } else if (intent === "opening_hours") {
    reply = await answerOpeningHours(admin, companyId, company?.timezone || "America/Sao_Paulo", message, template("templateBotOpeningHours", ""), values);
  } else if (intent === "services") {
    if (botConfig.templateBotServicesCarousel === true) {
      const sent = await sendServicesCarousel(admin, companyId, sessionId, fromPhone, company?.currency || "BRL");
      if (sent) {
        console.info("[whatsapp-intent] services carousel sent");
        return { handled: true, intent, activeStep, selectedRowId: null };
      }
    }
    const servicesTemplate = typeof botConfig.templateBotServices === "string" && botConfig.templateBotServices.trim()
      ? botConfig.templateBotServices
      : "Estes são os serviços disponíveis na {{barbearia}}:\n{{lista_servicos}}";
    reply = await answerServices(admin, companyId, company?.currency || "BRL", false, context.attendanceMode, servicesTemplate, values);
  } else if (intent === "prices") {
    reply = await answerServices(admin, companyId, company?.currency || "BRL", true, context.attendanceMode, template("templateBotPrices", ""), values);
  } else if (intent === "location") {
    const locationValues = {
      ...values,
      endereco: values.endereco || "Ainda não encontrei o endereço cadastrado. Posso pedir para a equipe te passar essa informação.",
      telefone: values.telefone || "não informado",
    };
    reply = renderBotTemplate(template("templateBotLocation", "Estamos em {{endereco}}. Se precisar, nosso telefone é {{telefone}}. 😊"), locationValues);
  } else {
    const fallback = context.attendanceMode === 'queue'
      ? "Entendi! 😊 Posso te ajudar com informações da empresa, serviços, valores, endereço, funcionamento ou consulta da fila."
      : "Entendi! 😊 Posso te ajudar com agendamentos, serviços, valores, endereço ou horários de funcionamento. O que você gostaria de saber?";
    reply = renderBotTemplate(template("templateBotUnknown", fallback), values);
  }

  if (activeStep) {
    reply += "\n\nQuando quiser, podemos continuar de onde paramos no agendamento.";
  }
  if (intent === "opening_hours" && !activeStep) {
    const imageUrls = Array.isArray(botConfig.openingHoursCarouselUrls)
      ? botConfig.openingHoursCarouselUrls.filter((url: unknown) => typeof url === "string" && /^https:\/\//.test(url)).slice(0, 10)
      : [];
    if (imageUrls.length >= 2) {
      const sent = await sendOpeningHoursCarousel(sessionId, fromPhone, imageUrls);
      if (sent) {
        console.info("[whatsapp-intent] opening-hours carousel sent", { cards: imageUrls.length });
        return { handled: true, intent, activeStep, selectedRowId: null };
      }
    }
  }
  await sendReply(sessionId, fromPhone, reply);
  console.info("[whatsapp-intent] handled", { intent, activeStep: activeStep || "none" });
  return { handled: true, intent, activeStep, selectedRowId: null };
}
