/**
 * A única porta para a fila de envio.
 *
 * Antes havia OITO lugares inserindo direto em `outbox_messages`, cada um
 * com as travas que seu autor lembrou de pôr: um tinha janela de horário,
 * outro tinha teto, a maioria não tinha nada. Foi por um desses buracos que
 * saíram dez avisos automáticos madrugada adentro em 29/12/2026 e a Meta
 * restringiu o número da loja.
 *
 * Travar os oito seria remendo: não protege o nono caminho que alguém criar
 * amanhã. Aqui a regra mora num lugar só, e um teste garante que ninguém
 * mais escreve na fila por fora.
 *
 * O que NÃO passa por aqui: o que uma pessoa digitou na tela. Atendente
 * respondendo cliente não é automação, e atrasar isso seria estragar o
 * atendimento para resolver um problema que ele não tem.
 */
import type { Env } from "../types";
import { mesmoAssunto } from "../seguranca/sinais";

/** De onde veio o pedido. Aparece no registro e ajuda a achar o culpado. */
export type Origem =
  | "agente"        // um agente de IA respondendo cliente
  | "aviso"         // a supervisora avisando o dono
  | "campanha"      // disparo de campanha
  | "rotina"        // automação do sistema
  | "comando"       // resposta a um comando do dono
  | "pessoa";       // alguém digitou na tela

export type Pedido = {
  conversaId: string;
  telefone: string;
  texto: string;
  origem: Origem;
  tipo?: string;
  payloadJson?: string | null;
  /** Já sai com este id, quando quem chamou precisa saber qual é antes. */
  outboxId?: string;
  /**
   * Os pedaços de UMA resposta carregam o mesmo bloco.
   *
   * Sem isto, o fracionamento de 31/12 multiplicava linhas na fila e a
   * trava de rajada entendia disparo -- foi o que desconectou o número.
   */
  bloco?: string | null;
  /** A conversa é a interna, dele com a agente? */
  interna?: boolean;
  /**
   * Quando esta mensagem deve sair. Vazio é agora.
   *
   * É o que dá ritmo aos pedaços de uma resposta: cada um com o seu horário,
   * e o gateway mostra "digitando" no intervalo. Sem isto, os quatro pedaços
   * saem no mesmo instante -- que é o oposto de parecer gente.
   */
  quando?: Date | null;
  /** A conta do canal, quando a conversa tem uma. */
  contaDoCanal?: string | null;
  /** O canal, quando não é whatsapp. */
  canal?: string | null;
  /** Card de catálogo: o produto e o lugar dele no lote. */
  sku?: string | null;
  lote?: string | null;
  posicaoNoLote?: number | null;
  /**
   * Para o ensaio das rotinas: "simulado" não é entregue.
   *
   * O gateway só recolhe 'pending'. É assim que o envio real fica
   * desligado sem um `if` no caminho de entrega -- e, passando pela
   * porta, o ensaio ainda assim é conferido e contado.
   */
  status?: "pending" | "simulado";
  /** Usado pelas rotinas como chave de idempotência. */
  ultimoErro?: string | null;
};

export type Resultado =
  | { enfileirou: true; outboxId: string }
  | { enfileirou: false; motivo: string };

/* ---------------- as travas, num lugar só ---------------- */

/** Janela em que uma automação pode escrever, em Manaus. */
const HORA_INICIO = 8;
const HORA_FIM = 21;
const MANAUS_UTC = -4;

/** Teto de automáticas por dia, somando todas as origens. */
const TETO_DIARIO = 80;

/** Mais que isto em dez minutos é rajada. */
const RAJADA_EM_10_MIN = 5;

/** Quantas vezes o mesmo assunto pode ir para o mesmo contato por dia. */
const REPETICOES_POR_DIA = 2;

/**
 * Quantas RESPOSTAS seguidas ela manda ao dono sem ele responder.
 *
 * O medo dele, dito com todas as letras: com mais independência, o que
 * impede ela de falar sozinha comigo? Isto. Mandou e ele não respondeu, ela
 * para -- e quem conta são blocos, não pedaços.
 *
 * Vale para a conversa interna, que NÃO tem os outros tetos: ali o risco não
 * é banimento da Meta, é ela falar no vazio.
 */
const SEGUIDAS_SEM_RESPOSTA = 3;

/** O que uma pessoa digitou não espera horário nem teto. */
const AUTOMATICAS: Origem[] = ["agente", "aviso", "campanha", "rotina"];

function ehAutomatica(origem: Origem): boolean {
  return AUTOMATICAS.includes(origem);
}

function horaEmManaus(d: Date): number {
  return new Date(d.getTime() + MANAUS_UTC * 3_600_000).getUTCHours();
}

/**
 * Põe na fila, se puder.
 *
 * Devolve o motivo quando recusa, porque "não saiu" sem explicação é
 * indistinguível de defeito — e foi assim que ninguém percebeu o que estava
 * acontecendo durante a noite inteira.
 */
/**
 * As travas, sem gravar nada.
 *
 * Separada de `enfileirar` porque metade dos caminhos grava dentro de um
 * `batch` junto de outras linhas -- a campanha marca o alvo, o catálogo
 * grava o lote, a tela grava a mensagem. Tirar o INSERT de dentro do batch
 * quebraria a atomicidade: sobraria mensagem na fila sem o alvo marcado.
 *
 * Então: confere aqui (que é `await`), monta o comando, e o chamador põe
 * no batch dele.
 */
export async function conferir(
  env: Env, pedido: Pedido, agora = new Date(),
): Promise<string | null> {
  const texto = (pedido.texto ?? "").trim();
  if (!texto && !pedido.payloadJson) return "mensagem vazia";

  /* A conversa dele com a agente segue outra regra.
   *
   * As travas de horário, teto e rajada existem contra BANIMENTO, e
   * banimento vem de mandar em rajada para desconhecido. Ele é contato
   * salvo, que responde; conversar com ele de madrugada não é o padrão que a
   * Meta pune. Aplicar aquelas travas aqui foi o que cortou a conversa dos
   * dois e desconectou o número.
   *
   * O risco dele é outro -- ela falar sozinha -- e tem trava própria. */
  if (pedido.interna) return conferirInterna(env, pedido, agora);
  if (ehAutomatica(pedido.origem)) return conferirAutomatica(env, pedido, texto, agora);
  return null;
}

/**
 * O comando de gravar, pronto para um `batch`. NÃO confere nada.
 *
 * Quem chama isto DEVE ter chamado `conferir` antes. O teste que varre a
 * árvore garante que ninguém escreve na fila sem passar por aqui; este
 * comentário é o lembrete de que passar por aqui não basta.
 */
export function comandoDeEnfileirar(
  env: Env, pedido: Pedido, agora = new Date(),
): { comando: D1PreparedStatement; outboxId: string } {
  const id = pedido.outboxId ?? crypto.randomUUID();
  const iso = agora.toISOString();
  /* A hora de sair pode ser no futuro; a de criação é sempre agora. */
  const sai = (pedido.quando ?? agora).toISOString();
  const texto = (pedido.texto ?? "").trim();

  const comando = env.DB.prepare(
    `INSERT INTO outbox_messages
       (id, conversation_id, channel, to_channel_customer_id, channel_account_id,
        message_type, body, payload_json, origem, bloco, status, attempts,
        scheduled_for, created_at, updated_at, product_sku, card_batch_id,
        card_position, last_error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, pedido.conversaId, pedido.canal ?? "whatsapp", pedido.telefone,
    pedido.contaDoCanal ?? null, pedido.tipo ?? "text",
    texto || null, pedido.payloadJson ?? null, pedido.origem,
    pedido.bloco ?? null, pedido.status ?? "pending", sai, iso, iso,
    pedido.sku ?? null, pedido.lote ?? null,
    pedido.posicaoNoLote ?? null, pedido.ultimoErro ?? null,
  );

  return { comando, outboxId: id };
}

/**
 * Põe na fila, se puder.
 *
 * Devolve o motivo quando recusa, porque "não saiu" sem explicação é
 * indistinguível de defeito — e foi assim que ninguém percebeu o que estava
 * acontecendo durante a noite inteira.
 */
export async function enfileirar(
  env: Env, pedido: Pedido, agora = new Date(),
): Promise<Resultado> {
  const recusa = await conferir(env, pedido, agora);
  if (recusa) return { enfileirou: false, motivo: recusa };

  const { comando, outboxId } = comandoDeEnfileirar(env, pedido, agora);
  await comando.run();
  return { enfileirou: true, outboxId };
}
/** As conferências que só valem para mensagem automática. */
async function conferirAutomatica(
  env: Env, pedido: Pedido, texto: string, agora: Date,
): Promise<string | null> {
  /* Horário. Mensagem automática de madrugada é o retrato do que a Meta
   * procura, e nenhum atendimento de loja acontece às 3h. */
  const hora = horaEmManaus(agora);
  if (hora < HORA_INICIO || hora >= HORA_FIM) {
    return `fora do horário (${HORA_INICIO}h às ${HORA_FIM}h em Manaus)`;
  }

  const diaAtras = new Date(agora.getTime() - 24 * 60 * 60_000).toISOString();
  const dezMinutos = new Date(agora.getTime() - 10 * 60_000).toISOString();

  /* Rajada, somando TODAS as origens: o WhatsApp vê o número, não sabe qual
   * parte do nosso código mandou.
   *
   * Conta BLOCO, não pedaço. Uma resposta fracionada em quatro é uma
   * mensagem, não quatro -- contar pedaço foi o que desconectou o número em
   * 31/12, quando o fracionamento e esta trava se encontraram. */
  const naRajada = await env.DB.prepare(
    `SELECT COUNT(DISTINCT COALESCE(bloco, id)) AS n FROM outbox_messages
      WHERE created_at >= ? AND COALESCE(origem,'') != 'pessoa'`,
  ).bind(dezMinutos).first<{ n: number }>();

  if (Number(naRajada?.n ?? 0) >= RAJADA_EM_10_MIN) {
    return `rajada: já saíram ${naRajada!.n} automáticas em 10 minutos`;
  }

  /* Teto do dia. */
  const noDia = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM outbox_messages
      WHERE created_at >= ? AND COALESCE(origem,'') != 'pessoa'`,
  ).bind(diaAtras).first<{ n: number }>();

  if (Number(noDia?.n ?? 0) >= TETO_DIARIO) {
    return `teto do dia atingido (${noDia!.n} automáticas em 24h)`;
  }

  /* Repetição para o MESMO contato. Insistir com quem não respondeu é o que
   * faz a pessoa denunciar o número. */
  const { results: jaFoi } = await env.DB.prepare(
    `SELECT body FROM outbox_messages
      WHERE to_channel_customer_id = ?
        AND created_at >= ?
        AND COALESCE(origem,'') != 'pessoa'
        AND body IS NOT NULL`,
  ).bind(pedido.telefone, diaAtras).all<{ body: string }>();

  const iguais = (jaFoi ?? []).filter((m) => mesmoAssunto(m.body, texto)).length;
  if (iguais >= REPETICOES_POR_DIA) {
    return `já mandei isto ${iguais} vezes para este contato hoje`;
  }

  return null;
}


/**
 * A trava da conversa dele com a agente: ela não fala no vazio.
 *
 * Conta BLOCOS dela desde a última mensagem dele. Três blocos sem resposta e
 * ela para — o que vier depois espera ele voltar.
 *
 * É a resposta ao medo que ele me disse: *"com mais independência, o que
 * impede ela de disparar para mim?"*. Isto impede, e sem custar o
 * pareamento, que é o que a trava de banimento custava.
 */
async function conferirInterna(
  env: Env, pedido: Pedido, agora: Date,
): Promise<string | null> {
  /* O que uma pessoa digitou na tela nunca é barrado. */
  if (pedido.origem === "pessoa") return null;

  const ultimaDele = await env.DB.prepare(
    `SELECT created_at FROM messages
      WHERE conversation_id = ? AND direction = 'inbound'
      ORDER BY created_at DESC LIMIT 1`,
  ).bind(pedido.conversaId).first<{ created_at: string }>().catch(() => null);

  /* Sem mensagem dele nenhuma, não há conversa para continuar. */
  const desde = ultimaDele?.created_at ?? new Date(agora.getTime() - 24 * 3_600_000).toISOString();

  const dela = await env.DB.prepare(
    `SELECT COUNT(DISTINCT COALESCE(bloco, id)) AS n FROM outbox_messages
      WHERE conversation_id = ? AND created_at > ? AND COALESCE(origem,'') != 'pessoa'`,
  ).bind(pedido.conversaId, desde).first<{ n: number }>();

  if (Number(dela?.n ?? 0) >= SEGUIDAS_SEM_RESPOSTA) {
    return `já mandei ${dela!.n} vezes sem resposta dele; espero ele voltar`;
  }

  return null;
}
