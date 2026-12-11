import type { WebhookContext } from "./router.ts";

const ALLOWED_STATUSES = ["connected", "connecting", "disconnected", "logged_out", "error"];

export async function handleConnectionStatus({ admin, companyId, data }: WebhookContext): Promise<void> {
  const status = String(data.status ?? "").trim().toLowerCase();
  if (!ALLOWED_STATUSES.includes(status)) {
    console.warn("[dapi-webhook-router] unrecognized connection status");
    return;
  }

  const rawPhone = data.phone ?? data.phoneNumber ?? data.connectedPhone;
  const update: Record<string, unknown> = {
    status,
    last_status_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (typeof rawPhone === "string" && rawPhone.trim()) update.connected_phone = rawPhone.trim();
  if (status === "connected") update.last_connected_at = new Date().toISOString();
  if (status === "logged_out") update.connected_phone = null;

  const { error } = await admin
    .from("company_whatsapp_integrations")
    .update(update)
    .eq("company_id", companyId);

  if (error) throw error;
}
