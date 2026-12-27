import { jsonResponse } from "../http/cors";
import { extensionForUrl, storeRemoteMedia } from "../services/media-storage";
import { supabaseGet } from "../services/supabase-rest";
import type { Env } from "../types";

type MigrationSource = "chat" | "aline";

type MigrationResult = {
  source: MigrationSource;
  phase: "conversations" | "messages";
  offset: number;
  limit: number;
  read: number;
  conversations: number;
  messages: number;
  mediaCopied: number;
  mediaFailed: number;
  nextOffset: number | null;
};

export async function handleLegacyMigration(env: Env, request: Request): Promise<Response> {
  if (!isAuthorized(env, request)) return jsonResponse({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const source = normalizeSource(url.searchParams.get("source"));
  const phase = url.searchParams.get("phase") === "messages" ? "messages" : "conversations";
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);
  const limit = Math.max(25, Math.min(500, Number(url.searchParams.get("limit") ?? 200) || 200));

  const sources: MigrationSource[] = source === "all" ? ["chat", "aline"] : [source];
  const results: MigrationResult[] = [];
  for (const item of sources) {
    results.push(
      phase === "messages"
        ? await migrateMessages(env, request, item, offset, limit)
        : await migrateConversations(env, item, offset, limit)
    );
  }

  return jsonResponse({ ok: true, results });
}

async function migrateConversations(env: Env, source: MigrationSource, offset: number, limit: number): Promise<MigrationResult> {
  const rows =
    source === "chat"
      ? await supabaseGet<Array<Record<string, unknown>>>(
          env,
          `/rest/v1/conversations?select=id,contact_name,contact_number,platform,last_message,last_message_at,lead_status,unread_count,created_at&order=created_at.asc&limit=${limit}&offset=${offset}`,
          []
        )
      : await supabaseGet<Array<Record<string, unknown>>>(
          env,
          `/rest/v1/aline_conversations?select=id,phone,status,active_agent,current_node,last_node,last_message_at,created_at,updated_at&order=created_at.asc&limit=${limit}&offset=${offset}`,
          []
        );

  let conversations = 0;
  for (const row of rows) {
    if (source === "chat") {
      await upsertConversation(env, {
        id: legacyConversationId("chat", row.id),
        customerRef: stringOrNull(row.id),
        channel: normalizeChannel(String(row.platform ?? "whatsapp")),
        channelCustomerId: stringOrNull(row.contact_number),
        customerName: stringOrNull(row.contact_name) ?? stringOrNull(row.contact_number),
        currentAgent: null,
        stage: stringOrNull(row.lead_status) ?? "legacy",
        status: "legacy_migrated",
        lastMessageText: stringOrNull(row.last_message),
        lastMessageAt: stringOrNull(row.last_message_at) ?? stringOrNull(row.created_at),
        createdAt: stringOrNow(row.created_at),
        updatedAt: stringOrNull(row.last_message_at) ?? stringOrNow(row.created_at)
      });
    } else {
      await upsertConversation(env, {
        id: legacyConversationId("aline", row.id),
        customerRef: stringOrNull(row.id),
        channel: "whatsapp",
        channelCustomerId: stringOrNull(row.phone),
        customerName: stringOrNull(row.phone),
        currentAgent: stringOrNull(row.active_agent),
        stage: stringOrNull(row.current_node) ?? stringOrNull(row.last_node) ?? "legacy_aline",
        status: stringOrNull(row.status) ?? "legacy_migrated",
        lastMessageText: stringOrNull(row.last_node) ?? stringOrNull(row.status),
        lastMessageAt: stringOrNull(row.last_message_at) ?? stringOrNull(row.updated_at) ?? stringOrNull(row.created_at),
        createdAt: stringOrNow(row.created_at),
        updatedAt: stringOrNull(row.updated_at) ?? stringOrNull(row.last_message_at) ?? stringOrNow(row.created_at)
      });
    }
    conversations += 1;
  }

  return baseResult(source, "conversations", offset, limit, rows.length, { conversations });
}

async function migrateMessages(env: Env, request: Request, source: MigrationSource, offset: number, limit: number): Promise<MigrationResult> {
  const copyMedia = new URL(request.url).searchParams.get("copy_media") !== "false";
  const rows =
    source === "chat"
      ? await supabaseGet<Array<Record<string, unknown>>>(
          env,
          `/rest/v1/messages?select=id,conversation_id,content,is_from_me,media_url,message_type,status,created_at&order=created_at.asc&limit=${limit}&offset=${offset}`,
          []
        )
      : await supabaseGet<Array<Record<string, unknown>>>(
          env,
          `/rest/v1/aline_messages?select=id,conversation_id,message,role,node,created_at&order=created_at.asc&limit=${limit}&offset=${offset}`,
          []
        );

  let messages = 0;
  let mediaCopied = 0;
  let mediaFailed = 0;
  for (const row of rows) {
    try {
      const conversationId = legacyConversationId(source, row.conversation_id);
      await ensureConversationPlaceholder(env, source, conversationId, row.conversation_id);

      const legacyMessageId = legacyMessageIdFor(source, row.id);
      const alreadyMigrated = await env.DB.prepare("SELECT id FROM messages WHERE id = ?")
        .bind(legacyMessageId)
        .first<{ id: string }>();
      if (alreadyMigrated) {
        messages += 1;
        continue;
      }
      const originalMediaUrl = source === "chat" ? stringOrNull(row.media_url) : null;
      let mediaStorageKey: string | null = null;
      let mediaUrl: string | null = originalMediaUrl;
      let mediaMimeType: string | null = null;

      if (originalMediaUrl && copyMedia) {
        const extension = extensionForUrl(originalMediaUrl);
        const key = `legacy/${source}/${safeKeyPart(conversationId)}/${safeKeyPart(legacyMessageId)}${extension}`;
        const stored = await storeRemoteMedia(env, {
          url: originalMediaUrl,
          storageKey: key,
          conversationId,
          messageId: legacyMessageId,
          source: `legacy_${source}`
        }).catch(() => null);
        if (stored) {
          mediaStorageKey = stored.key;
          mediaMimeType = stored.contentType;
          mediaUrl = mediaPublicUrl(request, stored.key);
          mediaCopied += 1;
          await insertAttachment(env, legacyMessageId, stored.key, stored.contentType, stored.size, stringOrNull(row.message_type));
        } else {
          mediaFailed += 1;
        }
      }

      const direction = source === "chat" ? (row.is_from_me ? "outbound" : "inbound") : row.role === "user" ? "inbound" : "outbound";
      const body = source === "chat" ? stringOrNull(row.content) : stringOrNull(row.message);
      await insertMessage(env, {
        id: legacyMessageId,
        conversationId,
        channel: "whatsapp",
        direction,
        senderType: direction === "inbound" ? "customer" : "agent",
        agentName: direction === "outbound" ? stringOrNull(row.node) ?? "legacy" : null,
        body,
        messageType: stringOrNull(row.message_type) ?? inferMessageType(originalMediaUrl),
        mediaUrl,
        mediaMimeType,
        mediaStorageKey,
        externalMessageId: legacyMessageId,
        status: stringOrNull(row.status) ?? "legacy_migrated",
        metadataJson: JSON.stringify({
          migrated_from: source,
          legacy_id: row.id,
          original_media_url: originalMediaUrl
        }),
        createdAt: stringOrNow(row.created_at)
      });
      messages += 1;
    } catch {
      mediaFailed += 1;
    }
  }

  return baseResult(source, "messages", offset, limit, rows.length, { messages, mediaCopied, mediaFailed });
}

async function upsertConversation(
  env: Env,
  input: {
    id: string;
    customerRef: string | null;
    channel: string;
    channelCustomerId: string | null;
    customerName: string | null;
    currentAgent: string | null;
    stage: string | null;
    status: string | null;
    lastMessageText: string | null;
    lastMessageAt: string | null;
    createdAt: string;
    updatedAt: string;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO conversations
      (id, customer_ref, channel, channel_conversation_id, channel_customer_id, customer_name, current_agent, stage, status,
       human_takeover, human_required, automation_paused, last_message_text, last_message_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       customer_name = COALESCE(excluded.customer_name, conversations.customer_name),
       current_agent = COALESCE(excluded.current_agent, conversations.current_agent),
       stage = COALESCE(excluded.stage, conversations.stage),
       status = COALESCE(excluded.status, conversations.status),
       last_message_text = COALESCE(excluded.last_message_text, conversations.last_message_text),
       last_message_at = COALESCE(excluded.last_message_at, conversations.last_message_at),
       updated_at = excluded.updated_at`
  )
    .bind(
      input.id,
      input.customerRef,
      input.channel,
      input.customerRef,
      input.channelCustomerId,
      input.customerName,
      input.currentAgent,
      input.stage,
      input.status,
      input.lastMessageText,
      input.lastMessageAt,
      input.createdAt,
      input.updatedAt
    )
    .run();
}

async function ensureConversationPlaceholder(env: Env, source: MigrationSource, conversationId: string, legacyConversationIdValue: unknown): Promise<void> {
  const now = new Date().toISOString();
  await upsertConversation(env, {
    id: conversationId,
    customerRef: stringOrNull(legacyConversationIdValue),
    channel: source === "chat" ? "whatsapp" : "whatsapp",
    channelCustomerId: null,
    customerName: null,
    currentAgent: source === "aline" ? "legacy_aline" : null,
    stage: "legacy_migrated",
    status: "legacy_migrated",
    lastMessageText: null,
    lastMessageAt: null,
    createdAt: now,
    updatedAt: now
  });
}

async function insertMessage(
  env: Env,
  input: {
    id: string;
    conversationId: string;
    channel: string;
    direction: string;
    senderType: string;
    agentName: string | null;
    body: string | null;
    messageType: string;
    mediaUrl: string | null;
    mediaMimeType: string | null;
    mediaStorageKey: string | null;
    externalMessageId: string;
    status: string;
    metadataJson: string;
    createdAt: string;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO messages
      (id, conversation_id, channel, direction, sender_type, sender_id, agent_name, body, normalized_body,
       message_type, media_url, media_mime_type, media_storage_key, external_message_id, reply_to_message_id,
       status, metadata_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
  )
    .bind(
      input.id,
      input.conversationId,
      input.channel,
      input.direction,
      input.senderType,
      input.agentName,
      input.body,
      input.body,
      input.messageType,
      input.mediaUrl,
      input.mediaMimeType,
      input.mediaStorageKey,
      input.externalMessageId,
      input.status,
      input.metadataJson,
      input.createdAt,
      input.createdAt
    )
    .run();
}

async function insertAttachment(
  env: Env,
  messageId: string,
  storageKey: string,
  mimeType: string | null,
  sizeBytes: number | null,
  attachmentType: string | null
): Promise<void> {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO message_attachments
      (id, message_id, storage_key, mime_type, size_bytes, attachment_type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(`legacy-attachment:${messageId}`, messageId, storageKey, mimeType, sizeBytes, attachmentType, new Date().toISOString())
    .run();
}

function isAuthorized(env: Env, request: Request): boolean {
  const expected = env.INTERNAL_API_TOKEN || env.CRON_SECRET;
  if (!expected) return false;
  const authorization = request.headers.get("authorization") ?? "";
  const internalToken = request.headers.get("x-internal-token") ?? "";
  return authorization === `Bearer ${expected}` || internalToken === expected;
}

function normalizeSource(value: string | null): MigrationSource | "all" {
  if (value === "aline") return "aline";
  if (value === "all") return "all";
  return "chat";
}

function baseResult(
  source: MigrationSource,
  phase: "conversations" | "messages",
  offset: number,
  limit: number,
  read: number,
  extra: Partial<MigrationResult>
): MigrationResult {
  return {
    source,
    phase,
    offset,
    limit,
    read,
    conversations: extra.conversations ?? 0,
    messages: extra.messages ?? 0,
    mediaCopied: extra.mediaCopied ?? 0,
    mediaFailed: extra.mediaFailed ?? 0,
    nextOffset: read === limit ? offset + limit : null
  };
}

function legacyConversationId(source: MigrationSource, id: unknown): string {
  return `legacy:${source}:${String(id)}`;
}

function legacyMessageIdFor(source: MigrationSource, id: unknown): string {
  return `legacy:${source}-message:${String(id)}`;
}

function mediaPublicUrl(request: Request, key: string): string {
  return `${new URL(request.url).origin}/media/${encodeURIComponent(key)}`;
}

function safeKeyPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9:_-]/g, "_");
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function stringOrNow(value: unknown): string {
  return stringOrNull(value) ?? new Date().toISOString();
}

function normalizeChannel(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("facebook") || normalized.includes("messenger")) return "facebook";
  return "whatsapp";
}

function inferMessageType(mediaUrl: string | null): string {
  if (!mediaUrl) return "text";
  const extension = extensionForUrl(mediaUrl);
  if ([".jpg", ".png", ".webp", ".gif"].includes(extension)) return "image";
  if (extension === ".mp4") return "video";
  if ([".mp3", ".ogg", ".wav", ".m4a"].includes(extension)) return "audio";
  if (extension === ".pdf") return "document";
  return "media";
}
