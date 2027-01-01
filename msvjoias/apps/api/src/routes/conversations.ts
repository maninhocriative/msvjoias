import { urlDeMidia } from "../services/url-assinada";
import { AVISO_INCERTO, desfechoDoEnvio, HTTP_INCERTO, type Desfecho } from "../whatsapp/envio-incerto.js";
import { uidValido } from "../whatsapp/uid.js";
import { jsonResponse } from "../http/cors";
import { decifrar as decifrarSegredo } from "../services/secret-crypto";
import { espelharNoCliente } from "./lead-labels";
import { supabaseGet } from "../services/supabase-rest";
import type { Env } from "../types";
import { podeSairParaFora } from "../agentes/blindagem-db";
import { comandoDeEnfileirar, enfileirar } from "../envio/porta";

export async function handleConversations(env: Env): Promise<Response> {
  const d1Rows = await env.DB.prepare(
    `SELECT
       id,
       customer_ref,
       channel,
       channel_customer_id,
       customer_name,
       customer_avatar_url,
       current_agent,
       stage,
       status,
       human_takeover,
       human_required,
       automation_paused,
       assigned_user_id,
       assigned_queue,
       handoff_reason,
       handoff_priority,
       handoff_summary,
       last_message_text,
       last_message_at,
       last_customer_message_at,
       presence_status,
       presence_at,
       interest_detected_at,
       human_assigned_at,
       next_followup_at,
       unread_count,
       created_at,
       updated_at,
       (SELECT json_group_array(tag) FROM conversation_tags WHERE conversation_id = conversations.id) AS tags_json
     FROM conversations
     ORDER BY COALESCE(last_message_at, updated_at, created_at) DESC
     LIMIT 80`
  ).all();

  /**
   * O inbox mostra só o que chega pelo gateway novo.
   *
   * As conversas da base antiga continuam lá e os contatos foram preservados
   * em `customers` — o que sai é a listagem delas aqui. Misturar as duas
   * origens deixava a tela cheia de atendimento de meses atrás, e a mensagem
   * que acabou de chegar some no meio.
   *
   * Para voltar a mostrá-las, basta trocar esta constante.
   */
  const MOSTRAR_CONVERSAS_ANTIGAS = false;

  const legacyRows = MOSTRAR_CONVERSAS_ANTIGAS ? await fetchLegacyConversations(env) : [];
  const uniqueConversations = new Map<string, Record<string, unknown>>();
  for (const row of legacyRows) uniqueConversations.set(String(row.id), row);
  for (const row of d1Rows.results ?? []) uniqueConversations.set(String(row.id), row as Record<string, unknown>);
  const conversations = [...uniqueConversations.values()].sort((a, b) => {
    const left = Date.parse(String(a.last_message_at ?? a.updated_at ?? a.created_at ?? 0));
    const right = Date.parse(String(b.last_message_at ?? b.updated_at ?? b.created_at ?? 0));
    return right - left;
  }).map((row) => addWaitingMetrics({ ...row, tags: parseTags(row.tags_json) }));

  return jsonResponse({ conversations: conversations.slice(0, 120) });
}

export async function handleConversationMessages(env: Env, conversationId: string, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const limit = clampLimit(Number(url.searchParams.get("limit") ?? 80));
  const before = url.searchParams.get("before");

  if (conversationId.startsWith("legacy:chat:")) {
    const messages = await fetchLegacyMessages(env, conversationId.replace("legacy:chat:", ""), "chat", { before, limit });
    return jsonResponse({ messages, has_more: messages.length === limit });
  }

  if (conversationId.startsWith("legacy:aline:")) {
    const messages = await fetchLegacyMessages(env, conversationId.replace("legacy:aline:", ""), "aline", { before, limit });
    return jsonResponse({ messages, has_more: messages.length === limit });
  }

  const d1Messages = await fetchD1Messages(env, conversationId, before, limit);
  if (d1Messages.messages.length > 0 || !conversationId.startsWith("legacy:")) {
    const origin = new URL(request.url).origin;
    const segredo = (env as any).SECRETS_MASTER_KEY as string | undefined;

    /* O endereço da mídia é assinado e vence.
     *
     * A tag <img> não manda cabeçalho de autenticação, e por isso o
     * endereço era aberto: quem tivesse a URL via a mídia de qualquer
     * conversa, para sempre. Assinado, o navegador continua carregando
     * direto e o endereço morre sozinho. */
    const messages = await Promise.all(d1Messages.messages.map(async (message) => {
      const row = message as Record<string, unknown>;
      if (!row.media_url && row.media_storage_key && segredo) {
        return {
          ...row,
          media_url: await urlDeMidia(segredo, origin, String(row.media_storage_key)),
        };
      }
      return row;
    }));
    return jsonResponse({ messages, has_more: d1Messages.hasMore });
  }

  if (conversationId.startsWith("legacy:chat:")) {
    const messages = await fetchLegacyMessages(env, conversationId.replace("legacy:chat:", ""), "chat", { before, limit });
    return jsonResponse({ messages, has_more: messages.length === limit });
  }

  if (conversationId.startsWith("legacy:aline:")) {
    const messages = await fetchLegacyMessages(env, conversationId.replace("legacy:aline:", ""), "aline", { before, limit });
    return jsonResponse({ messages, has_more: messages.length === limit });
  }

  return jsonResponse({ messages: [], has_more: false });
}

export async function handleConversationRealtime(env: Env, conversationId: string, request: Request): Promise<Response> {
  if (request.headers.get("Upgrade") !== "websocket") {
    return jsonResponse({ error: "WebSocket upgrade required" }, { status: 426 });
  }
  const id = env.CONVERSATION_ROOM.idFromName(conversationId);
  return env.CONVERSATION_ROOM.get(id).fetch(request);
}

async function fetchD1Messages(env: Env, conversationId: string, before: string | null, limit: number) {
  const whereBefore = before ? "AND created_at < ?" : "";
  const statement = env.DB.prepare(
    `SELECT
       id,
       conversation_id,
       channel,
       direction,
       sender_type,
       sender_id,
       agent_name,
       body,
       normalized_body,
       message_type,
       media_url,
       media_mime_type,
       media_storage_key,
       external_message_id,
       reply_to_message_id,
       status,
       metadata_json,
       created_at,
       updated_at
     FROM messages
     WHERE conversation_id = ?
     ${whereBefore}
     ORDER BY created_at DESC
     LIMIT ?`
  );
  const rows = await (before ? statement.bind(conversationId, before, limit) : statement.bind(conversationId, limit))
    .all();

  const messages = [...(rows.results ?? [])].reverse();
  return { messages, hasMore: messages.length === limit };
}

export async function handleSendConversationMessage(env: Env, conversationId: string, request: Request): Promise<Response> {
  const payload = (await request.json()) as {
    phone?: string | null;
    platform?: string | null;
    message?: string | null;
    message_type?: string | null;
    media_url?: string | null;
    /** Identificador escolhido pela TELA. Ver src/whatsapp/uid.ts. */
    uid?: string | null;
  };
  const message = String(payload.message ?? "").trim();
  if (!message && !payload.media_url) return jsonResponse({ error: "Message is required" }, { status: 400 });
  if (!payload.phone) return jsonResponse({ error: "Phone is required" }, { status: 400 });

  /* A BLINDAGEM, na borda de saída.
   *
   * Esta conversa não é a interna: o que sai daqui vai para outra pessoa. O
   * texto é conferido contra o que é só do Thiago e da Mel -- o jeito de
   * falar que é só deles, a tecnologia por baixo, e trechos de oito palavras
   * do diário.
   *
   * Ficava escrita e sem chamador desde 31/12. Trava com teste e sem
   * caminho não barra nada, e eu já publiquei uma assim neste projeto. */
  const interna = await env.DB.prepare(
    "SELECT interna FROM conversations WHERE id = ?",
  ).bind(conversationId).first<{ interna: number }>().catch(() => null);

  if (!interna?.interna && message) {
    const sigilo = await podeSairParaFora(env, message);
    if (!sigilo.ok) {
      return jsonResponse(
        { error: sigilo.motivo, code: sigilo.codigo === "por_dentro" ? "SIGILO_TECNICO" : "SIGILO_DO_DONO" },
        { status: 422 },
      );
    }
  }
  if (!conversationId.startsWith("legacy:")) {
    if ((payload.platform || "whatsapp") !== "whatsapp") {
      return jsonResponse({ error: "Envio manual disponível apenas para WhatsApp." }, { status: 501 });
    }

    /**
     * Resposta de atendente sai NA HORA; a fila é para o que o sistema manda
     * sozinho.
     *
     * Eu tinha posto tudo na fila, e o intervalo de 20–70s virou espera para
     * quem está conversando com o cliente ao vivo. Isso inverte o propósito
     * da trava: ela existe para disparo em massa, não para conversa.
     *
     * Se o gateway disser que o WhatsApp está FORA, aí sim cai na fila.
     * Mas se ele simplesmente não responder, a mensagem NÃO vai para a fila:
     * ela pode ter saído, e reenviar seria duplicar na cara do cliente.
     * Ver src/whatsapp/envio-incerto.ts.
     */
    const agora = new Date().toISOString();
    const id = crypto.randomUUID();
    const naFila = crypto.randomUUID();
    const tipo = payload.message_type || "text";

    const conversa = await env.DB.prepare(
      "SELECT channel_account_id, channel_customer_id FROM conversations WHERE id = ?",
    ).bind(conversationId).first<{ channel_account_id: string | null; channel_customer_id: string | null }>();

    /* O destino sai da CONVERSA, nunca do corpo do pedido.
     *
     * Antes o número vinha de `payload.phone`: quem tivesse acesso ao CRM
     * podia mandar mensagem pelo número da loja para qualquer telefone,
     * bastando passar outro número — a conversa servia só para registrar.
     * Um token vazado, um conector com escopo de escrita, ou um erro de
     * digitação, e a loja estaria falando com quem não devia.
     *
     * Agora o corpo pode no máximo CONFERIR: se mandar um número diferente
     * do da conversa, o pedido é recusado, porque isso é ou engano ou
     * tentativa de desvio — e os dois merecem parar aqui. */
    const destino = String(conversa?.channel_customer_id ?? "").replace(/\D/g, "");
    if (!destino) {
      return jsonResponse({ error: "Esta conversa não tem número de destino." }, { status: 409 });
    }
    const pedido = String(payload.phone ?? "").replace(/\D/g, "");
    if (pedido && pedido !== destino) {
      return jsonResponse(
        { error: "O número informado não é o desta conversa." },
        { status: 409 },
      );
    }

    const uid = uidValido(payload.uid) ? payload.uid : null;

    /* Esta mensagem JA ESTA na conversa?
     *
     * Entao a tentativa anterior foi em frente e só a resposta se perdeu.
     * Responder "ok" aqui é o que deixa a pessoa tentar de novo à vontade
     * sem que o cliente receba duas vezes. O identificador vem da tela, e é
     * por isso que ele precisa nascer lá: aqui já dá para perguntar. */
    if (uid) {
      const antes = await env.DB.prepare(
        `SELECT id, created_at FROM messages
           WHERE conversation_id = ? AND external_message_id = ? AND direction = 'outbound' LIMIT 1`,
      ).bind(conversationId, uid).first<{ id: string; created_at: string }>();
      if (antes) {
        return jsonResponse({
          ok: true,
          repetido: true,
          message: { id: antes.id, external_message_id: uid, status: "sent", created_at: antes.created_at },
        });
      }
    }

    // tenta na hora; só texto, porque mídia ainda precisa passar pelo R2
    let idExterno: string | null = null;
    let saiuAgora = false;
    let desfecho: Desfecho | null = null;
    let motivoDaFalha = "";
    if (!payload.media_url && message) {
      const direto = await enviarPeloGateway(env, destino, message, uid);
      if (direto.ok) {
        idExterno = direto.id;
        saiuAgora = true;
      } else {
        motivoDaFalha = direto.motivo ?? "";
        desfecho = desfechoDoEnvio(direto.status, motivoDaFalha);
        console.warn(`[envio] gateway não confirmou (${desfecho}):`, motivoDaFalha);
      }
    }

    if (saiuAgora) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, agent_name, body,
                                 normalized_body, message_type, external_message_id, status,
                                 channel_account_id, created_at, updated_at)
           VALUES (?, ?, 'whatsapp', 'outbound', 'human', 'humano', ?, ?, ?, ?, 'sent', ?, ?, ?)`,
        ).bind(
          id, conversationId, message || null, message.toLowerCase() || null, tipo,
          idExterno, conversa?.channel_account_id ?? null, agora, agora,
        ),
        env.DB.prepare(
          `UPDATE conversations SET automation_paused = 1, human_takeover = 1, human_required = 0,
                                   status = 'human_active', current_agent = 'human',
                                   last_message_text = ?, last_message_at = ?, last_agent_message_at = ?, updated_at = ?
            WHERE id = ?`,
        ).bind(message || tipo || "Mídia", agora, agora, agora, conversationId),
      ]);
      return jsonResponse({ ok: true, message: { id, external_message_id: idExterno, status: "sent", created_at: agora } });
    }

    /* Daqui NAO passa para a fila.
     *
     * "incerto": a mensagem pode ter saído. Reenviar é o que duplicava.
     * "recusado": o conteúdo foi recusado, e na fila daria o mesmo erro.
     *
     * Nos dois casos a mensagem fica gravada e aparece na conversa marcada,
     * para a pessoa conferir no celular e decidir. Quem decide reenviar é
     * ela, nunca o sistema. */
    if (desfecho === "incerto" || desfecho === "recusado") {
      const incerto = desfecho === "incerto";
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, agent_name, body,
                                 normalized_body, message_type, external_message_id, status,
                                 channel_account_id, created_at, updated_at)
           VALUES (?, ?, 'whatsapp', 'outbound', 'human', 'humano', ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id, conversationId, message || null, message.toLowerCase() || null, tipo,
          uid, incerto ? "uncertain" : "failed", conversa?.channel_account_id ?? null, agora, agora,
        ),
        env.DB.prepare(
          `UPDATE conversations SET automation_paused = 1, human_takeover = 1, human_required = 0,
                                   status = 'human_active', current_agent = 'human', updated_at = ?
            WHERE id = ?`,
        ).bind(agora, conversationId),
      ]);
      return jsonResponse(
        {
          error: incerto ? AVISO_INCERTO : motivoDaFalha || "A mensagem não foi enviada.",
          code: incerto ? "SEND_UNCERTAIN" : "SEND_REFUSED",
          message: {
            id, external_message_id: uid,
            status: incerto ? "uncertain" : "failed",
            created_at: agora,
          },
        },
        { status: incerto ? HTTP_INCERTO : 409 },
      );
    }

    /* Pela PORTA, origem "pessoa": sem trava, mas registrada como gente. */
    const { comando: naPorta } = comandoDeEnfileirar(env, {
      conversaId: conversationId,
      telefone: destino,
      contaDoCanal: conversa?.channel_account_id ?? null,
      texto: message || "",
      tipo,
      origem: "pessoa",
      outboxId: naFila,
      payloadJson: payload.media_url ? JSON.stringify({ mediaUrl: payload.media_url }) : null,
    });

    await env.DB.batch([
      naPorta,
      env.DB.prepare(
        `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, agent_name, body,
                               normalized_body, message_type, media_url, external_message_id, status,
                               channel_account_id, created_at, updated_at)
         VALUES (?, ?, 'whatsapp', 'outbound', 'human', 'humano', ?, ?, ?, ?, ?, 'sending', ?, ?, ?)`,
      ).bind(
        id, conversationId, message || null, message.toLowerCase() || null, tipo,
        payload.media_url || null, naFila, conversa?.channel_account_id ?? null, agora, agora,
      ),
      env.DB.prepare(
        `UPDATE conversations SET automation_paused = 1, human_takeover = 1, human_required = 0,
                                 status = 'human_active', current_agent = 'human',
                                 last_message_text = ?, last_message_at = ?, last_agent_message_at = ?, updated_at = ?
          WHERE id = ?`,
      ).bind(message || tipo || "Mídia", agora, agora, agora, conversationId),
    ]);

    return jsonResponse(
      { ok: true, message: { id, external_message_id: naFila, status: "sending", created_at: agora } },
      { status: 202 },
    );
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ error: "Supabase is not configured" }, { status: 500 });
  }

  // Nao existe canal de envio conectado ainda: o gateway do WhatsApp ainda
  // nao foi ligado, e a funcao antiga (automation-send) foi removida.
  // Em vez de chamar algo que nao existe e dar 404 em silencio, a mensagem
  // vai para a outbox com hora marcada. Quando o gateway subir, ele drena a fila.
  const agoraIso = new Date().toISOString();
  /* Pela PORTA, origem "pessoa": ela passa sem trava nenhuma.
   *
   * Atendente respondendo cliente NÃO é automação, e atrasar isso seria
   * estragar o atendimento para resolver um problema que ele não tem.
   * Passa por aqui mesmo assim para ficar REGISTRADA com a origem — é o
   * que deixa a rajada distinguir gente de robô. */
  await enfileirar(env, {
    conversaId: conversationId,
    telefone: payload.phone,
    canal: payload.platform || "whatsapp",
    texto: message,
    tipo: payload.message_type || "text",
    origem: "pessoa",
    payloadJson: JSON.stringify({ mediaUrl: payload.media_url ?? null }),
  });

  return jsonResponse({
    ok: false,
    enfileirada: true,
    motivo: "sem_canal_de_envio",
    mensagem: "Mensagem guardada na fila. Nenhum número de WhatsApp está conectado — conecte o gateway em Configurações > API Hub.",
  }, { status: 202 });
}

export async function handleConversationAction(env: Env, conversationId: string, request: Request): Promise<Response> {
  const payload = (await request.json()) as { action?: string; userId?: string | null };
  if (payload.action === "mark_read") {
    if (conversationId.startsWith("legacy:chat:")) await updateLegacyUnreadCount(env, conversationId.replace("legacy:chat:", ""));
    await env.DB.prepare("UPDATE conversations SET unread_count = 0, updated_at = ? WHERE id = ?").bind(new Date().toISOString(), conversationId).run();
    return jsonResponse({ ok: true, action: payload.action });
  }
  const conversation = await env.DB.prepare("SELECT channel_customer_id FROM conversations WHERE id = ?")
    .bind(conversationId)
    .first<{ channel_customer_id: string | null }>();
  if (!conversation) return jsonResponse({ error: "Conversation not found" }, { status: 404 });

  const states: Record<string, { status: string; agent: string; takeover: number; paused: number }> = {
    take_over: { status: "human_active", agent: "human", takeover: 1, paused: 1 },
    return_to_ai: { status: "ai_active", agent: "auto_router", takeover: 0, paused: 0 },
    close: { status: "closed", agent: "human", takeover: 0, paused: 1 }
  };
  const state = payload.action ? states[payload.action] : null;
  if (!state) return jsonResponse({ error: "Invalid conversation action" }, { status: 400 });
  if (conversationId.startsWith("legacy:")) {
    await syncLegacyTakeover(env, conversation.channel_customer_id, payload.action!);
  }
  const now = new Date().toISOString();
  const updated = await env.DB.prepare("UPDATE conversations SET status = ?, current_agent = ?, human_takeover = ?, automation_paused = ?, human_required = 0, assigned_user_id = ?, human_assigned_at = CASE WHEN ? = 1 THEN COALESCE(human_assigned_at, ?) ELSE human_assigned_at END, updated_at = ? WHERE id = ?")
    .bind(state.status, state.agent, state.takeover, state.paused, state.takeover ? payload.userId || "current-user" : null, state.takeover, now, now, conversationId)
    .run();
  if (!updated.meta.changes) return jsonResponse({ error: "Conversation not found" }, { status: 404 });
  return jsonResponse({ ok: true, action: payload.action, updated_at: now });
}

export async function handleConversationTags(env: Env, conversationId: string, request: Request): Promise<Response> {
  const payload = (await request.json()) as { tags?: unknown; conversation?: Record<string, unknown> };
  const tags = Array.isArray(payload.tags)
    ? [...new Set(payload.tags.map((tag) => String(tag).trim()).filter(Boolean))].slice(0, 12)
    : [];
  const conversation = payload.conversation ?? {};
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO conversations
    (id, channel, channel_customer_id, customer_name, customer_avatar_url, current_agent, stage, status,
     last_message_text, last_message_at, last_customer_message_at, unread_count, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(conversationId, String(conversation.channel || "whatsapp"), conversation.channel_customer_id || null,
      conversation.customer_name || null, conversation.customer_avatar_url || null, conversation.current_agent || null,
      conversation.stage || null, conversation.status || null, conversation.last_message_text || null,
      conversation.last_message_at || null, conversation.last_customer_message_at || null,
      Number(conversation.unread_count || 0), conversation.created_at || now, now).run();
  const statements = [env.DB.prepare("DELETE FROM conversation_tags WHERE conversation_id = ?").bind(conversationId)];
  for (const tag of tags) statements.push(env.DB.prepare("INSERT INTO conversation_tags (id, conversation_id, tag, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), conversationId, tag, now));
  await env.DB.batch(statements);

  // A etiqueta so tem valor se chegar ao cadastro do cliente: e de la que a
  // automacao de follow-up le "teve interesse e nao comprou".
  const efeito = await espelharNoCliente(env, conversationId, tags);
  return jsonResponse({ ok: true, tags, customerId: efeito.customerId, stage: efeito.stage });
}

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  try { const parsed = JSON.parse(String(value || "[]")); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; }
}

/**
 * Assumir / devolver / encerrar atendimento no histórico legado.
 *
 * Antes isto chamava a edge function `aline-takeover`, que saiu junto com as
 * agentes antigas. Agora grava direto na tabela, que é tudo o que aquela função
 * fazia de útil — o resto era conversar com o fluxo da Aline, que não existe mais.
 */
async function syncLegacyTakeover(env: Env, phone: string | null, action: string) {
  if (!phone || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Integração com o histórico legado não está configurada");
  }
  const statusPorAcao: Record<string, string> = {
    take_over: "human_takeover",
    return_to_ai: "ativo",
    close: "finalizado",
  };
  const novoStatus = statusPorAcao[action];
  if (!novoStatus) return;

  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/conversations?contact_number=eq.${encodeURIComponent(phone)}`,
    {
      method: "PATCH",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({ lead_status: novoStatus }),
    },
  );
  if (!response.ok) {
    throw new Error(`Falha ao atualizar o atendimento: ${(await response.text()).slice(0, 200)}`);
  }
}

async function updateLegacyUnreadCount(env: Env, legacyId: string) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  await fetch(env.SUPABASE_URL + "/rest/v1/conversations?id=eq." + encodeURIComponent(legacyId), {
    method: "PATCH",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({ unread_count: 0 })
  });
}

type LegacyConversation = {
  id: string;
  customer_ref: string | null;
  channel: string;
  channel_customer_id: string | null;
  customer_name: string | null;
  customer_avatar_url: string | null;
  current_agent: string | null;
  stage: string | null;
  status: string | null;
  human_takeover: number;
  human_required: number;
  automation_paused: number;
  assigned_queue: string | null;
  handoff_priority: string | null;
  handoff_summary: string | null;
  last_message_text: string | null;
  last_message_at: string | null;
  next_followup_at: string | null;
  unread_count?: number;
  created_at: string;
  updated_at: string;
};

type LegacyMessage = {
  id: string;
  conversation_id: string;
  channel: string;
  direction: string;
  sender_type: string;
  sender_id: string | null;
  agent_name: string | null;
  body: string | null;
  message_type: string;
  media_url: string | null;
  media_mime_type: string | null;
  media_storage_key: string | null;
  status: string | null;
  created_at: string;
};

async function fetchLegacyConversations(env: Env): Promise<LegacyConversation[]> {
  const [chatConversations, customerProfiles] = await Promise.all([
    supabaseGet<Array<Record<string, unknown>>>(
      env,
      "/rest/v1/conversations?select=id,contact_name,contact_number,platform,last_message,last_message_at,lead_status,unread_count,created_at&order=last_message_at.desc.nullslast&limit=80",
      []
    ),
    supabaseGet<Array<Record<string, unknown>>>(
      env,
      "/rest/v1/customers?select=whatsapp,name,profile_pic_url&profile_pic_url=not.is.null&limit=1000",
      []
    )
  ]);
  const profileByPhone = buildCustomerProfileMap(customerProfiles);

  const combined = [
    ...chatConversations.map((row) => {
      const phone = stringOrNull(row.contact_number);
      const customer = findCustomerProfile(profileByPhone, phone);
      return {
        id: `legacy:chat:${String(row.id)}`,
        customer_ref: String(row.id),
        channel: normalizeChannel(String(row.platform ?? "whatsapp")),
        channel_customer_id: phone,
        customer_name: stringOrNull(row.contact_name) ?? customer?.name ?? phone,
        customer_avatar_url: customer?.profile_pic_url ?? null,
        current_agent: null,
        stage: stringOrNull(row.lead_status) ?? "legacy",
        status: "legacy",
        human_takeover: 0,
        human_required: 0,
        automation_paused: 0,
        assigned_queue: null,
        handoff_priority: null,
        handoff_summary: null,
        last_message_text: stringOrNull(row.last_message),
        last_message_at: stringOrNull(row.last_message_at) ?? stringOrNull(row.created_at),
        next_followup_at: null,
        unread_count: numberOrZero(row.unread_count),
        created_at: String(row.created_at ?? new Date().toISOString()),
        updated_at: String(row.last_message_at ?? row.created_at ?? new Date().toISOString())
      };
    })
  ];
  return combined;
}

function normalizeConversationIdentifier(value: string | null): string {
  return (value || "").replace(/^ig:/i, "").replace(/\\D/g, "");
}

function addWaitingMetrics(conversation: Record<string, unknown>) {
  const started = conversation.interest_detected_at ? Date.parse(String(conversation.interest_detected_at)) : NaN;
  const ended = conversation.human_assigned_at ? Date.parse(String(conversation.human_assigned_at)) : Date.now();
  return { ...conversation, waiting_for_seller_seconds: Number.isFinite(started) ? Math.max(0, Math.floor((ended - started) / 1000)) : null, waiting_for_seller_active: Number.isFinite(started) && !conversation.human_assigned_at };
}

export async function fetchLegacyMessages(
  env: Env,
  conversationId: string,
  source: "chat" | "aline",
  options: { before: string | null; limit: number }
): Promise<LegacyMessage[]> {
  const beforeFilter = options.before ? `&created_at=lt.${encodeURIComponent(options.before)}` : "";
  if (source === "aline") {
    const rows = await supabaseGet<Array<Record<string, unknown>>>(
      env,
      `/rest/v1/aline_messages?select=id,conversation_id,message,role,node,created_at&conversation_id=eq.${encodeURIComponent(conversationId)}${beforeFilter}&order=created_at.desc&limit=${options.limit}`,
      []
    );
    return rows.reverse().map((row) => ({
      id: `legacy:aline-message:${String(row.id)}`,
      conversation_id: `legacy:aline:${String(row.conversation_id)}`,
      channel: "whatsapp",
      direction: row.role === "user" ? "inbound" : "outbound",
      sender_type: row.role === "user" ? "customer" : "agent",
      sender_id: null,
      agent_name: row.role === "user" ? null : stringOrNull(row.node),
      body: stringOrNull(row.message),
      message_type: "text",
      media_url: null,
      media_mime_type: null,
      media_storage_key: null,
      status: "legacy",
      created_at: String(row.created_at ?? new Date().toISOString())
    }));
  }

  const rows = await supabaseGet<Array<Record<string, unknown>>>(
    env,
    `/rest/v1/messages?select=id,conversation_id,content,is_from_me,media_url,message_type,status,created_at&conversation_id=eq.${encodeURIComponent(conversationId)}${beforeFilter}&order=created_at.desc&limit=${options.limit}`,
    []
  );
  return rows.reverse().map((row) => ({
    id: `legacy:message:${String(row.id)}`,
    conversation_id: `legacy:chat:${String(row.conversation_id)}`,
    channel: "whatsapp",
    direction: row.is_from_me ? "outbound" : "inbound",
    sender_type: row.is_from_me ? "agent" : "customer",
    sender_id: null,
    agent_name: row.is_from_me ? "humano" : null,
    body: stringOrNull(row.content),
    message_type: normalizeLegacyMessageType(stringOrNull(row.message_type), stringOrNull(row.media_url)),
    media_url: stringOrNull(row.media_url),
    media_mime_type: null,
    media_storage_key: null,
    status: stringOrNull(row.status) ?? "legacy",
    created_at: String(row.created_at ?? new Date().toISOString())
  }));
}

function normalizeLegacyMessageType(type: string | null, mediaUrl: string | null): string {
  const normalized = (type || "").toLowerCase();
  if (["audio", "voice", "ptt", "voice_message"].includes(normalized)) return "audio";
  if (normalized && normalized !== "media") return normalized;
  if (/\\.(mp3|ogg|oga|wav|m4a|aac|webm)(\\?|$)/i.test(mediaUrl || "")) return "audio";
  if (/\\.(jpg|jpeg|png|webp|gif)(\\?|$)/i.test(mediaUrl || "")) return "image";
  if (/\\.(mp4|mov|webm)(\\?|$)/i.test(mediaUrl || "")) return "video";
  return mediaUrl ? "document" : "text";
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberOrZero(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

type CustomerProfile = { name: string | null; profile_pic_url: string | null };

function buildCustomerProfileMap(rows: Array<Record<string, unknown>>): Map<string, CustomerProfile> {
  const map = new Map<string, CustomerProfile>();
  for (const row of rows) {
    const key = normalizePhoneKey(stringOrNull(row.whatsapp));
    const profilePicUrl = stringOrNull(row.profile_pic_url);
    if (!key || !profilePicUrl) continue;
    const profile = { name: stringOrNull(row.name), profile_pic_url: profilePicUrl };
    map.set(key, profile);
    if (key.length > 11) map.set(key.slice(-11), profile);
    if (key.length > 9) map.set(key.slice(-9), profile);
  }
  return map;
}

function findCustomerProfile(map: Map<string, CustomerProfile>, phone: string | null): CustomerProfile | null {
  const key = normalizePhoneKey(phone);
  if (!key) return null;
  return map.get(key) ?? map.get(key.slice(-11)) ?? map.get(key.slice(-9)) ?? null;
}

function normalizePhoneKey(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  return digits || null;
}

function normalizeChannel(value: string): string {
  if (value.includes("facebook")) return "facebook";
  return "whatsapp";
}

function clampLimit(value: number): number {
  if (!Number.isFinite(value)) return 80;
  return Math.max(30, Math.min(120, Math.trunc(value)));
}


/**
 * Manda direto pelo gateway, sem passar pela fila.
 *
 * Usado só para resposta de atendente. Devolve o motivo quando falha, para
 * quem chamou decidir enfileirar — e para o log dizer por quê, em vez de
 * "não funcionou".
 */
async function enviarPeloGateway(
  env: Env,
  telefone: string,
  texto: string,
  uid?: string | null,
): Promise<{ ok: boolean; id: string | null; status: number | null; motivo?: string }> {
  const masterKey = (env as unknown as { SECRETS_MASTER_KEY?: string }).SECRETS_MASTER_KEY;
  if (!masterKey) return { ok: false, id: null, status: 409, motivo: "sem chave mestra, gateway não configurado" };

  const linhas = await env.DB.prepare(
    `SELECT field_key, value_encrypted FROM integration_secrets
      WHERE provider = 'whatsapp' AND field_key IN ('WHATSAPP_GATEWAY_URL','WHATSAPP_GATEWAY_TOKEN')`,
  ).all<{ field_key: string; value_encrypted: string | null }>();

  const valores: Record<string, string> = {};
  for (const linha of linhas.results ?? []) {
    if (!linha.value_encrypted) continue;
    try { valores[linha.field_key] = await decifrarSegredo(masterKey, linha.value_encrypted); } catch { /* ilegível */ }
  }

  const url = (valores.WHATSAPP_GATEWAY_URL ?? "").replace(/\/+$/, "");
  const token = valores.WHATSAPP_GATEWAY_TOKEN ?? "";
  if (!url || !token) return { ok: false, id: null, status: 409, motivo: "gateway não configurado" };

  try {
    // 20s: o gateway mostra "digitando" antes de enviar, o que leva alguns segundos
    const resposta = await fetch(`${url}/enviar`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ telefone: telefone.replace(/\D/g, ""), texto, ...(uid ? { uid } : {}) }),
      signal: AbortSignal.timeout(20_000),
    });
    const corpo = (await resposta.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
    if (!resposta.ok || !corpo.ok) {
      return { ok: false, id: null, status: resposta.status, motivo: corpo.error ?? `HTTP ${resposta.status}` };
    }
    return { ok: true, id: corpo.id ?? null, status: resposta.status };
  } catch (erro) {
    /* status null = NAO HOUVE RESPOSTA: tempo esgotado, rede caída, processo
     * reiniciando. É o caso perigoso, porque o envio pode ter saído. */
    return { ok: false, id: null, status: null, motivo: String(erro).slice(0, 120) };
  }
}

/**
 * DELETE /conversations/:id/messages/:mensagemId — apaga a mensagem.
 *
 * Apaga nos dois lados: aqui e, quando foi nossa, também no WhatsApp do
 * cliente. Sumir só do CRM criaria a pior situação possível — o atendente vê
 * que apagou, o cliente continua com a mensagem no celular, e ninguém sabe
 * disso até alguém reclamar.
 *
 * O WhatsApp só deixa apagar o que saiu daqui. Mensagem recebida some apenas
 * do nosso lado, e a resposta diz isso.
 */
export async function handleDeleteMessage(
  env: Env,
  conversationId: string,
  mensagemId: string,
): Promise<Response> {
  const mensagem = await env.DB.prepare(
    `SELECT m.id, m.direction, m.external_message_id, m.media_storage_key, c.channel_customer_id
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.id = ? AND m.conversation_id = ?`,
  ).bind(mensagemId, conversationId).first<{
    id: string; direction: string; external_message_id: string | null;
    media_storage_key: string | null; channel_customer_id: string | null;
  }>();
  if (!mensagem) return jsonResponse({ error: "Mensagem não encontrada." }, { status: 404 });

  let noWhatsApp = false;
  let motivo: string | null = null;

  if (mensagem.direction === "outbound" && mensagem.external_message_id && mensagem.channel_customer_id) {
    const r = await apagarNoWhatsApp(env, mensagem.channel_customer_id, mensagem.external_message_id);
    noWhatsApp = r.ok;
    motivo = r.motivo ?? null;
  }

  // o arquivo sai do R2 junto: deixá-lo é pagar por algo que ninguém alcança
  if (mensagem.media_storage_key) {
    await env.MEDIA_BUCKET.delete(mensagem.media_storage_key).catch(() => {});
  }

  const agora = new Date().toISOString();
  await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(mensagemId).run();

  // a prévia da lista apontava para a mensagem que sumiu
  const ultima = await env.DB.prepare(
    "SELECT body, message_type, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1",
  ).bind(conversationId).first<{ body: string | null; message_type: string; created_at: string }>();

  await env.DB.prepare(
    "UPDATE conversations SET last_message_text = ?, last_message_at = ?, updated_at = ? WHERE id = ?",
  ).bind(
    ultima ? (ultima.body ?? `[${ultima.message_type}]`) : null,
    ultima?.created_at ?? null, agora, conversationId,
  ).run();

  try {
    const sala = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName(conversationId));
    await sala.fetch("https://conversation-room.internal/broadcast", {
      method: "POST",
      body: JSON.stringify({ type: "delete", conversationId, messageId: mensagemId }),
    });
  } catch { /* aviso é melhor esforço */ }

  return jsonResponse({
    ok: true,
    apagadaNoWhatsApp: noWhatsApp,
    aviso: noWhatsApp
      ? null
      : mensagem.direction === "inbound"
        ? "Mensagem recebida: o WhatsApp não permite apagar do celular do cliente. Ela saiu apenas do CRM."
        : motivo ?? "Não foi possível apagar no WhatsApp; ela saiu apenas do CRM.",
  });
}

async function apagarNoWhatsApp(
  env: Env,
  telefone: string,
  externalId: string,
): Promise<{ ok: boolean; motivo?: string }> {
  const masterKey = (env as unknown as { SECRETS_MASTER_KEY?: string }).SECRETS_MASTER_KEY;
  if (!masterKey) return { ok: false, motivo: "sem chave mestra" };

  const linhas = await env.DB.prepare(
    `SELECT field_key, value_encrypted FROM integration_secrets
      WHERE provider = 'whatsapp' AND field_key IN ('WHATSAPP_GATEWAY_URL','WHATSAPP_GATEWAY_TOKEN')`,
  ).all<{ field_key: string; value_encrypted: string | null }>();

  const v: Record<string, string> = {};
  for (const l of linhas.results ?? []) {
    if (!l.value_encrypted) continue;
    try { v[l.field_key] = await decifrarSegredo(masterKey, l.value_encrypted); } catch { /* ilegível */ }
  }
  const url = (v.WHATSAPP_GATEWAY_URL ?? "").replace(/\/+$/, "");
  const token = v.WHATSAPP_GATEWAY_TOKEN ?? "";
  if (!url || !token) return { ok: false, motivo: "gateway não configurado" };

  try {
    const r = await fetch(`${url}/apagar`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ telefone: telefone.replace(/\D/g, ""), mensagemId: externalId }),
      signal: AbortSignal.timeout(20_000),
    });
    const corpo = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return r.ok && corpo.ok ? { ok: true } : { ok: false, motivo: corpo.error ?? `HTTP ${r.status}` };
  } catch (erro) {
    return { ok: false, motivo: String(erro).slice(0, 120) };
  }
}
