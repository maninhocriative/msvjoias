import { jsonResponse } from "../http/cors";
import { extensionForContentType } from "../services/media-storage";
import type { Env } from "../types";

export async function handleMediaUpload(env: Env, request: Request): Promise<Response> {
  const form = await request.formData();
  const file = form.get("file");
  const conversationId = String(form.get("conversation_id") ?? "manual");
  const kind = String(form.get("kind") ?? "attachment");

  if (!(file instanceof File)) return jsonResponse({ error: "file is required" }, { status: 400 });

  const contentType = file.type || "application/octet-stream";
  const extension = extensionForContentType(contentType);
  const safeConversationId = conversationId.replace(/[^a-zA-Z0-9:_-]/g, "_");
  const key = `outbound/${safeConversationId}/${Date.now()}-${crypto.randomUUID()}${extension}`;

  await env.MEDIA_BUCKET.put(key, file.stream(), {
    httpMetadata: { contentType },
    customMetadata: {
      conversationId,
      kind,
      originalName: file.name
    }
  });

  const url = new URL(request.url);
  return jsonResponse({
    key,
    url: `${url.origin}/media/${encodeURIComponent(key)}`,
    contentType,
    name: file.name,
    size: file.size
  });
}

export async function handleMediaGet(env: Env, key: string): Promise<Response> {
  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(object.body, { headers });
}
