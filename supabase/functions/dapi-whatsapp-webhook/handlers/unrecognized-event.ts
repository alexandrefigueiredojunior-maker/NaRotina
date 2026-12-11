import type { EventResult, WebhookContext } from "./router.ts";

export function handleUnrecognizedEvent({ event }: WebhookContext): EventResult {
  // Eventos ainda não implementados continuam sendo registrados para processamento futuro.
  return {
    handler: "unrecognized-event",
    fromPhone: null,
    messageType: event,
    messageText: null,
    fromMe: false,
    isGroup: false,
  };
}
