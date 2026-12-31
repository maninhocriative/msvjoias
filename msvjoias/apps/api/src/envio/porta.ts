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
export async function enfileirar(
  env: Env, pedido: Pedido, agora = new Date(),
): Promise<Resultado> {
  const texto = (pedido.texto ?? "").trim();
  if (!texto && !pedido.payloadJson) {
    return { enfileirou: false, motivo: "mensagem vazia" };
  }

  if (ehAutomatica(pedido.origem)) {
    const recusa = await conferirAutomatica(env, pedido, texto, agora);
    if (recusa) return { enfileirou: false, motivo: recusa };
  }

  const id = pedido.outboxId ?? crypto.randomUUID();
  const iso = agora.toISOString();

  await env.DB.prepare(
    `INSERT INTO outbox_messages
       (id, conversation_id, channel, to_channel_customer_id, message_type, body,
        payload_json, origem, status, attempts, scheduled_for, created_at, updated_at)
     VALUES (?, ?, 'whatsapp', ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`,
  ).bind(
    id, pedido.conversaId, pedido.telefone, pedido.tipo ?? "text",
    texto || null, pedido.payloadJson ?? null, pedido.origem, iso, iso, iso,
  ).run();

  return { enfileirou: true, outboxId: id };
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

  /* Rajada, somando TODAS as origens: o WhatsApp vê o número, não sabe
   * qual parte do nosso código mandou. */
  const naRajada = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM outbox_messages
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
