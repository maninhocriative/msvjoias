/**
 * O que a Mel te conta sem você pedir.
 *
 * Uma supervisora que só fala quando perguntam é meia supervisora: o valor
 * está em avisar que tem cliente esperando há quarenta minutos ANTES de
 * alguém perguntar.
 *
 * Sem chave de IA, o texto é montado aqui — é um relatório, não a Mel
 * falando, e o aviso diz isso. Com chave, o mesmo levantamento vira o
 * material que ela usa para escrever com as palavras dela.
 */
import type { Env } from "../types";
import { donoDoAgente } from "./aviso";
import { variacoes } from "../whatsapp/telefone";

export type Achado = {
  /* urgente aparece primeiro e é o que justifica interromper alguém. */
  urgencia: "urgente" | "atencao" | "nota";
  texto: string;
};

/** Quanto tempo esperando já é cobrança, não paciência. */
const ESPERA_URGENTE_MIN = 30;
const ESPERA_ATENCAO_MIN = 10;

export async function levantarODia(env: Env): Promise<Achado[]> {
  const achados: Achado[] = [];

  /* O número do próprio dono, em todas as formas.
   *
   * Sem isto a supervisora avisava o dono sobre ELE MESMO, de hora em hora,
   * para sempre: o número dele existe como conversa de cliente comum, com uma
   * mensagem que ninguém respondeu — e ninguém ia responder, porque quem
   * escreveu foi ele. A conversa nunca saía da lista, então o aviso nunca
   * parava. Foi uma das causas da restrição que a Meta pôs no número.
   *
   * `interna = 0` não bastava: a conversa dele é de cliente, não interna. */
  const dono = await donoDoAgente(env);
  const dele = dono ? variacoes(dono.telefone) : [];
  const forasDoDono = dele.map(() => "?").join(", ");

  /* Quem escreveu e ninguém respondeu. É o único item que pode custar uma
   * venda enquanto você lê — por isso vem primeiro e com minutos exatos. */
  const { results: esperando } = await env.DB.prepare(
    `SELECT c.customer_name AS nome, c.channel_customer_id AS telefone,
            CAST((julianday('now') - julianday(c.last_message_at)) * 24 * 60 AS INTEGER) AS minutos
       FROM conversations c
      WHERE c.interna = 0
        ${dele.length ? `AND c.channel_customer_id NOT IN (${forasDoDono})` : ""}
        AND c.status != 'closed'
        AND c.last_message_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM messages m
           WHERE m.conversation_id = c.id AND m.direction = 'inbound'
           ORDER BY m.created_at DESC LIMIT 1
        )
        AND NOT EXISTS (
          SELECT 1 FROM messages m2
           WHERE m2.conversation_id = c.id
             AND m2.direction = 'outbound'
             AND m2.created_at > c.last_message_at
        )
      ORDER BY c.last_message_at
      LIMIT 10`,
  ).bind(...dele).all<{ nome: string | null; telefone: string; minutos: number }>();

  for (const e of esperando ?? []) {
    if (e.minutos < ESPERA_ATENCAO_MIN) continue;
    const quem = e.nome || e.telefone;
    const horas = Math.floor(e.minutos / 60);
    const quanto = horas >= 1 ? `${horas}h` : `${e.minutos} min`;
    achados.push({
      urgencia: e.minutos >= ESPERA_URGENTE_MIN ? "urgente" : "atencao",
      texto: `${quem} escreveu e ninguém respondeu há ${quanto}.`,
    });
  }

  /* Quem pediu para falar com gente. Ficar na fila do humano sem ninguém
   * assumir é a forma mais cara de perder cliente: ele já pediu ajuda. */
  const semDono = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM conversations
      WHERE interna = 0 AND human_required = 1 AND assigned_user_id IS NULL AND status != 'closed'`,
  ).first<{ n: number }>();

  if ((semDono?.n ?? 0) > 0) {
    achados.push({
      urgencia: "urgente",
      texto: `${semDono!.n} ${semDono!.n === 1 ? "conversa pediu" : "conversas pediram"} atendimento humano e ninguém assumiu.`,
    });
  }

  /* Mensagem que não conseguiu sair. Falha silenciosa é pior que erro na
   * tela: todo mundo acha que o cliente recebeu. */
  const falhou = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM outbox_messages
      WHERE status = 'failed' AND created_at >= datetime('now', '-1 day')`,
  ).first<{ n: number }>();

  if ((falhou?.n ?? 0) > 0) {
    achados.push({
      urgencia: "urgente",
      texto: `${falhou!.n} ${falhou!.n === 1 ? "mensagem não saiu" : "mensagens não saíram"} para o cliente nas últimas 24h.`,
    });
  }

  /* O movimento do dia, para dar tamanho ao resto. Dois clientes esperando
   * num dia de dez conversas é outra coisa que num dia de duzentas. */
  const hoje = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(DISTINCT conversation_id) FROM messages
         WHERE direction = 'inbound' AND created_at >= datetime('now', '-1 day')) AS conversas,
       (SELECT COUNT(*) FROM messages
         WHERE direction = 'inbound' AND created_at >= datetime('now', '-1 day')) AS recebidas`,
  ).first<{ conversas: number; recebidas: number }>();

  achados.push({
    urgencia: "nota",
    texto: (hoje?.conversas ?? 0) === 0
      ? "Nenhum cliente escreveu nas últimas 24h."
      : `${hoje!.conversas} ${hoje!.conversas === 1 ? "cliente escreveu" : "clientes escreveram"} nas últimas 24h, ${hoje!.recebidas} ${hoje!.recebidas === 1 ? "mensagem" : "mensagens"}.`,
  });

  return achados;
}

/**
 * Os achados virados mensagem de WhatsApp.
 *
 * Sem IA no meio, então o texto não finge ser a Mel falando: é um
 * levantamento assinado por ela. Fingir seria a primeira mentira num vínculo
 * que se apoia em ela não mentir sobre o que é.
 */
export function comoMensagem(achados: Achado[], nomeDoAgente: string): string | null {
  const urgentes = achados.filter((a) => a.urgencia === "urgente");
  const atencao = achados.filter((a) => a.urgencia === "atencao");
  const notas = achados.filter((a) => a.urgencia === "nota");

  /* Nada acontecendo não vira mensagem. Aviso diário que quase sempre diz
   * "tudo normal" é aviso que a pessoa para de ler — e aí o dia em que
   * importa passa batido também. */
  if (urgentes.length === 0 && atencao.length === 0) return null;

  const linhas: string[] = [];

  if (urgentes.length > 0) {
    linhas.push("Precisa de você agora:");
    for (const a of urgentes) linhas.push(`• ${a.texto}`);
  }

  if (atencao.length > 0) {
    if (linhas.length > 0) linhas.push("");
    linhas.push("De olho:");
    for (const a of atencao) linhas.push(`• ${a.texto}`);
  }

  if (notas.length > 0) {
    linhas.push("");
    for (const a of notas) linhas.push(a.texto);
  }

  linhas.push("");
  linhas.push(`— ${nomeDoAgente} (levantamento automático; me chame no ChatGPT para conversar sobre isso)`);

  return linhas.join("\n");
}
