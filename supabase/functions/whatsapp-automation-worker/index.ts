import { createClient } from "npm:@supabase/supabase-js@2";

type Job = {
  id: string;
  company_id: string;
  appointment_id: string;
  message_type: "booking_confirmation" | "booking_confirmed" | "reminder" | "cancellation" | "professional_booking_confirmed" | "professional_cancellation" | "appointment_rescheduled";
  attempt_count: number;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function normalizePhone(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return digits;
}

function renderTemplate(template: string, values: Record<string, string>) {
  let rendered = template;
  for (const [key, value] of Object.entries(values)) {
    rendered = rendered.replaceAll(`{{${key}}}`, value);
  }
  // Compatibilidade com os modelos antigos que usavam {cliente} e {horario}.
  rendered = rendered
    .replaceAll("{cliente}", values.nome)
    .replaceAll("{horario}", values.hora)
    .replaceAll("{barbearia}", values.barbearia)
    .replaceAll("{servico}", values.servico)
    .replaceAll("{profissional}", values.profissional)
    .replaceAll("{data}", values.data);
  return rendered.trim();
}

async function finish(admin: any, jobId: string, success: boolean, error?: string) {
  const { error: finishError } = await admin.rpc("finish_whatsapp_message_job", {
    p_job_id: jobId,
    p_success: success,
    p_error: error ?? null,
  });
  if (finishError) throw finishError;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedToken = Deno.env.get("DAPI_WEBHOOK_TOKEN") ?? "";
  const suppliedToken = req.headers.get("x-worker-token") ?? "";
  if (expectedToken.length < 32) {
    return json({ error: "Worker secret is not configured", expectedLength: expectedToken.length, headerPresent: Boolean(suppliedToken) }, 503);
  }
  if (!suppliedToken || suppliedToken !== expectedToken) {
    return json({
      error: "Unauthorized",
      reason: suppliedToken ? "token_mismatch" : "token_header_missing",
      expectedLength: expectedToken.length,
      suppliedLength: suppliedToken.length,
    }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  const dapiKey = Deno.env.get("DAPI_API_KEY") ?? "";
  if (!supabaseUrl || !serviceKey || !dapiKey) {
    return json({ error: "Backend configuration is incomplete" }, 503);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: jobs, error: claimError } = await admin.rpc("claim_whatsapp_message_jobs", { p_limit: 15 });
    if (claimError) throw claimError;

    const results: Array<{ id: string; status: string }> = [];
    for (const job of (jobs ?? []) as Job[]) {
      try {
        const { data: appointment, error: appointmentError } = await admin
          .from("appointments")
          .select("id,company_id,client_id,professional_id,starts_at,status,whatsapp_confirmation_status")
          .eq("id", job.appointment_id)
          .eq("company_id", job.company_id)
          .maybeSingle();
        if (appointmentError) throw appointmentError;
        if (!appointment) throw new Error("Agendamento não encontrado.");

        const allowed =
          (job.message_type === "booking_confirmation" && appointment.status === "scheduled" && appointment.whatsapp_confirmation_status === "pending") ||
          (job.message_type === "booking_confirmed" && appointment.status === "confirmed") ||
          (job.message_type === "reminder" && (appointment.status === "confirmed" || appointment.whatsapp_confirmation_status === "not_required")) ||
          (job.message_type === "cancellation" && appointment.status === "cancelled") ||
          (job.message_type === "professional_booking_confirmed" && appointment.status === "confirmed") ||
          (job.message_type === "professional_cancellation" && appointment.status === "cancelled") ||
          (job.message_type === "appointment_rescheduled" && (appointment.status === "scheduled" || appointment.status === "confirmed"));
        if (!allowed) {
          await finish(admin, job.id, true);
          results.push({ id: job.id, status: "skipped" });
          continue;
        }

        const [clientResult, professionalResult, itemResult, companyResult, settingsResult, integrationResult] = await Promise.all([
          admin.from("clients").select("full_name,phone").eq("id", appointment.client_id).eq("company_id", job.company_id).maybeSingle(),
          admin.from("professionals").select("display_name,phone").eq("id", appointment.professional_id).eq("company_id", job.company_id).maybeSingle(),
          admin.from("appointment_items").select("service_name_snapshot").eq("appointment_id", job.appointment_id).eq("company_id", job.company_id).limit(1).maybeSingle(),
          admin.from("companies").select("name,timezone").eq("id", job.company_id).maybeSingle(),
          admin.from("company_settings").select("whatsapp").eq("company_id", job.company_id).maybeSingle(),
          admin.from("company_whatsapp_integrations").select("instance_name,status").eq("company_id", job.company_id).maybeSingle(),
        ]);
        for (const result of [clientResult, professionalResult, itemResult, companyResult, settingsResult, integrationResult]) {
          if (result.error) throw result.error;
        }

        const config = settingsResult.data?.whatsapp ?? {};
        if (config.enabled !== true) {
          await finish(admin, job.id, true);
          results.push({ id: job.id, status: "disabled" });
          continue;
        }

        const isProfessionalMessage = job.message_type === "professional_booking_confirmed" || job.message_type === "professional_cancellation";
        const phone = normalizePhone(String(isProfessionalMessage ? professionalResult.data?.phone ?? "" : clientResult.data?.phone ?? ""));
        if (!/^55\d{10,11}$/.test(phone)) throw new Error(isProfessionalMessage ? "Profissional sem telefone WhatsApp válido." : "Cliente sem telefone WhatsApp válido.");
        const integration = integrationResult.data;
        if (!integration?.instance_name || integration.status !== "connected") {
          throw new Error("WhatsApp da barbearia desconectado ou sem instância configurada.");
        }

        const timezone = companyResult.data?.timezone || "America/Sao_Paulo";
        const startsAt = new Date(appointment.starts_at);
        const date = new Intl.DateTimeFormat("pt-BR", {
          timeZone: timezone, day: "2-digit", month: "2-digit", year: "numeric",
        }).format(startsAt);
        const time = new Intl.DateTimeFormat("pt-BR", {
          timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        }).format(startsAt);

        const professionalTemplates: Record<string, string> = {
          professional_booking_confirmed: "Olá {{profissional}}! Novo agendamento confirmado na {{barbearia}}: {{nome}} agendou {{servico}} para {{data}} às {{hora}}.",
          professional_cancellation: "Olá {{profissional}}! O agendamento de {{nome}} para {{data}} às {{hora}} ({{servico}}) foi cancelado.",
        };
        const clientTemplateKeys: Record<string, string> = {
          booking_confirmation: "templateBookingConfirmation",
          booking_confirmed: "templateBookingConfirmed",
          reminder: "templateReminder",
          cancellation: "templateCancellation",
          appointment_rescheduled: "templateAppointmentRescheduled",
        };
        const fallbackTemplates: Record<string, string> = {
          templateBookingConfirmation: "Olá {{nome}}! Confirme seu horário na {{barbearia}} para {{data}} às {{hora}}, com {{profissional}} ({{servico}}). Responda SIM para confirmar ou NÃO para cancelar.",
          templateBookingConfirmed: "Olá {{nome}}! Seu horário na {{barbearia}} está confirmado para {{data}} às {{hora}}.",
          templateReminder: "Olá {{nome}}! Lembramos do seu horário na {{barbearia}} hoje às {{hora}} com {{profissional}}.",
          templateCancellation: "Olá {{nome}}! Seu agendamento na {{barbearia}} para {{data}} às {{hora}} foi cancelado.",
          templateAppointmentRescheduled: "Olá {{nome}}! Seu agendamento na {{barbearia}} foi alterado. Seu novo horário é {{data}} às {{hora}}, com {{profissional}} ({{servico}}). Se precisar, fale conosco para mais informações.",
        };
        const templateKey = clientTemplateKeys[job.message_type];
        const template = isProfessionalMessage
          ? professionalTemplates[job.message_type]
          : typeof config[templateKey] === "string" && config[templateKey].trim()
            ? config[templateKey]
            : fallbackTemplates[templateKey];
        const message = renderTemplate(template, {
          nome: clientResult.data?.full_name ?? "cliente",
          barbearia: companyResult.data?.name ?? "nossa barbearia",
          servico: itemResult.data?.service_name_snapshot ?? "seu serviço",
          profissional: professionalResult.data?.display_name ?? "nossa equipe",
          data: date,
          hora: time,
          link_agendamento: "",
        });
        if (!message) throw new Error("Modelo de mensagem vazio.");

        const baseUrl = (Deno.env.get("DAPI_BASE_URL") ?? "https://api.d-api.cloud").replace(/\/$/, "");
        const response = await fetch(`${baseUrl}/api/v1/messages/send/text`, {
          method: "POST",
          headers: {
            Authorization: dapiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ sessionId: integration.instance_name, to: phone, text: message }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) {
          console.error("[whatsapp-worker] provider rejected message", { status: response.status, jobId: job.id });
          throw new Error(`D-API recusou o envio (HTTP ${response.status}).`);
        }

        if (job.message_type === "booking_confirmation") {
          const { error: updateError } = await admin.from("appointments").update({
            whatsapp_confirmation_status: "sent",
            whatsapp_confirmation_sent_at: new Date().toISOString(),
          }).eq("id", job.appointment_id).eq("status", "scheduled").eq("whatsapp_confirmation_status", "pending");
          if (updateError) throw updateError;
        }

        await finish(admin, job.id, true);
        results.push({ id: job.id, status: "sent" });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida no envio.";
        try {
          await finish(admin, job.id, false, message);
        } catch (finishError) {
          console.error("[whatsapp-worker] could not finalize job", job.id, finishError);
        }
        results.push({ id: job.id, status: "retry" });
      }
    }

    return json({ processed: results.length, results });
  } catch (error) {
    console.error("[whatsapp-worker] worker failed", error instanceof Error ? error.message : String(error));
    return json({ error: "Worker processing failed" }, 500);
  }
});
