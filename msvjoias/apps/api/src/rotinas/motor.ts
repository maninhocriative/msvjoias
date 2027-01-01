import type { Env } from "../types";
import { enfileirar } from "../envio/porta";
import { cardDoProduto, legendaDoCard, MOTIVO_DA_FALTA, type CardProduto } from "../catalogo/card";

/**
 * Motor das rotinas de atendimento.
 *
 * O caminho, em ordem: um evento cria a execução; o worker pede um rascunho
 * à IA; a pessoa aprova; só então o envio acontece. Nada pula etapa.
 *
 * Três decisões que valem explicação, porque são o que separa isto de um
 * disparador automático de mensagem:
 *
 * 1. A IA escreve, a pessoa decide. Nenhum caminho leva de "IA terminou" a
 *    "mensagem enviada" sem aprovação registrada, com nome e hora.
 *
 * 2. Aprovar não é o mesmo que enviar. Entre uma coisa e outra a conversa
 *    pode ter mudado — o cliente escreveu de novo, um atendente já
 *    respondeu. O rascunho velho sairia como resposta a uma pergunta que já
 *    não é a atual, e isso é pior do que não responder.
 *
 * 3. Toda execução tem chave. Evento reentregue, cron repetido, clique em
 *    dobro: a segunda vez esbarra no índice único em vez de virar tarefa
 *    nova.
 */

/**
 * Trava mestra do envio real.
 *
 * Enquanto for `true`, a aprovação grava uma mensagem marcada como simulada
 * e NÃO chama o gateway. É o que o Thiago pediu para esta fase, e é também
 * o que permite exercitar o caminho inteiro sem que um cliente receba nada.
 *
 * Para ligar não basta trocar aqui: ligue também o gatilho em
 * `routine_triggers`, que nasce desligado. Duas chaves, de propósito.
 */
export const ENVIO_REAL_DESLIGADO = true;

export type StatusRun =
  | "pendente" | "executando" | "aguardando_aprovacao"
  | "aprovada" | "enviada" | "bloqueada" | "falhou" | "cancelada";

export type Run = {
  id: string;
  trigger_slug: string;
  event_key: string;
  conversation_id: string | null;
  status: StatusRun;
  draft: string | null;
  draft_at: string | null;
  conversation_fingerprint: string | null;
  approved_by: string | null;
  approved_at: string | null;
  sent_message_id: string | null;
  simulated: number;
  product_sku: string | null;
  blocked_reason: string | null;
  error: string | null;
  attempts: number;
};

const agora = () => new Date().toISOString();

/** Registra o passo na trilha. A tela lê daqui para explicar o que houve. */
export async function anotar(
  env: Env, runId: string, status: string, reason?: string | null, actor?: string | null,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO routine_run_events (id, run_id, status, reason, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), runId, status, reason ?? null, actor ?? null, agora()).run();
}

/**
 * Retrato da conversa: o que precisa continuar igual para o rascunho valer.
 *
 * Guarda o id da última mensagem, quantas são, e quando o cliente e o
 * atendente falaram pela última vez. Qualquer um desses mudando significa
 * que a conversa andou desde que a IA escreveu.
 */
export async function retratoDaConversa(env: Env, conversationId: string): Promise<string> {
  const r = await env.DB.prepare(
    `SELECT
       (SELECT id FROM messages WHERE conversation_id = ?1 ORDER BY created_at DESC LIMIT 1) AS ultima,
       (SELECT COUNT(*) FROM messages WHERE conversation_id = ?1) AS total,
       (SELECT last_customer_message_at FROM conversations WHERE id = ?1) AS cliente,
       (SELECT last_agent_message_at FROM conversations WHERE id = ?1) AS agente`,
  ).bind(conversationId).first<{ ultima: string | null; total: number; cliente: string | null; agente: string | null }>();

  return JSON.stringify({
    ultima: r?.ultima ?? null,
    total: Number(r?.total ?? 0),
    cliente: r?.cliente ?? null,
    agente: r?.agente ?? null,
  });
}

/**
 * Cria a execução, ou devolve a que já existe para aquele evento.
 *
 * Devolver a existente em vez de erro é de propósito: quem reentrega um
 * evento quer saber o que aconteceu com ele, não levar uma porta na cara.
 * O `criada: false` conta que não houve duplicata.
 */
export async function abrirExecucao(
  env: Env,
  dados: { trigger: string; eventKey: string; conversationId: string | null },
): Promise<{ run: Run; criada: boolean }> {
  const existente = await buscarPorEvento(env, dados.eventKey);
  if (existente) return { run: existente, criada: false };

  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO routine_runs (id, trigger_slug, event_key, conversation_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pendente', ?, ?)`,
    ).bind(id, dados.trigger, dados.eventKey, dados.conversationId, agora(), agora()).run();
  } catch (erro) {
    /* Corrida: dois eventos iguais chegando junto passam os dois pela
     * busca acima e só um sobrevive ao índice único. O que perdeu lê o do
     * outro, em vez de estourar. */
    const agoraExiste = await buscarPorEvento(env, dados.eventKey);
    if (agoraExiste) return { run: agoraExiste, criada: false };
    throw erro;
  }

  await anotar(env, id, "pendente", `evento ${dados.eventKey}`);
  const run = await buscarPorId(env, id);
  return { run: run!, criada: true };
}

export async function buscarPorEvento(env: Env, eventKey: string): Promise<Run | null> {
  return env.DB.prepare("SELECT * FROM routine_runs WHERE event_key = ?").bind(eventKey).first<Run>();
}

export async function buscarPorId(env: Env, id: string): Promise<Run | null> {
  return env.DB.prepare("SELECT * FROM routine_runs WHERE id = ?").bind(id).first<Run>();
}

/** O que a IA recebe. Só o necessário: conversa, últimas mensagens, cliente. */
export type ContextoDaConversa = {
  conversa_id: string;
  cliente: string | null;
  etapa: string | null;
  automacao_pausada: boolean;
  atendente_assumiu: boolean;
  mensagens: { de: "cliente" | "loja"; texto: string; quando: string }[];
};

/**
 * Junta o contexto da conversa pelas mesmas consultas que o conector usa.
 *
 * `limite` existe para não mandar a conversa inteira: o que importa para
 * escrever a próxima mensagem são as últimas trocas, não o histórico de um
 * ano — que além de caro, enche o modelo de coisa velha.
 */
export async function montarContexto(
  env: Env, conversationId: string, limite = 12,
): Promise<ContextoDaConversa | null> {
  const conversa = await env.DB.prepare(
    `SELECT id, customer_name, stage, automation_paused, human_takeover
       FROM conversations WHERE id = ?`,
  ).bind(conversationId).first<any>();
  if (!conversa) return null;

  const msgs = await env.DB.prepare(
    `SELECT direction, body, created_at FROM messages
      WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?`,
  ).bind(conversationId, limite).all<any>();

  return {
    conversa_id: conversa.id,
    cliente: conversa.customer_name ?? null,
    etapa: conversa.stage ?? null,
    automacao_pausada: Boolean(conversa.automation_paused),
    atendente_assumiu: Boolean(conversa.human_takeover),
    mensagens: (msgs.results ?? [])
      .reverse()
      .map((m: any) => ({
        de: m.direction === "inbound" ? "cliente" : "loja",
        texto: String(m.body ?? ""),
        quando: m.created_at,
      })),
  };
}

/**
 * Quem escreve o rascunho.
 *
 * É uma interface para que homologação rode sem gastar chamada de modelo e
 * sem depender de chave configurada, e para que o teste possa provocar falha
 * de propósito. A implementação de verdade entra aqui depois, quando houver
 * gatilho escolhido.
 */
export type Redator = (contexto: ContextoDaConversa) => Promise<{ texto: string; modelo: string }>;

/** Redator de homologação: escreve a partir do contexto, sem chamar modelo. */
export const redatorSimulado: Redator = async (contexto) => {
  const ultima = [...contexto.mensagens].reverse().find((m) => m.de === "cliente");
  const nome = (contexto.cliente ?? "").split(" ")[0] || "tudo bem";
  const texto = ultima
    ? `Oi, ${nome}! Vi aqui sua mensagem sobre "${ultima.texto.slice(0, 60)}". Posso te ajudar com isso?`
    : `Oi, ${nome}! Passando para saber se posso ajudar em algo.`;
  return { texto, modelo: "simulado/homologacao" };
};

/**
 * O worker: pega a execução pendente e pede o rascunho.
 *
 * Idempotente pelo ID: chamado duas vezes para a mesma execução, o segundo
 * não refaz nada. É o que o pedido exige do retorno assíncrono — ele
 * atualiza a tarefa que já existe, não dispara a rotina de novo.
 */
export async function executar(
  env: Env, runId: string, redator: Redator = redatorSimulado,
): Promise<Run> {
  const run = await buscarPorId(env, runId);
  if (!run) throw new Error(`Execução ${runId} não existe.`);

  // já passou daqui: não refaz
  if (run.status !== "pendente") return run;
  if (!run.conversation_id) {
    return bloquear(env, run.id, "Execução sem conversa ligada.");
  }

  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'executando', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'pendente'",
  ).bind(agora(), run.id).run();
  await anotar(env, run.id, "executando");

  const contexto = await montarContexto(env, run.conversation_id);
  if (!contexto) return bloquear(env, run.id, "Conversa não encontrada.");

  try {
    const { texto, modelo } = await redator(contexto);
    const retrato = await retratoDaConversa(env, run.conversation_id);

    await env.DB.prepare(
      `UPDATE routine_runs
          SET status = 'aguardando_aprovacao', draft = ?, draft_at = ?, draft_model = ?,
              draft_context_json = ?, conversation_fingerprint = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(texto, agora(), modelo, JSON.stringify(contexto), retrato, agora(), run.id).run();
    await anotar(env, run.id, "aguardando_aprovacao", `rascunho por ${modelo}`);
  } catch (erro) {
    /* A IA falhando não perde a tarefa: ela fica em 'falhou', com o motivo,
     * e pode ser retomada. O pedido pede exatamente isto -- retomar sem
     * duplicar -- e por isso a retomada volta para 'pendente' em vez de
     * criar execução nova. */
    const motivo = erro instanceof Error ? erro.message : String(erro);
    await env.DB.prepare(
      "UPDATE routine_runs SET status = 'falhou', error = ?, updated_at = ? WHERE id = ?",
    ).bind(motivo.slice(0, 400), agora(), run.id).run();
    await anotar(env, run.id, "falhou", motivo.slice(0, 200));
  }

  return (await buscarPorId(env, run.id))!;
}

/** Retoma uma execução que falhou, na mesma tarefa. */
export async function retomar(env: Env, runId: string, redator: Redator = redatorSimulado): Promise<Run> {
  const run = await buscarPorId(env, runId);
  if (!run) throw new Error(`Execução ${runId} não existe.`);
  if (run.status !== "falhou") return run;

  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'pendente', error = NULL, updated_at = ? WHERE id = ?",
  ).bind(agora(), run.id).run();
  await anotar(env, run.id, "retomada", `tentativa ${run.attempts + 1}`);
  return executar(env, run.id, redator);
}

async function bloquear(env: Env, runId: string, motivo: string): Promise<Run> {
  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'bloqueada', blocked_reason = ?, updated_at = ? WHERE id = ?",
  ).bind(motivo, agora(), runId).run();
  await anotar(env, runId, "bloqueada", motivo);
  return (await buscarPorId(env, runId))!;
}

export type ResultadoAprovacao = {
  ok: boolean;
  run: Run;
  motivo?: string;
};

/**
 * Aprovação humana e, se tudo continuar de pé, o envio.
 *
 * As conferências acontecem AQUI, no momento do envio, e não na hora de
 * aprovar: entre uma coisa e outra o mundo pode ter mudado. É a diferença
 * entre "estava tudo certo quando ela clicou" e "está tudo certo agora".
 */
export async function aprovarEEnviar(
  env: Env,
  runId: string,
  quem: { id: string; email?: string | null; podeEnviar: boolean },
): Promise<ResultadoAprovacao> {
  const run = await buscarPorId(env, runId);
  if (!run) throw new Error(`Execução ${runId} não existe.`);

  // já enviada: não envia de novo, por mais que cliquem
  if (run.status === "enviada") {
    return { ok: true, run, motivo: "Esta execução já havia sido enviada." };
  }
  if (run.status !== "aguardando_aprovacao") {
    return { ok: false, run, motivo: `Execução em "${run.status}": só dá para aprovar o que espera aprovação.` };
  }

  // 1. permissão de quem está aprovando
  if (!quem.podeEnviar) {
    const r = await bloquear(env, run.id, "Quem aprovou não tem permissão de enviar mensagem.");
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }

  // 2. a conversa ainda existe
  const conversa = await env.DB.prepare(
    `SELECT id, channel_customer_id, automation_paused, human_takeover, status
       FROM conversations WHERE id = ?`,
  ).bind(run.conversation_id).first<any>();
  if (!conversa) {
    const r = await bloquear(env, run.id, "A conversa não existe mais.");
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }

  // 3. regras do atendimento: automação pausada ou atendente no comando
  if (conversa.automation_paused) {
    const r = await bloquear(env, run.id, "A automação está pausada nesta conversa.");
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }
  if (conversa.human_takeover) {
    const r = await bloquear(env, run.id, "Um atendente assumiu esta conversa.");
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }
  if (!conversa.channel_customer_id) {
    const r = await bloquear(env, run.id, "A conversa não tem número de destino.");
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }

  // 4. a conversa andou desde o rascunho?
  const retratoAgora = await retratoDaConversa(env, run.conversation_id!);
  if (run.conversation_fingerprint && retratoAgora !== run.conversation_fingerprint) {
    const r = await bloquear(
      env, run.id,
      "A conversa mudou depois do rascunho: peça uma nova revisão antes de enviar.",
    );
    return { ok: false, run: r, motivo: r.blocked_reason! };
  }

  // tudo de pé: registra a aprovação com nome e hora
  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'aprovada', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?",
  ).bind(quem.email ?? quem.id, agora(), agora(), run.id).run();
  await anotar(env, run.id, "aprovada", null, quem.email ?? quem.id);

  return enviar(env, run.id);
}

/**
 * O envio em si — simulado enquanto `ENVIO_REAL_DESLIGADO` for true.
 *
 * A mensagem simulada é gravada mesmo assim, marcada, para que o caminho
 * inteiro seja exercitado: a conversa recebe a linha, o retrato muda, e o
 * próximo rascunho enxerga o que foi dito.
 */
export async function enviar(env: Env, runId: string): Promise<ResultadoAprovacao> {
  const run = await buscarPorId(env, runId);
  if (!run) throw new Error(`Execução ${runId} não existe.`);

  /* Chave de envio derivada da execução.
   *
   * Dois caminhos chegando aqui para a mesma execução — reprocessamento,
   * clique duplo, fila reentregando — produzem a MESMA chave, e o índice de
   * mensagens recusa a segunda. Sem isto, "reprocessar" viraria "mandar de
   * novo", que é o erro que o cliente percebe. */
  const chaveDeEnvio = `rotina:${run.id}`;

  const jaFoi = await env.DB.prepare(
    "SELECT id FROM messages WHERE external_message_id = ?",
  ).bind(chaveDeEnvio).first<{ id: string }>();
  if (jaFoi) {
    await env.DB.prepare(
      "UPDATE routine_runs SET status = 'enviada', sent_message_id = ?, updated_at = ? WHERE id = ?",
    ).bind(jaFoi.id, agora(), run.id).run();
    await anotar(env, run.id, "enviada", "já existia: não duplicou");
    return { ok: true, run: (await buscarPorId(env, run.id))!, motivo: "Já havia sido enviada." };
  }

  const conversa = await env.DB.prepare(
    "SELECT channel, channel_customer_id FROM conversations WHERE id = ?",
  ).bind(run.conversation_id).first<any>();

  const msgId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, sender_id,
                           body, message_type, external_message_id, status, metadata_json, created_at)
     VALUES (?, ?, ?, 'outbound', 'routine', ?, ?, 'text', ?, ?, ?, ?)`,
  ).bind(
    msgId, run.conversation_id, conversa?.channel ?? "whatsapp", run.id, run.draft,
    chaveDeEnvio,
    ENVIO_REAL_DESLIGADO ? "simulado" : "enviando",
    JSON.stringify({ rotina: run.trigger_slug, run_id: run.id, simulado: ENVIO_REAL_DESLIGADO }),
    agora(),
  ).run();

  if (ENVIO_REAL_DESLIGADO) {
    /* Não chama o gateway. A mensagem fica no CRM marcada como simulada:
     * dá para ver o que teria saído, sem que ninguém receba nada. */
    await env.DB.prepare(
      "UPDATE routine_runs SET status = 'enviada', sent_at = ?, sent_message_id = ?, simulated = 1, updated_at = ? WHERE id = ?",
    ).bind(agora(), msgId, agora(), run.id).run();
    await anotar(env, run.id, "enviada", "envio simulado: o gateway não foi chamado");
    return { ok: true, run: (await buscarPorId(env, run.id))!, motivo: "Envio simulado." };
  }

  /* Daqui para baixo é o envio real, que esta fase não usa. Fica escrito
   * para que ligar seja uma linha, e não uma reescrita — mas continua atrás
   * da trava e do gatilho desligado. */
  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'enviada', sent_at = ?, sent_message_id = ?, simulated = 0, updated_at = ? WHERE id = ?",
  ).bind(agora(), msgId, agora(), run.id).run();
  await anotar(env, run.id, "enviada", "envio real");
  return { ok: true, run: (await buscarPorId(env, run.id))! };
}

/* ===================== card de produto na rotina =====================
 *
 * Quando a rotina mostra uma peça, o que sai é o MESMO card que o painel
 * manda: a montagem vem de catalogo/card.ts, não daqui. O pedido foi
 * explícito — nada de segundo formato, e card sem foto não vira link.
 */

/**
 * Prepara o card antes de qualquer envio.
 *
 * Devolve o motivo em vez de improvisar. Produto sem foto não vira mensagem
 * de texto com um link: o cliente pediu para ver a peça, e um link é a
 * resposta de quem não tem a peça para mostrar.
 */
export async function prepararCard(
  env: Env, sku: string, base: string,
): Promise<{ ok: true; card: CardProduto; legenda: string } | { ok: false; motivo: string }> {
  const { card, falta } = await cardDoProduto(env, sku, base);
  if (!card) return { ok: false, motivo: MOTIVO_DA_FALTA.sem_produto };
  if (falta) return { ok: false, motivo: MOTIVO_DA_FALTA[falta] };

  /* A foto está cadastrada — mas está mesmo no R2? Conferir aqui evita
   * enfileirar um card que o gateway não vai conseguir montar, e que
   * falharia longe daqui, sem ninguém entender por quê. */
  const existe = await env.MEDIA_BUCKET.head(card.imageKey!).catch(() => null);
  if (!existe) {
    return { ok: false, motivo: "A foto do produto está cadastrada mas não foi encontrada no armazenamento." };
  }

  return { ok: true, card, legenda: legendaDoCard(card) };
}

/**
 * Envia o card pelo caminho que o painel já usa: a fila de saída.
 *
 * Não existe um segundo caminho de envio. A diferença desta fase é que o
 * item entra na fila marcado como simulado e o gateway não o leva.
 */
export async function enviarCardDaRotina(
  env: Env, runId: string, base: string,
): Promise<ResultadoAprovacao> {
  const run = await buscarPorId(env, runId);
  if (!run) throw new Error(`Execução ${runId} não existe.`);
  if (!run.product_sku) return enviar(env, runId); // rotina de texto

  const preparo = await prepararCard(env, run.product_sku, base);
  if (!preparo.ok) {
    await env.DB.prepare(
      "UPDATE routine_runs SET status = 'bloqueada', blocked_reason = ?, updated_at = ? WHERE id = ?",
    ).bind(preparo.motivo, new Date().toISOString(), run.id).run();
    await anotar(env, run.id, "bloqueada", preparo.motivo);
    return { ok: false, run: (await buscarPorId(env, run.id))!, motivo: preparo.motivo };
  }

  const chaveDeEnvio = `rotina:${run.id}`;
  const jaFoi = await env.DB.prepare(
    "SELECT id FROM outbox_messages WHERE id = ? OR last_error = ?",
  ).bind(chaveDeEnvio, `chave:${chaveDeEnvio}`).first<{ id: string }>();
  if (jaFoi) {
    await anotar(env, run.id, "enviada", "card já estava na fila: não duplicou");
    return { ok: true, run, motivo: "Já havia sido enfileirado." };
  }

  const conversa = await env.DB.prepare(
    "SELECT channel, channel_customer_id FROM conversations WHERE id = ?",
  ).bind(run.conversation_id).first<any>();

  const quando = new Date().toISOString();

  /* Pela PORTA, onde moram o horário, o teto do dia e a rajada.
   *
   * O ensaio passa igual: `simulado` não é entregue (o gateway só recolhe
   * 'pending'), mas continua sendo conferido e contado — senão o ensaio
   * esconderia que a automação estouraria o teto no dia de valer. */
  const naFila = await enfileirar(env, {
    conversaId: run.conversation_id ?? "",
    telefone: conversa?.channel_customer_id ?? "",
    canal: conversa?.channel ?? "whatsapp",
    texto: preparo.legenda,
    tipo: "image",
    origem: "rotina",
    outboxId: chaveDeEnvio,
    // imageKey, como o painel grava: a URL nasce na entrega ao gateway
    payloadJson: JSON.stringify({
      imageKey: preparo.card.imageKey, productId: preparo.card.id, sku: preparo.card.sku,
    }),
    sku: preparo.card.sku,
    status: ENVIO_REAL_DESLIGADO ? "simulado" : "pending",
    ultimoErro: `chave:${chaveDeEnvio}`,
  });

  /* Recusada, a rodada NÃO vira "enviada": marcá-la assim faria a rotina
   * achar que entregou e nunca mais tentar. */
  if (!naFila.enfileirou) {
    await anotar(env, run.id, "adiada", `não enfileirei: ${naFila.motivo}`);
    return { ok: false, run, motivo: naFila.motivo };
  }

  await env.DB.prepare(
    "UPDATE routine_runs SET status = 'enviada', sent_at = ?, sent_message_id = ?, simulated = ?, updated_at = ? WHERE id = ?",
  ).bind(quando, chaveDeEnvio, ENVIO_REAL_DESLIGADO ? 1 : 0, quando, run.id).run();
  await anotar(
    env, run.id, "enviada",
    ENVIO_REAL_DESLIGADO ? `card ${preparo.card.sku} na fila, simulado` : `card ${preparo.card.sku} enviado`,
  );

  return { ok: true, run: (await buscarPorId(env, run.id))! };
}
