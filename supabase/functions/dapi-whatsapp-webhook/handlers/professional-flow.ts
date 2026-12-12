import type { WebhookContext } from "./router.ts";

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
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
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
  const utcGuess = new Date(Date.UTC(year, month - 1, day));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(utcGuess);
  const values: Record<string, number> = {};
  for (const part of parts) if (part.type !== "literal") values[part.type] = Number(part.value);
  const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
  const offset = represented - utcGuess.getTime();
  return new Date(Date.UTC(year, month - 1, day) - offset).toISOString();
}

function requestedPeriod(message: string, timeZone: string): AgendaPeriod | null {
  const text = normalizeText(message);
  const today = dateInZone(new Date(), timeZone);
  let startDate = today;
  let endDate = addDays(today, 1);
  let label = "de hoje";

  if (/\b(amanha|amanha)\b/.test(text)) {
    startDate = addDays(today, 1);
    endDate = addDays(startDate, 1);
    label = "de amanhã";
  } else if (/\b(semana|esta semana|essa semana)\b/.test(text)) {
    const weekday = new Date(today + "T12:00:00.000Z").getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    startDate = addDays(today, mondayOffset);
    endDate = addDays(startDate, 7);
    label = "desta semana";
  } else {
    const weekdays: Record<string, number> = {
      domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6,
    };
    const found = Object.entries(weekdays).find(([name]) => new RegExp("\\b" + name + "(?:-feira)?\\b").test(text));
    if (found) {
      const current = new Date(today + "T12:00:00.000Z").getUTCDay();
      let offset = (found[1] - current + 7) % 7;
      if (offset === 0 && /proxima|que vem/.test(text)) offset = 7;
      startDate = addDays(today, offset);
      endDate = addDays(startDate, 1);
      label = "de " + found[0];
    } else if (!/\b(hoje|agenda|agendamentos|horarios|compromissos)\b/.test(text)) {
      return null;
    }
  }

  return { start: zonedMidnight(startDate, timeZone), end: zonedMidnight(endDate, timeZone), label };
}

async function sendText(sessionId: string, to: string, text: string) {
  const apiKey = Deno.env.get("DAPI_API_KEY") ?? "";
  if (!apiKey) throw new Error("DAPI_API_KEY não configurada.");
  const baseUrl = (Deno.env.get("DAPI_BASE_URL") ?? "https://api.d-api.cloud").replace(/\/$/, "");
  const response = await fetch(baseUrl + "/api/v1/messages/send/text", {
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sessionId, to: to.replace(/\D/g, ""), text }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    const body = await response.text();
    console.error("[whatsapp-professional] send failed", { status: response.status, body: body.slice(0, 300) });
    throw new Error("Falha ao enviar resposta ao profissional.");
  }
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    scheduled: "Aguardando confirmação",
    confirmed: "Confirmado",
    in_progress: "Em atendimento",
    completed: "Concluído",
  };
  return labels[status] ?? status;
}

export async function handleProfessionalMessage(
  context: WebhookContext,
  fromPhone: string,
  message: string | null,
): Promise<{ matched: boolean; result: string }> {
  const { admin, companyId, sessionId } = context;
  const phoneKey = normalizePhone(fromPhone);
  if (!/^\d{10}$/.test(phoneKey)) return { matched: false, result: "invalid-phone" };

  const { data: professionals, error: professionalError } = await admin
    .from("professionals")
    .select("id,display_name,phone")
    .eq("company_id", companyId)
    .eq("is_active", true);
  if (professionalError) throw professionalError;

  const matches = (professionals ?? []).filter((professional: any) =>
    professional.phone && normalizePhone(String(professional.phone)) === phoneKey
  );

  if (!matches.length) return { matched: false, result: "not-professional" };
  if (matches.length > 1) {
    console.error("[whatsapp-professional] duplicate phone mapping", { companyId, professionalIds: matches.map((item: any) => item.id) });
    await sendText(sessionId, fromPhone, "Este WhatsApp está vinculado a mais de um profissional. Peça à administração para corrigir os telefones cadastrados antes de continuar.");
    return { matched: true, result: "ambiguous-professional" };
  }

  const professional = matches[0];
  const { data: company, error: companyError } = await admin.from("companies")
    .select("timezone,name")
    .eq("id", companyId)
    .maybeSingle();
  if (companyError) throw companyError;

  const text = message ?? "";
  const period = requestedPeriod(text, company?.timezone || "America/Sao_Paulo");
  if (!period) {
    await sendText(
      sessionId,
      fromPhone,
      "Olá, " + professional.display_name + "! 💈\n\nReconheci seu cadastro de profissional. Por enquanto, posso consultar sua agenda. Exemplo: *Qual minha agenda de hoje?* ou *Minha agenda de amanhã*.",
    );
    return { matched: true, result: "professional-help" };
  }

  const { data: appointments, error: appointmentsError } = await admin
    .from("appointments")
    .select("id,client_id,starts_at,ends_at,status,total_amount,total_discount")
    .eq("company_id", companyId)
    .eq("professional_id", professional.id)
    .not("status", "in", '("cancelled","no_show")')
    .gte("starts_at", period.start)
    .lt("starts_at", period.end)
    .order("starts_at", { ascending: true })
    .limit(100);
  if (appointmentsError) throw appointmentsError;

  if (!appointments?.length) {
    await sendText(sessionId, fromPhone, "Sua agenda " + period.label + " está livre. 😊");
    return { matched: true, result: "agenda-empty" };
  }

  const clientIds = [...new Set(appointments.map((item: any) => item.client_id).filter(Boolean))];
  const { data: clients, error: clientsError } = clientIds.length
    ? await admin.from("clients").select("id,full_name").eq("company_id", companyId).in("id", clientIds)
    : { data: [], error: null };
  if (clientsError) throw clientsError;
  const clientNames = new Map((clients ?? []).map((item: any) => [item.id, item.full_name]));

  const timezone = company?.timezone || "America/Sao_Paulo";
  const lines = appointments.map((appointment: any, index: number) => {
    const start = new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(appointment.starts_at));
    const end = new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(appointment.ends_at));
    const client = clientNames.get(appointment.client_id) || "Cliente";
    return (index + 1) + ". *" + start + "–" + end + "* — " + client + "\n   " + statusLabel(appointment.status);
  });

  const total = appointments.reduce((sum: number, item: any) =>
    sum + Number(item.total_amount ?? 0) - Number(item.total_discount ?? 0), 0);
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const response = "📅 *Sua agenda " + period.label + "*\n\n" +
    lines.join("\n\n") +
    "\n\n*Total de atendimentos:* " + appointments.length +
    "\n*Valor previsto:* " + money.format(total);
  await sendText(sessionId, fromPhone, response);
  return { matched: true, result: "agenda-shown" };
}
