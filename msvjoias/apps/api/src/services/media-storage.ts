import { buildMediaStorageKey } from "@msvjoias/messaging";
import type { NormalizedInboundMessage } from "@msvjoias/shared";
import type { Env } from "../types";

export async function storeInboundMedia(env: Env, conversationId: string, message: NormalizedInboundMessage): Promise<string | null> {
  let mediaUrl = message.media.url;
  if (!mediaUrl && message.source === "whatsapp" && message.media.providerMediaId) {
    mediaUrl = await resolveWhatsAppMediaUrl(env, message.media.providerMediaId);
  }
  if (!mediaUrl) return null;

  const response = await fetch(mediaUrl, {
    signal: AbortSignal.timeout(15_000),
    headers: message.source === "whatsapp" && env.META_WHATSAPP_TOKEN
      ? { authorization: "Bearer " + env.META_WHATSAPP_TOKEN }
      : undefined
  });
  if (!response.ok) {
    throw new Error(`Media download failed with status ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? message.media.mimeType ?? "application/octet-stream";
  const extension = extensionFromContentType(contentType);
  const storageKey = buildMediaStorageKey(conversationId, message.externalMessageId, `attachment${extension}`);

  await env.MEDIA_BUCKET.put(storageKey, response.body, {
    httpMetadata: {
      contentType
    },
    customMetadata: {
      conversationId,
      messageId: message.externalMessageId,
      source: message.source
    }
  });

  return storageKey;
}

async function resolveWhatsAppMediaUrl(env: Env, mediaId: string): Promise<string | null> {
  if (!env.META_WHATSAPP_TOKEN) return null;
  if (!env.META_GRAPH_API_VERSION) return null;
  const version = env.META_GRAPH_API_VERSION;
  const response = await fetch("https://graph.facebook.com/" + version + "/" + mediaId, {
    headers: { authorization: "Bearer " + env.META_WHATSAPP_TOKEN }
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as { url?: string };
  return payload.url || null;
}

export async function storeRemoteMedia(
  env: Env,
  input: {
    url: string;
    storageKey: string;
    conversationId: string;
    messageId: string;
    source: string;
  }
): Promise<{ key: string; contentType: string | null; size: number | null } | null> {
  const existing = await env.MEDIA_BUCKET.head(input.storageKey);
  if (existing) {
    return {
      key: input.storageKey,
      contentType: existing.httpMetadata?.contentType ?? null,
      size: existing.size ?? null
    };
  }

  const response = await fetch(input.url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) return null;

  const contentType = response.headers.get("content-type") ?? defaultContentTypeFromUrl(input.url);
  await env.MEDIA_BUCKET.put(input.storageKey, response.body, {
    httpMetadata: { contentType },
    customMetadata: {
      conversationId: input.conversationId,
      messageId: input.messageId,
      source: input.source,
      originalUrl: input.url
    }
  });

  const sizeHeader = response.headers.get("content-length");
  return {
    key: input.storageKey,
    contentType,
    size: sizeHeader ? Number(sizeHeader) || null : null
  };
}

function extensionFromContentType(contentType: string): string {
  if (contentType.includes("image/jpeg")) return ".jpg";
  if (contentType.includes("image/png")) return ".png";
  if (contentType.includes("image/webp")) return ".webp";
  if (contentType.includes("video/mp4")) return ".mp4";
  if (contentType.includes("audio/mpeg")) return ".mp3";
  if (contentType.includes("audio/ogg")) return ".ogg";
  if (contentType.includes("application/pdf")) return ".pdf";
  return ".bin";
}

export function extensionForContentType(contentType: string): string {
  return extensionFromContentType(contentType);
}

export function extensionForUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const match = pathname.match(/\.(jpg|jpeg|png|webp|gif|mp4|mp3|ogg|oga|wav|m4a|pdf)$/);
    if (!match) return ".bin";
    if (match[1] === "jpeg") return ".jpg";
    if (match[1] === "oga") return ".ogg";
    return `.${match[1]}`;
  } catch {
    return ".bin";
  }
}

function defaultContentTypeFromUrl(url: string): string {
  const extension = extensionForUrl(url);
  if (extension === ".jpg") return "image/jpeg";
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  if (extension === ".gif") return "image/gif";
  if (extension === ".mp4") return "video/mp4";
  if (extension === ".mp3") return "audio/mpeg";
  if (extension === ".ogg") return "audio/ogg";
  if (extension === ".wav") return "audio/wav";
  if (extension === ".m4a") return "audio/mp4";
  if (extension === ".pdf") return "application/pdf";
  return "application/octet-stream";
}
