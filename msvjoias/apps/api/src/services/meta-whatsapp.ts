import type { Env } from "../types";

export type MetaSendResult = { messageId: string; raw: unknown };

export async function sendWhatsAppMessage(
  env: Env,
  input: { to: string; messageType: string; body: string; mediaUrl?: string | null }
): Promise<MetaSendResult> {
  if (!env.META_WHATSAPP_TOKEN || !env.META_WHATSAPP_PHONE_NUMBER_ID) {
    throw new Error("WhatsApp Cloud API is not configured");
  }
  if (!env.META_GRAPH_API_VERSION) throw new Error("META_GRAPH_API_VERSION is not configured");
  const version = env.META_GRAPH_API_VERSION;
  const response = await fetch("https://graph.facebook.com/" + version + "/" + env.META_WHATSAPP_PHONE_NUMBER_ID + "/messages", {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.META_WHATSAPP_TOKEN,
      "content-type": "application/json"
    },
    body: JSON.stringify(buildPayload(input))
  });
  const result = (await response.json().catch(() => ({}))) as { messages?: Array<{ id?: string }>; error?: { message?: string } };
  if (!response.ok) throw new Error(result.error?.message || "Meta send failed with status " + response.status);
  const messageId = result.messages?.[0]?.id;
  if (!messageId) throw new Error("Meta response did not include a message id");
  return { messageId, raw: result };
}

function buildPayload(input: { to: string; messageType: string; body: string; mediaUrl?: string | null }) {
  const type = normalizeType(input.messageType, input.mediaUrl);
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: input.to, type };
  if (type === "text") return { ...base, text: { preview_url: true, body: input.body } };
  return { ...base, [type]: { link: input.mediaUrl, ...(input.body && type !== "audio" ? { caption: input.body } : {}) } };
}

function normalizeType(messageType: string, mediaUrl?: string | null): "text" | "image" | "video" | "audio" | "document" {
  if (!mediaUrl) return "text";
  if (["image", "video", "audio", "document"].includes(messageType)) {
    return messageType as "image" | "video" | "audio" | "document";
  }
  return "document";
}
