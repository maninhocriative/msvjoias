import { responderAoDonoSePreciso } from "../agentes/conversa-do-dono";
import { vereditoDoRitmo } from "../whatsapp/ritmo-da-fila.js";
import { SQL_CANCELAR_AVISOS_VENCIDOS, VALIDADE_DO_AVISO_MIN } from "../whatsapp/aviso-vencido.js";
import { chaveTelefone } from "../whatsapp/telefone.js";
import { lerMidia } from "../agentes/ler-midia";
import { decifrar } from "../services/secret-crypto";
import { telefoneValido } from "../whatsapp/telefone";
import type { Env } from "../types";
import { urlDaImagem } from "../catalogo/card";
import { responderSePuder } from "../agentes/motor";
import { jsonResponse } from "../http/cors";

/**
 * O lado do CRM na conversa com o gateway.
 *
 * O gateway não tem banco: ele entrega o que chega e pede o que tem para sair.
 * Estas rotas são a única porta dele, e são autenticadas por um token próprio
 * — não pelo login de pessoa. Um vazamento aqui não abre o resto do CRM.
 */

/** Confere o token do gateway, byte a byte. */
async function doGateway(env: Env, request: Request): Promise<boolean> {
  const esperado = await tokenDoGateway(env);
  if (!esperado) return false;
  const cabecalho = request.headers.get("authorization") ?? "";
  if (!cabecalho.toLowerCase().startsWith("bearer ")) return false;
  const recebido = cabecalho.slice(7).trim();
  if (recebido.length !== esperado.length) return false;
  let diferenca = 0;
  for (let i = 0; i < recebido.length; i += 1) {
    diferenca |= recebido.charCodeAt(i) ^ esperado.charCodeAt(i);
  }
  return diferenca === 0;
}

/**
 * O segredo com que o gateway se identifica aqui.
 *
 * A fonte é o card do API Hub (WHATSAPP_BACKUP_SECRET, rotulado "Segredo de
 * ingestão"): é lá que a pessoa vê e troca o valor. O `settings` continua
 * sendo lido como reserva, porque foi onde o valor nasceu antes de o card
 * existir — e trocar a fonte sem reserva derrubaria o recebimento.
 */
async function tokenDoGateway(env: Env): Promise<string | null> {
  const masterKey = (env as unknown as { SECRETS_MASTER_KEY?: string }).SECRETS_MASTER_KEY;
  if (masterKey) {
    const doCard = await env.DB.prepare(
      `SELECT value_encrypted FROM integration_secrets
        WHERE provider = 'whatsapp' AND field_key = 'WHATSAPP_BACKUP_SECRET' LIMIT 1`,
    ).first<{ value_encrypted: string | null }>().catch(() => null);
    if (doCard?.value_encrypted) {
      try { return await decifrar(masterKey, doCard.value_encrypted); } catch { /* cai na reserva */ }
    }
  }

  const linha = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'WHATSAPP_CRM_TOKEN' LIMIT 1",
  ).first<{ value: string }>().catch(() => null);
  return linha?.value ?? null;
}

function recusar(): Response {
  return jsonResponse({ error: "Token do gateway inválido." }, { status: 401 });
}

/* ===================== sessão cifrada ===================== */

/**
 * A cópia da sessão do WhatsApp.
 *
 * Chega já cifrada pelo gateway; o CRM guarda sem saber o conteúdo. Isso é
 * deliberado: se o banco vazar, a sessão não vem junto.
 */
export async function handleSessao(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  if (request.method === "GET") {
    const linha = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'WHATSAPP_SESSION' LIMIT 1",
    ).first<{ value: string }>();
    return jsonResponse({ sessao: linha?.value ?? null });
  }

  if (request.method === "PUT") {
    const corpo = (await request.json().catch(() => ({}))) as { sessao?: string; instancia?: string };
    if (!corpo.sessao) return jsonResponse({ error: "Sessão vazia." }, { status: 400 });
    const agora = new Date().toISOString();

    /* Só UMA instância é dona da sessão.
     *
     * O Render mantém a instância velha no ar enquanto a nova sobe. As duas
     * conectam com as mesmas credenciais, e o WhatsApp derruba uma com 440 —
     * que agenda reconexão, que derruba a outra. Pior: as duas gravam a
     * sessão por cima uma da outra, e a cópia acaba misturando credenciais
     * de dois dispositivos.
     *
     * Quem grava por último assume; as outras recebem `substituida` e
     * param. A primeira a chegar depois de um deploy é a nova, porque a
     * velha só grava quando algo muda. */
    const dona = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'WHATSAPP_SESSION_DONA'",
    ).first<{ value: string }>();

    if (corpo.instancia && dona?.value && dona.value !== corpo.instancia) {
      /* Outra instância é a dona. Não grava, e avisa para esta parar: é o
       * que impede as duas de brigarem pela sessão. */
      return jsonResponse({ ok: false, substituida: true, dona: dona.value }, { status: 409 });
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('WHATSAPP_SESSION', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).bind(corpo.sessao, agora),
      ...(corpo.instancia ? [env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('WHATSAPP_SESSION_DONA', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).bind(corpo.instancia, agora)] : []),
    ]);

    return jsonResponse({ ok: true });
  }

  /* POST /whatsapp/sessao/assumir — a instância nova toma a sessão.
   *
   * Chamado uma vez, quando ela sobe. A partir daí a velha recebe 409 ao
   * tentar gravar e se recolhe. */
  if (request.method === "POST") {
    const corpo = (await request.json().catch(() => ({}))) as { instancia?: string };
    if (!corpo.instancia) return jsonResponse({ error: "Informe a instância." }, { status: 400 });
    await env.DB.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('WHATSAPP_SESSION_DONA', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).bind(corpo.instancia, new Date().toISOString()).run();
    return jsonResponse({ ok: true, dona: corpo.instancia });
  }

  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM settings WHERE key = 'WHATSAPP_SESSION'").run();
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Método não suportado." }, { status: 405 });
}

/* ===================== mensagens que chegam ===================== */

type Entrada = {
  externalId: string;
  telefone: string;
  nome: string | null;
  texto: string | null;
  tipo: string;
  midiaMime: string | null;
  largura?: number | null;
  altura?: number | null;
  segundos?: number | null;
  recebidaEm: string;
  deMim: boolean;
  contaId: string;
};

/**
 * POST /whatsapp/entrada — o gateway entrega o que chegou.
 *
 * Idempotente pelo `externalId`: o gateway pode reentregar depois de uma queda
 * de rede, e reentrega não pode virar mensagem duplicada no chat.
 */
export async function handleEntrada(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const corpo = (await request.json().catch(() => ({}))) as { mensagens?: Entrada[] };
  const mensagens = corpo.mensagens ?? [];
  if (!mensagens.length) return jsonResponse({ ok: true, gravadas: 0 });

  const agora = new Date().toISOString();
  let gravadas = 0;
  const avisos: Array<{ conversaId: string; mensagem: Entrada }> = [];

  for (const m of mensagens) {
    const telefone = String(m.telefone ?? "").replace(/\D/g, "");
    /* Sem identificador, a mensagem não entra.
     *
     * É ele que impede o lote repetido de duplicar — e a entrega do gateway
     * TEM retentativa, então lote repetido é rotina, não hipótese. Era
     * também o único campo sem defesa aqui: um gateway que o omitisse
     * derrubava a rota inteira com erro de tipo do banco, e aí NENHUMA
     * mensagem do lote entrava. */
    if (!m.externalId) {
      console.warn(`[entrada] mensagem sem externalId de ${telefone}; ignorada`);
      continue;
    }

    /* Telefone quebrado nao entra, mesmo vindo do gateway: um gateway
     * desatualizado nao pode criar contato que ninguem consegue atender. */
    if (!telefoneValido(telefone)) {
      if (telefone) console.warn(`[entrada] telefone recusado: ${telefone}`);
      continue;
    }

    const conversaId = await acharOuCriarConversa(env, telefone, m.nome, m.contaId, agora);
    const direcao = m.deMim ? "outbound" : "inbound";

    /**
     * `INSERT OR IGNORE` com índice único, em vez de consultar antes.
     *
     * Consultar e depois inserir deixa uma fresta: entre as duas chamadas cabe
     * outra entrega do mesmo lote — e a entrega do gateway TEM retentativa,
     * então lote repetido não é hipótese, é rotina. O banco recusa sozinho.
     */
    const inserida = await env.DB.prepare(
      `INSERT OR IGNORE INTO messages (id, conversation_id, channel, direction, sender_type, body, message_type,
                             media_mime_type, media_width, media_height, media_seconds,
                             external_message_id, status, channel_account_id, created_at, updated_at)
       VALUES (?, ?, 'whatsapp', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'delivered', ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), conversaId, direcao, m.deMim ? "human" : "customer",
      m.texto ?? null, m.tipo || "text", m.midiaMime ?? null,
      m.largura ?? null, m.altura ?? null, m.segundos ?? null,
      m.externalId, m.contaId ?? null, m.recebidaEm || agora, agora,
    ).run();

    // já existia: nada a atualizar, e nada a avisar
    if (!inserida.meta.changes) continue;

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE conversations
            SET push_name = COALESCE(?, push_name),
                last_message_text = ?, last_message_at = ?,
                last_customer_message_at = CASE WHEN ? = 'inbound' THEN ? ELSE last_customer_message_at END,
                unread_count = CASE WHEN ? = 'inbound' THEN unread_count + 1 ELSE unread_count END,
                updated_at = ?
          WHERE id = ?`,
      ).bind(
        m.nome ?? null,
        m.texto ?? `[${m.tipo}]`, m.recebidaEm || agora,
        direcao, m.recebidaEm || agora, direcao, agora, conversaId,
      ),
    ]);
    gravadas += 1;
    avisos.push({ conversaId, mensagem: m });
  }

  /**
   * Avisa quem está com a conversa aberta.
   *
   * Sem isto a mensagem entra no banco e fica lá: a tela só a mostra no
   * próximo recarregamento. O WebSocket já existia e já conectava — mas
   * ninguém falava com ele por este caminho, então o chat parecia mudo.
   *
   * O aviso é melhor esforço: falhar aqui não pode desfazer a gravação, que
   * é o que realmente importa. Perder o aviso atrasa; perder a mensagem, não.
   */
  /* Quem está com a LISTA aberta, mas noutra conversa, também precisa saber.
   *
   * A sala por conversa só alcança quem está com AQUELA conversa aberta. A
   * mensagem que chega numa conversa fechada não chegava a ninguém, e a
   * lista só descobria na busca periódica — até um minuto depois.
   *
   * Vai sem o texto da mensagem de propósito: todo atendente com o inbox
   * aberto recebe este aviso, e conteúdo de conversa é de quem atende
   * aquela conversa. Aqui só diz que algo mudou; quem abrir, busca. */
  try {
    const inbox = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName("inbox"));
    await inbox.fetch("https://conversation-room.internal/broadcast", {
      method: "POST",
      body: JSON.stringify({
        type: "inbox",
        conversas: [...new Set(avisos.map((a) => a.conversaId))],
      }),
    });
  } catch (erro) {
    console.error("[entrada] aviso do inbox falhou:", String(erro).slice(0, 120));
  }

  for (const aviso of avisos) {
    try {
      const sala = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName(aviso.conversaId));
      await sala.fetch("https://conversation-room.internal/broadcast", {
        method: "POST",
        body: JSON.stringify({
          type: "message",
          conversationId: aviso.conversaId,
          message: {
            direction: aviso.mensagem.deMim ? "outbound" : "inbound",
            body: aviso.mensagem.texto,
            message_type: aviso.mensagem.tipo,
            created_at: aviso.mensagem.recebidaEm,
          },
        }),
      });
    } catch (erro) {
      console.error("[entrada] aviso de tempo real falhou:", String(erro).slice(0, 120));
    }
  }

  /* A supervisora responde ao dono.
   *
   * Só a ele, e só quando ele escreve: é o único número que ela reconhece.
   * Responder com texto montado aqui, sem IA, de propósito — ele escolheu
   * assim para não ter custo por mensagem. */
  await responderAoDonoSePreciso(env, mensagens).catch((erro) => {
    console.error("[dono] falhei ao responder:", String(erro).slice(0, 150));
  });

  /* O agente responde depois de tudo gravado e avisado.
   *
   * Depois, e não antes: a mensagem do cliente precisa estar salva e na
   * tela mesmo que a IA falhe. Uma vez por conversa, não por mensagem --
   * quem manda três mensagens seguidas recebe uma resposta, não três.
   *
   * `responderSePuder` nunca lança: erro aqui faria a entrega da mensagem
   * falhar, e o gateway tentaria de novo, duplicando a conversa. */
  const base = new URL(request.url).origin;
  const conversasComMensagemNova = [...new Set(
    avisos.filter((a) => !a.mensagem.deMim).map((a) => a.conversaId),
  )];

  for (const conversaId of conversasComMensagemNova) {
    const r = await responderSePuder(env, conversaId, base);
    if (!r.respondeu) console.log(`[agente] não respondeu ${conversaId}: ${r.motivo}`);
  }

  return jsonResponse({ ok: true, gravadas, recebidas: mensagens.length });
}

/** Acha a conversa do telefone ou cria uma. Também garante o cadastro do cliente. */
async function acharOuCriarConversa(
  env: Env,
  telefone: string,
  nome: string | null,
  contaId: string,
  agora: string,
): Promise<string> {
  /* Procura pela CHAVE, não pelo texto do telefone.
   *
   * Era aqui que nascia a conversa repetida: a busca comparava o número
   * exato, e no Brasil o nono dígito aparece e some conforme a origem. O
   * WhatsApp mandava 5592984078295, o banco tinha 559284078295, a busca não
   * achava e uma segunda conversa era criada para a mesma pessoa. Foi assim
   * que o dono virou dois contatos e passou a receber aviso sobre si mesmo.
   *
   * `interna = 0` porque a conversa interna dos avisos é separada por
   * construção e divide a mesma chave de propósito. */
  const chave = chaveTelefone(telefone);
  const existente = await env.DB.prepare(
    "SELECT id FROM conversations WHERE phone_key = ? AND channel = 'whatsapp' AND interna = 0 LIMIT 1",
  ).bind(chave).first<{ id: string }>();
  if (existente) return existente.id;

  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO conversations (id, channel, channel_customer_id, customer_name, status, stage,
                                unread_count, channel_account_id, created_at, updated_at)
     VALUES (?, 'whatsapp', ?, ?, 'open', 'novo', 0, ?, ?, ?)`,
  ).bind(id, telefone, nome ?? null, contaId ?? null, agora, agora).run();

  // cliente novo entra na base já na primeira mensagem: depois ninguém volta
  // para cadastrar, e aí a campanha não alcança quem já falou com a loja
  /* Mesma história no cadastro: pela chave, senão o mesmo cliente entra duas
   * vezes na base e a campanha fala com ele em dobro. */
  const cliente = await env.DB.prepare("SELECT id FROM customers WHERE phone_key = ?").bind(chave).first<{ id: string }>();
  if (!cliente) {
    await env.DB.prepare(
      `INSERT INTO customers (id, phone, name, country_code, area_code, source, stage, stage_at,
                              first_seen_at, last_interaction_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'whatsapp', 'novo', ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), telefone, nome ?? null, telefone.slice(0, 2), telefone.slice(2, 4),
      agora, agora, agora, agora, agora,
    ).run();
  } else {
    await env.DB.prepare("UPDATE customers SET last_interaction_at = ?, updated_at = ? WHERE id = ?")
      .bind(agora, agora, cliente.id).run();
  }

  return id;
}

/* ===================== fila de saída ===================== */

/**
 * GET /whatsapp/fila — o gateway pede a próxima mensagem.
 *
 * A reserva é atômica: duas chamadas simultâneas nunca levam a mesma mensagem.
 * Sem isso, um deploy com duas instâncias no ar mandaria tudo em duplicata.
 */
export async function handleFila(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const limite = Math.min(5, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 1)));
  const quando = new Date();
  const agora = quando.toISOString();
  const reserva = crypto.randomUUID();

  /* A TRAVA DE RITMO, no unico funil por onde passa tudo que sai sozinho.
   *
   * O gateway tambem tem a dele, mas vive na memoria do processo: o plano
   * free hiberna a cada 15 minutos sem visita e, a cada reinicio, o contador
   * zerava. O teto de 100 por dia praticamente nao existia.
   *
   * Aqui a conta sai do `sent_at` do banco, que nenhum reinicio apaga. E a
   * janela de horario, que ANTES nao existia na saida -- so dentro do
   * aviso.ts --, passa a valer para campanha, catalogo, rotina e agente.
   * Ver src/whatsapp/ritmo-da-fila.ts. */
  const contas = await env.DB.prepare(
    `SELECT
        COALESCE(SUM(sent_at > ?1), 0) AS na_hora,
        COUNT(*)                       AS no_dia
       FROM outbox_messages
      WHERE status = 'sent' AND channel = 'whatsapp' AND sent_at > ?2`,
  ).bind(
    new Date(quando.getTime() - 3_600_000).toISOString(),
    new Date(quando.getTime() - 86_400_000).toISOString(),
  ).first<{ na_hora: number; no_dia: number }>();

  const ritmo = vereditoDoRitmo(quando, Number(contas?.na_hora ?? 0), Number(contas?.no_dia ?? 0));
  if (!ritmo.pode) {
    /* Nao e erro: a fila ESPERA. Devolver lista vazia faz o gateway tentar de
     * novo no proximo ciclo, sem marcar nada como falha -- mensagem agendada
     * para fora da janela sai quando a janela abrir. */
    return jsonResponse({ mensagens: [], esperando: true, motivo: ritmo.motivo });
  }

  /* Avisos vencidos saem da fila ANTES da reserva.
   *
   * Tem de ser aqui, e não depois: o que a reserva pegar, sai. Foi este o
   * erro de uma trava anterior -- publicada num ponto onde já não barrava
   * nada. */
  const limiteDoAviso = new Date(quando.getTime() - VALIDADE_DO_AVISO_MIN * 60_000).toISOString();
  await env.DB.prepare(SQL_CANCELAR_AVISOS_VENCIDOS).bind(agora, limiteDoAviso).run();

  // marca como 'sending' quem vai sair, identificando a reserva
  await env.DB.prepare(
    `UPDATE outbox_messages
        SET status = 'sending', last_error = ?, updated_at = ?
      WHERE id IN (
        SELECT id FROM outbox_messages
         WHERE status = 'pending' AND channel = 'whatsapp'
           AND (scheduled_for IS NULL OR scheduled_for <= ?)
         ORDER BY scheduled_for ASC, created_at ASC
         LIMIT ?
      )`,
  ).bind(`reserva:${reserva}`, agora, agora, limite).run();

  const { results } = await env.DB.prepare(
    `SELECT id, to_channel_customer_id AS telefone, body AS texto, message_type AS tipo, payload_json
       FROM outbox_messages WHERE last_error = ? AND status = 'sending'`,
  ).bind(`reserva:${reserva}`).all<any>();

  /* A URL da foto nasce AQUI, na hora de entregar ao gateway.
   *
   * Era aqui o furo: o painel grava `imageKey` no payload do card, e esta
   * leitura procurava `mediaUrl` -- um campo que nenhum card tem. O
   * resultado e que todo card de produto saia pelo WhatsApp sem foto, so com
   * a legenda, sem erro em lugar nenhum.
   *
   * Derivar em vez de guardar a URL pronta tambem resolve a troca de foto:
   * um card enfileirado ontem sai hoje com a imagem atual do produto. */
  const base = new URL(request.url).origin;
  const mensagens = await Promise.all((results ?? []).map(async (m: any) => {
    let midiaUrl: string | null = null;
    let sku: string | null = null;
    try {
      const payload = m.payload_json ? JSON.parse(m.payload_json) : {};
      // mediaUrl explicita (anexo que ja veio com endereco) continua valendo
      midiaUrl = payload.mediaUrl ?? urlDaImagem(base, payload.imageKey ?? null);
      sku = payload.sku ?? null;
    } catch {
      midiaUrl = null; // payload torto não pode impedir o texto de sair
    }

    /* Preço e nome saem do catálogo AGORA, não de quando o card foi montado.
     *
     * A legenda era gravada pronta na fila. Um reajuste entre enfileirar e
     * enviar fazia o cliente receber o preço velho — e preço errado dito por
     * escrito no WhatsApp é promessa que a loja vai ter de honrar ou
     * desdizer. Mesmo motivo da foto, que já nasce aqui. */
    let texto = m.texto;
    if (sku) {
      const atual = await precoENomeAtuais(env, sku);
      if (atual) texto = atualizarLegenda(m.texto ?? "", atual.nome, atual.preco);
    }

    return { id: m.id, telefone: m.telefone, texto, tipo: m.tipo, midiaUrl };
  }));

  return jsonResponse({ mensagens });
}

/** POST /whatsapp/fila/:id — o gateway diz se conseguiu enviar. */
export async function handleFilaResultado(env: Env, id: string, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const corpo = (await request.json().catch(() => ({}))) as { ok?: boolean; detalhe?: string | null };
  const agora = new Date().toISOString();

  if (corpo.ok) {
    await env.DB.batch([
      env.DB.prepare("UPDATE outbox_messages SET status = 'sent', sent_at = ?, last_error = NULL, updated_at = ? WHERE id = ?")
        .bind(agora, agora, id),
      // a mensagem que a tela mostra como "enviando" passa a "enviada"
      env.DB.prepare("UPDATE messages SET status = 'sent', updated_at = ? WHERE id = ? OR external_message_id = ?")
        .bind(agora, id, id),
    ]);

    /* Card de catálogo não passa por `messages`: o painel enfileira direto
     * em `outbox_messages`, e a conversa nunca ficava sabendo. O atendente
     * abria o chat e via o cliente respondendo "que pingente bonito" sem ver
     * pingente nenhum — e, pior, o próximo card era montado sem saber o que
     * já tinha sido mostrado.
     *
     * Então, no envio confirmado, se a conversa não tem essa mensagem, ela
     * é criada aqui. `external_message_id` é o id da fila: reentrega do
     * aviso não duplica. */
    await registrarNaConversa(env, id, agora);
    return jsonResponse({ ok: true });
  }

  // 3 tentativas: depois disso o problema não é passageiro
  await env.DB.prepare(
    `UPDATE outbox_messages
        SET attempts = attempts + 1,
            status = CASE WHEN attempts + 1 >= 3 THEN 'failed' ELSE 'pending' END,
            last_error = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(String(corpo.detalhe ?? "falha no envio").slice(0, 300), agora, id).run();

  return jsonResponse({ ok: true, registrado: "falha" });
}


/**
 * POST /whatsapp/recibos — o gateway avisa que a mensagem avançou.
 *
 * É o que faz o relógio virar ✓ e depois ✓✓ na tela. Sem isto a mensagem
 * fica com o relógio para sempre, mesmo já tendo chegado — e quem atende não
 * sabe se o cliente recebeu.
 */
export async function handleRecibos(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const corpo = (await request.json().catch(() => ({}))) as {
    recibos?: Array<{ externalId: string; status: string }>;
  };
  const recibos = corpo.recibos ?? [];
  if (!recibos.length) return jsonResponse({ ok: true, atualizados: 0 });

  const agora = new Date().toISOString();
  const comandos = recibos.map((r) =>
    env.DB.prepare(
      `UPDATE messages SET status = ?, updated_at = ?
        WHERE external_message_id = ?
          AND status IN ('sending', 'sent', 'delivered')
          AND status <> ?`,
    ).bind(r.status, agora, r.externalId, r.status),
  );
  await env.DB.batch(comandos);

  // avisa a tela, senão o tique só muda no próximo recarregamento
  const conversas = await env.DB.prepare(
    `SELECT DISTINCT conversation_id FROM messages
      WHERE external_message_id IN (${recibos.map(() => "?").join(",")})`,
  ).bind(...recibos.map((r) => r.externalId)).all<{ conversation_id: string }>();

  for (const linha of conversas.results ?? []) {
    try {
      const sala = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName(linha.conversation_id));
      await sala.fetch("https://conversation-room.internal/broadcast", {
        method: "POST",
        body: JSON.stringify({ type: "status", conversationId: linha.conversation_id }),
      });
    } catch { /* aviso é melhor esforço */ }
  }

  return jsonResponse({ ok: true, atualizados: recibos.length });
}

/**
 * POST /whatsapp/midia — o gateway entrega o anexo baixado.
 *
 * O arquivo vem cru no corpo; os dados dele, no cabeçalho. Base64 inflaria
 * 33% um vídeo de 15 MB sem necessidade.
 *
 * Guardamos no R2 porque **o WhatsApp apaga o arquivo dele em algumas
 * semanas**. Guardar só o endereço é guardar um link que vai morrer — e aí a
 * foto que o cliente mandou some do histórico.
 */
export async function handleMidiaRecebida(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const externalId = request.headers.get("x-mensagem-id") ?? "";
  const tipo = request.headers.get("x-tipo") ?? "document";
  const nome = decodeURIComponent(request.headers.get("x-nome") ?? "");
  const mime = request.headers.get("content-type") ?? "application/octet-stream";
  if (!externalId) return jsonResponse({ error: "Falta x-mensagem-id." }, { status: 400 });

  const corpo = await request.arrayBuffer();
  if (!corpo.byteLength) return jsonResponse({ error: "Arquivo vazio." }, { status: 400 });
  if (corpo.byteLength > 16 * 1024 * 1024) {
    return jsonResponse({ error: "Arquivo acima de 16 MB." }, { status: 413 });
  }

  const mensagem = await env.DB.prepare(
    "SELECT id, conversation_id FROM messages WHERE external_message_id = ? LIMIT 1",
  ).bind(externalId).first<{ id: string; conversation_id: string }>();
  if (!mensagem) return jsonResponse({ error: "Mensagem não encontrada." }, { status: 404 });

  // por conversa e data: dá para achar o arquivo no bucket sem o banco
  const extensao = extensaoDe(mime, nome);
  const chave = `whatsapp/${mensagem.conversation_id}/${externalId}${extensao}`;

  await env.MEDIA_BUCKET.put(chave, corpo, {
    httpMetadata: {
      contentType: mime,
      // o anexo nunca muda: cache longo poupa leitura do R2 a cada abertura
      cacheControl: "public, max-age=31536000, immutable",
      contentDisposition: nome ? `inline; filename="${nome.replace(/"/g, "")}"` : undefined,
    },
  });

  const agora = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE messages SET media_storage_key = ?, media_mime_type = ?, updated_at = ? WHERE id = ?",
  ).bind(chave, mime, agora, mensagem.id).run();

  /* Ouve o áudio, vê a imagem -- agora, enquanto o arquivo está fresco.
   *
   * Aqui, e não na hora de responder: quando ela for escrever, a transcrição
   * já está pronta e a resposta não espera. E a leitura fica guardada, então
   * o mesmo áudio nunca é transcrito duas vezes.
   *
   * Só com cérebro ligado: sem chave não há com que ouvir, e deixar a
   * mensagem sem leitura é melhor do que travar a entrada. */
  try {
    const cerebro = await env.DB.prepare(
      `SELECT id, ia_modelo, ia_chave_cifrada FROM agents
        WHERE ia_ligada = 1 AND atende_cliente = 0 AND ia_chave_cifrada IS NOT NULL
        ORDER BY created_at LIMIT 1`,
    ).first<{ id: string; ia_modelo: string | null; ia_chave_cifrada: string }>();

    const mestra = (env as any).SECRETS_MASTER_KEY as string | undefined;
    if (cerebro && mestra) {
      const chaveDaIa = await decifrar(mestra, cerebro.ia_chave_cifrada);
      await lerMidia(env, mensagem.id, chaveDaIa, cerebro);
    }
  } catch (erro) {
    /* Mídia ilegível não derruba a entrada de mensagem. */
    console.error("[midia] não consegui ler:", erro);
  }

  // avisa a tela: o balão já está lá, agora ganha a imagem
  try {
    const sala = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName(mensagem.conversation_id));
    await sala.fetch("https://conversation-room.internal/broadcast", {
      method: "POST",
      body: JSON.stringify({ type: "media", conversationId: mensagem.conversation_id }),
    });
  } catch { /* aviso é melhor esforço */ }

  return jsonResponse({ ok: true, chave, bytes: corpo.byteLength });
}

/** Extensão a partir do mime, com o nome original como segunda opção. */
function extensaoDe(mime: string, nome: string): string {
  const porMime: Record<string, string> = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
    "video/mp4": ".mp4", "video/3gpp": ".3gp",
    "audio/ogg": ".ogg", "audio/mpeg": ".mp3", "audio/mp4": ".m4a",
    "application/pdf": ".pdf",
  };
  const limpo = mime.split(";")[0]!.trim();
  if (porMime[limpo]) return porMime[limpo];
  const doNome = nome.match(/(\.[A-Za-z0-9]{1,6})$/)?.[1];
  return doNome ? doNome.toLowerCase() : "";
}


/**
 * Põe na conversa a mensagem que saiu pela fila, quando ela ainda não existe.
 *
 * Silencioso de propósito: o envio já aconteceu, e falhar aqui não pode
 * desfazer isso nem fazer o gateway tentar de novo. O pior caso é o card não
 * aparecer no chat — ruim, mas melhor do que mandar duas vezes.
 */
async function registrarNaConversa(env: Env, outboxId: string, agora: string): Promise<void> {
  try {
    const ja = await env.DB.prepare(
      "SELECT id FROM messages WHERE id = ? OR external_message_id = ?",
    ).bind(outboxId, outboxId).first<{ id: string }>();
    if (ja) return;

    const item = await env.DB.prepare(
      `SELECT conversation_id, channel, message_type, body, payload_json, product_sku
         FROM outbox_messages WHERE id = ?`,
    ).bind(outboxId).first<any>();
    if (!item?.conversation_id) return;

    let imageKey: string | null = null;
    try {
      imageKey = item.payload_json ? (JSON.parse(item.payload_json).imageKey ?? null) : null;
    } catch { imageKey = null; }

    await env.DB.prepare(
      /* `updated_at` é NOT NULL nesta tabela. Faltava, o banco recusava a
       * linha, e o catch abaixo engolia o erro: o card saía no WhatsApp e
       * sumia do chat sem deixar rastro. Erro silencioso é o pior tipo. */
      `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, sender_id,
                             body, message_type, media_storage_key, external_message_id,
                             status, metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, 'outbound', 'system', ?, ?, ?, ?, ?, 'sent', ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), item.conversation_id, item.channel ?? "whatsapp", outboxId,
      item.body ?? null, item.message_type ?? "text", imageKey, outboxId,
      JSON.stringify({ origem: "fila", sku: item.product_sku ?? null }),
      agora, agora,
    ).run();

    await env.DB.prepare(
      `UPDATE conversations
          SET last_message_text = ?, last_message_at = ?, last_agent_message_at = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(
      (item.body ?? "").slice(0, 200), agora, agora, agora, item.conversation_id,
    ).run();
  } catch (erro) {
    console.error("[fila] não consegui pôr a mensagem na conversa:", String(erro).slice(0, 160));
  }
}


/** Nome e preço que o catálogo tem agora para este SKU. */
async function precoENomeAtuais(
  env: Env, sku: string,
): Promise<{ nome: string; preco: string } | null> {
  const p = await env.DB.prepare(
    "SELECT name, price_cents FROM catalog_products WHERE sku = ?",
  ).bind(sku).first<{ name: string; price_cents: number }>();
  if (!p) return null;
  return {
    nome: p.name,
    preco: (Number(p.price_cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
  };
}

/**
 * Troca nome e preço na legenda já montada, deixando o resto intacto.
 *
 * Remontar a legenda inteira aqui significaria repetir a regra de montagem
 * num segundo lugar — e aí as duas versões divergiriam com o tempo. Trocar
 * só as duas linhas que envelhecem mantém uma montagem só.
 */
function atualizarLegenda(legenda: string, nome: string, preco: string): string {
  return legenda
    // "*1. Nome do Produto*" — preserva a numeração do lote
    .replace(/^\*(\d+\.\s*)?[^*]*\*/m, (m) => {
      const num = m.match(/^\*(\d+\.\s*)/)?.[1] ?? "";
      return `*${num}${nome}*`;
    })
    // "💰 R$ 139,00"
    .replace(/💰\s*R\$\s*[\d.,]+/, `💰 ${preco}`);
}

/**
 * POST /whatsapp/presenca — o gateway conta quem está online.
 *
 * Só chega de quem permite ver: a pessoa pode esconder "visto por último"
 * nas configurações de privacidade dela. Quando não chega, a conversa fica
 * sem presença registrada — e a tela precisa dizer "não dá para saber", em
 * vez de inventar uma hora a partir da última mensagem.
 */
export async function handlePresenca(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const corpo = (await request.json().catch(() => ({}))) as { telefone?: string; estado?: string };
  const telefone = String(corpo.telefone ?? "").replace(/\D/g, "");
  const estado = String(corpo.estado ?? "").trim();
  if (!telefone || !estado) return jsonResponse({ error: "telefone e estado" }, { status: 400 });

  /* O Baileys fala "available", "unavailable", "composing", "recording".
   * Guardamos só online/offline: "digitando" já tem o próprio caminho no
   * chat, e misturar os dois faria o visto por último piscar. */
  const online = estado === "available" || estado === "composing" || estado === "recording";
  const agora = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE conversations
        SET presence_status = ?, presence_at = ?, updated_at = ?
      WHERE channel_customer_id = ?`,
  ).bind(online ? "online" : "offline", agora, agora, telefone).run();

  return jsonResponse({ ok: true });
}

/**
 * GET /whatsapp/conversas-ativas — quem o gateway deve acompanhar.
 *
 * Só as conversas recentes: assinar presença de milhares de contatos de uma
 * vez é o tipo de coisa que o WhatsApp lê como comportamento de robô, e o
 * que interessa é quem está conversando agora.
 */
export async function handleConversasAtivas(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  const { results } = await env.DB.prepare(
    `SELECT DISTINCT channel_customer_id AS telefone
       FROM conversations
      WHERE channel_customer_id IS NOT NULL
        AND channel_customer_id != ''
        AND last_message_at >= datetime('now', '-14 days')
      ORDER BY last_message_at DESC
      LIMIT 50`,
  ).all<{ telefone: string }>();

  return jsonResponse({ telefones: (results ?? []).map((r) => r.telefone) });
}

/**
 * POST /whatsapp/conexao — o gateway anota uma mudança de estado da conexão.
 *
 * Chamado a cada subida e a cada queda. É o que permite olhar depois e ver
 * se o número caiu uma vez ou se vem caindo a cada poucos minutos.
 */
/**
 * POST /whatsapp/conexao — o gateway anota uma mudança de estado.
 *
 * ESTAVA ABERTA AO MUNDO: na lista de rotas públicas e sem conferir o
 * token. Qualquer um podia escrever neste diário — que é justamente o
 * registro que eu leio para descobrir por que o número caiu. Sujar ele
 * é sujar a única prova que temos quando algo dá errado.
 */
export async function handleDiarioDeConexao(env: Env, request: Request): Promise<Response> {
  if (!(await doGateway(env, request))) return recusar();

  let corpo: {
    estado?: string;
    codigo?: number | null;
    decisao?: string | null;
    seguidas?: number;
    telefone?: string | null;
    instancia?: string | null;
    detalhe?: string | null;
  };
  try {
    corpo = (await request.json()) as typeof corpo;
  } catch {
    return jsonResponse({ error: "corpo inválido" }, { status: 400 });
  }

  const estado = String(corpo.estado ?? "").trim();
  if (!estado) return jsonResponse({ error: "estado é obrigatório" }, { status: 400 });

  try {
    await env.DB.prepare(
      `INSERT INTO whatsapp_connection_log
         (id, estado, codigo, decisao, seguidas, telefone, instancia, detalhe)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        estado.slice(0, 40),
        typeof corpo.codigo === "number" ? corpo.codigo : null,
        corpo.decisao ? String(corpo.decisao).slice(0, 40) : null,
        typeof corpo.seguidas === "number" ? corpo.seguidas : 0,
        corpo.telefone ? String(corpo.telefone).slice(0, 30) : null,
        corpo.instancia ? String(corpo.instancia).slice(0, 60) : null,
        corpo.detalhe ? String(corpo.detalhe).slice(0, 400) : null,
      )
      .run();
  } catch (erro) {
    console.error("[conexao] não consegui anotar no diário:", erro);
    /* O diário não pode derrubar a conexão: se falhar, o gateway segue. */
    return jsonResponse({ anotado: false }, { status: 200 });
  }

  return jsonResponse({ anotado: true });
}

/**
 * GET /whatsapp/connection/diario — últimas mudanças de estado, para a tela.
 */
export async function handleVerDiario(env: Env, url: URL): Promise<Response> {
  const limite = Math.min(Number(url.searchParams.get("limite") ?? 50) || 50, 200);
  const { results } = await env.DB.prepare(
    `SELECT estado, codigo, decisao, seguidas, telefone, detalhe, created_at
       FROM whatsapp_connection_log
      ORDER BY created_at DESC
      LIMIT ?`,
  )
    .bind(limite)
    .all();

  /* Quantas quedas nas últimas 24h, para a tela dizer se está estável. */
  const resumo = await env.DB.prepare(
    `SELECT COUNT(*) AS quedas
       FROM whatsapp_connection_log
      WHERE estado = 'desconectado'
        AND created_at >= datetime('now', '-1 day')`,
  ).first<{ quedas: number }>();

  return jsonResponse({
    registros: results ?? [],
    quedas24h: resumo?.quedas ?? 0,
  });
}
