import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const allowedRoles = new Set(["manager", "receptionist", "professional"]);
const allowedPermissions = new Set([
  "manage_cash", "view_reports", "manage_team", "manage_services",
  "manage_settings", "view_all_schedules", "manage_schedule", "manage_clients",
]);
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Método não permitido." }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return response({ error: "Sessão não encontrada." }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return response({ error: "Configuração segura do servidor incompleta." }, 500);
  const token = authorization.slice("Bearer ".length);
  const authClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return response({ error: "Sessão inválida ou expirada." }, 401);
    const body = await req.json();
    const companyId = String(body.companyId ?? "");
    const email = String(body.email ?? "").trim().toLowerCase();
    const fullName = String(body.fullName ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    const role = String(body.role ?? "");
    const professionalId = body.professionalId ? String(body.professionalId) : null;
    const rawPermissions = body.permissions && typeof body.permissions === "object" ? body.permissions : {};
    if (!companyId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || fullName.length < 2 || fullName.length > 120) {
      return response({ error: "Informe nome, e-mail e empresa válidos." }, 400);
    }
    if (!allowedRoles.has(role)) return response({ error: "Perfil de acesso inválido." }, 400);
    if (role === "professional" && !professionalId) return response({ error: "Cadastre e selecione o profissional antes de enviar o convite." }, 400);
    const permissions: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(rawPermissions)) {
      if (allowedPermissions.has(key) && typeof value === "boolean") permissions[key] = value;
    }
    if (role === "manager") {
      permissions.manage_team = true;
      permissions.manage_services = true;
    }
    const { data: caller, error: callerError } = await admin.from("company_members")
      .select("role, permissions, is_active").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
    if (callerError) throw callerError;
    const canInvite = caller?.is_active === true && (
      caller.role === "owner" || caller.role === "manager" || caller.permissions?.manage_team === true
    );
    if (!canInvite) return response({ error: "Você não tem permissão para convidar integrantes." }, 403);
    if (professionalId) {
      if (role !== "professional") return response({ error: "Vincule um profissional somente ao perfil profissional." }, 400);
      const { data: professional, error: professionalError } = await admin.from("professionals")
        .select("id, member_id").eq("id", professionalId).eq("company_id", companyId).maybeSingle();
      if (professionalError) throw professionalError;
      if (!professional || professional.member_id) return response({ error: "Profissional não encontrado ou já vinculado a uma conta." }, 409);
    }
    const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, phone },
      redirectTo: "https://narotina.vercel.app/?mode=recovery",
    });
    if (inviteError) {
      const message = /already|registered|exists/i.test(inviteError.message)
        ? "Este e-mail já possui uma conta. O vínculo de contas existentes ainda não está disponível."
        : inviteError.message;
      return response({ error: message }, 409);
    }
    const invitedUser = inviteData.user;
    if (!invitedUser) return response({ error: "O convite não retornou um usuário válido." }, 502);
    const { data: membership, error: membershipError } = await admin.from("company_members").insert({
      company_id: companyId, user_id: invitedUser.id, role, permissions, is_active: true,
      invited_by: authData.user.id, invited_email: email, invited_name: fullName,
    }).select("id").single();
    if (membershipError) {
      await admin.auth.admin.deleteUser(invitedUser.id);
      throw membershipError;
    }
    if (professionalId) {
      const { error: linkError } = await admin.from("professionals").update({ member_id: membership.id })
        .eq("id", professionalId).eq("company_id", companyId).is("member_id", null);
      if (linkError) {
        await admin.from("company_members").delete().eq("id", membership.id);
        await admin.auth.admin.deleteUser(invitedUser.id);
        throw linkError;
      }
    }
    return response({ success: true, message: "Convite enviado para " + email + "." });
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : "Não foi possível enviar o convite." }, 400);
  }
});