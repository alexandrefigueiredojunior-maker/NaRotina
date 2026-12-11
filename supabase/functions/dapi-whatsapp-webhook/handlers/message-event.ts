import type { EventResult, WebhookContext } from "./router.ts";

export function handleMessageEvent({ event, data }: WebhookContext): EventResult {
  const from = data.from && typeof data.from === "object"
    ? data.from as Record<string, unknown>
    : {};
  const jid = typeof from.jid === "string" ? from.jid : "";
  const message = data.message && typeof data.message === "object"
    ? data.message as Record<string, unknown>
    : {};
  const messageText = typeof data.message === "string"
    ? data.message
    : typeof message.text === "string" ? message.text : null;

  return {
    handler: event.replace(/[^a-z0-9.-]/gi, "-"),
    fromPhone: jid.split("@")[0] || null,
    messageType: typeof data.type === "string" ? data.type : null,
    messageText,
    fromMe: data.fromMe === true,
    isGroup: data.is_group === true || jid.endsWith("@g.us"),
  };
}
