import { buildConversationId, buildMessageInsert, normalizeMetaPayload } from "@msvjoias/messaging";
import { answerKnownBusinessQuestion, routeAgent } from "@msvjoias/agents";
import type { Env } from "../types";
import { storeInboundMedia } from "../services/media-storage";
import { insertAgentDecisionLog } from "../services/supabase-rest";
import { sendWhatsAppMessage } from "../services/meta-whatsapp";

type QueueBody = {
  eventId: string;
  payload: unknown;
};

export async function processMetaWebhookBatch(batch: MessageBatch, env: Env, _ctx: ExecutionContext): Promise<void> {
  for (const message of batch.messages) {
    const body = message.body as QueueBody;
    try {
      await processWebhookEvent(body, env);
      message.ack();
    } catch (error) {
      await markWebhookError(env, body.eventId, error);
      message.retry();
    }
  }
}

async function processWebhookEvent(body: QueueBody, env: Env): Promise<void> {
  await processWhatsAppDeliveryStatuses(body.payload, env);
  const inboundMessages = normalizeMetaPayload(body.payload);
  const now = new Date().toISOString();

  for (const inbound of inboundMessages) {
    const conversationId = buildConversationId(inbound);
    const existing = await env.DB.prepare(
      `SELECT current_agent, stage, human_takeover, automation_paused
       FROM conversations
       WHERE id = ?`
    )
      .bind(conversationId)
      .first<{
        current_agent: string | null;
        stage: string | null;
        human_takeover: number | null;
        automation_paused: number | null;
      }>();

    const mediaStorageKey = await tryStoreMedia(env, conversationId, inbound);

    const insertedMessage = await env.DB.prepare(
      `INSERT INTO conversations
        (id, channel, channel_conversation_id, channel_customer_id, customer_name, customer_avatar_url,
         current_agent, stage, status, human_takeover, human_required, automation_paused,
         last_message_text, last_message_at, last_customer_message_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'auto_router', 'new_lead', 'ai_active', 0, 0, 0, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_name = COALESCE(excluded.customer_name, conversations.customer_name),
         customer_avatar_url = COALESCE(excluded.customer_avatar_url, conversations.customer_avatar_url),
         last_message_text = excluded.last_message_text,
         last_message_at = excluded.last_message_at,
         last_customer_message_at = excluded.last_customer_message_at,
         unread_count = conversations.unread_count + 1,
         updated_at = excluded.updated_at`
    )
      .bind(
        conversationId,
        inbound.source,
        inbound.externalConversationId,
        inbound.customerChannelId,
        inbound.customerName,
        inbound.customerAvatarUrl,
        inbound.text,
        inbound.timestamp,
        inbound.timestamp,
        now,
        now
      )
      .run();
    if (!insertedMessage.meta.changes) continue;

    const row = {
      ...buildMessageInsert(inbound, conversationId),
      media_storage_key: mediaStorageKey ?? inbound.media.storageKey
    };
    await env.DB.prepare(
      `INSERT OR IGNORE INTO messages
        (id, conversation_id, channel, direction, sender_type, sender_id, agent_name, body, normalized_body,
         message_type, media_url, media_mime_type, media_storage_key, external_message_id, reply_to_message_id,
         status, metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        row.id,
        row.conversation_id,
        row.channel,
        row.direction,
        row.sender_type,
        row.sender_id,
        row.agent_name,
        row.body,
        row.normalized_body,
        row.message_type,
        row.media_url,
        row.media_mime_type,
        row.media_storage_key,
        row.external_message_id,
        row.reply_to_message_id,
        row.status,
        row.metadata_json,
        row.created_at,
        row.updated_at
      )
      .run();

    const decision = routeAgent({
      conversationId,
      channel: inbound.source,
      stage: existing?.stage ?? "new_lead",
      currentAgent: existing?.current_agent === "auto_router" ? "auto_router" : null,
      normalizedText: inbound.normalizedText,
      humanTakeover: Boolean(existing?.human_takeover),
      automationPaused: Boolean(existing?.automation_paused),
      paymentPending: existing?.stage === "payment_pending",
      orderPending: existing?.stage === "order_building" || existing?.stage === "order_created",
      productSelected: existing?.stage === "product_selected"
    });
    if (isCommercialInterest(inbound.normalizedText ?? "", decision.stage ?? "")) {
      await env.DB.prepare("UPDATE conversations SET interest_detected_at = COALESCE(interest_detected_at, ?), human_required = 1, status = CASE WHEN human_takeover = 1 THEN status ELSE 'waiting_human' END, updated_at = ? WHERE id = ?")
        .bind(inbound.timestamp, now, conversationId).run();
    }

    await insertAgentDecisionLog(env, {
      conversationId,
      messageId: row.id,
      decision,
      previousAgent: existing?.current_agent ?? null,
      stageBefore: existing?.stage ?? null
    });

    const knownAnswer = answerKnownBusinessQuestion(inbound.normalizedText);
    if (knownAnswer && decision.shouldRespond && inbound.source === "whatsapp") {
      await sendKnownAnswer(env, {
        conversationId,
        inboundMessageId: row.id,
        customerId: inbound.customerChannelId,
        answer: knownAnswer
      });
    }

    await notifyConversationRoom(env, conversationId, {
      type: "message.created",
      conversationId,
      payload: row
    });
  }

  await env.DB.prepare("UPDATE webhook_events SET processed = 1, processed_at = ? WHERE id = ?").bind(now, body.eventId).run();
}

function isCommercialInterest(text: string, stage: string) {
  if (["product_selected", "order_building", "order_created", "payment_pending"].includes(stage)) return true;
  return /\\b(quero|comprar|pedido|pagamento|pix|cart[aã]o|reservar|fechar|tem esse|quanto custa|qual o valor)\\b/i.test(text);
}

async function processWhatsAppDeliveryStatuses(payload: unknown, env: Env) {
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<Record<string, unknown>> } }> }> })?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      for (const statusRow of change.value?.statuses ?? []) {
        const externalId = typeof statusRow.id === "string" ? statusRow.id : null;
        const status = typeof statusRow.status === "string" ? statusRow.status : null;
        if (!externalId || !status || !["sent", "delivered", "read", "failed"].includes(status)) continue;
        const message = await env.DB.prepare("SELECT id, conversation_id FROM messages WHERE external_message_id = ?")
          .bind(externalId)
          .first<{ id: string; conversation_id: string }>();
        if (!message) continue;
        const occurredAt = typeof statusRow.timestamp === "string"
          ? new Date(Number(statusRow.timestamp) * 1000).toISOString()
          : new Date().toISOString();
        await env.DB.batch([
          env.DB.prepare("UPDATE messages SET status = ?, updated_at = ? WHERE id = ?")
            .bind(status, occurredAt, message.id),
          env.DB.prepare("INSERT OR IGNORE INTO message_statuses (id, message_id, status, provider_status_id, occurred_at, metadata_json) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(crypto.randomUUID(), message.id, status, externalId + ":" + status, occurredAt, JSON.stringify(statusRow))
        ]);
        await notifyConversationRoom(env, message.conversation_id, {
          type: "message.status",
          conversationId: message.conversation_id,
          payload: { messageId: message.id, status, occurredAt }
        });
      }
    }
  }
}

async function sendKnownAnswer(
  env: Env,
  input: { conversationId: string; inboundMessageId: string; customerId: string; answer: string }
) {
  const now = new Date();
  const lockKey = "known-answer:" + input.inboundMessageId;
  const expiresAt = new Date(now.getTime() + 60_000).toISOString();
  const lock = await env.DB.prepare(
    "INSERT OR IGNORE INTO automation_locks (lock_key, conversation_id, message_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(lockKey, input.conversationId, input.inboundMessageId, expiresAt, now.toISOString()).run();
  if (!lock.meta.changes) return;

  try {
    const sent = await sendWhatsAppMessage(env, {
      to: input.customerId,
      messageType: "text",
      body: input.answer
    });
    const messageId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO messages (id, conversation_id, channel, direction, sender_type, agent_name, body, normalized_body, message_type, external_message_id, status, created_at, updated_at) VALUES (?, ?, 'whatsapp', 'outbound', 'agent', 'aline', ?, ?, 'text', ?, 'sent', ?, ?)")
        .bind(messageId, input.conversationId, input.answer, input.answer.toLowerCase(), sent.messageId, createdAt, createdAt),
      env.DB.prepare("UPDATE conversations SET current_agent = 'aline', last_message_text = ?, last_message_at = ?, last_agent_message_at = ?, updated_at = ? WHERE id = ?")
        .bind(input.answer, createdAt, createdAt, createdAt, input.conversationId)
    ]);
  } catch (error) {
    await env.DB.prepare("DELETE FROM automation_locks WHERE lock_key = ?").bind(lockKey).run();
    throw error;
  }
}

async function tryStoreMedia(env: Env, conversationId: string, inbound: ReturnType<typeof normalizeMetaPayload>[number]) {
  try {
    return await storeInboundMedia(env, conversationId, inbound);
  } catch (error) {
    return null;
  }
}

async function notifyConversationRoom(env: Env, conversationId: string, event: unknown) {
  const id = env.CONVERSATION_ROOM.idFromName(conversationId);
  const stub = env.CONVERSATION_ROOM.get(id);
  await stub.fetch("https://conversation-room.internal/broadcast", {
    method: "POST",
    body: JSON.stringify(event)
  });
}

async function markWebhookError(env: Env, eventId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown queue processing error";
  await env.DB.prepare("UPDATE webhook_events SET processing_error = ? WHERE id = ?").bind(message, eventId).run();
}
