import { handleConnectionStatus } from "./connection-status.ts";
import { handleMessageEvent } from "./message-event.ts";
import { handleUnrecognizedEvent } from "./unrecognized-event.ts";

export type WebhookContext = {
  admin: any;
  companyId: string;
  attendanceMode: 'appointment' | 'queue';
  sessionId: string;
  event: string;
  payload: Record<string, unknown>;
  data: Record<string, unknown>;
};

export type EventResult = {
  handler: string;
  fromPhone: string | null;
  messageType: string | null;
  messageText: string | null;
  fromMe: boolean;
  isGroup: boolean;
};

export async function dispatchWebhookEvent(context: WebhookContext): Promise<EventResult> {
  if (context.event === "connection.status") {
    await handleConnectionStatus(context);
    return emptyResult("connection-status");
  }

  if (["messages.received", "messages.sent", "message.delivered", "message.read"].includes(context.event)) {
    return handleMessageEvent(context);
  }

  return handleUnrecognizedEvent(context);
}

function emptyResult(handler: string): EventResult {
  return { handler, fromPhone: null, messageType: null, messageText: null, fromMe: false, isGroup: false };
}
