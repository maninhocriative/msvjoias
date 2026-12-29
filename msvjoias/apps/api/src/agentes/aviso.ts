/**
 * O caminho do aviso até o WhatsApp do dono.
 *
 * Entra na mesma fila de envio das outras mensagens, de propósito: assim
 * respeita o ritmo que protege o número — "digitando", intervalo, teto por
 * hora. Aviso que fura a fila é exatamente o padrão que o WhatsApp
 * reconhece como robô.
 */
import type { Env } from "../types";
import { comoMensagem, levantarODia } from "./relatorio";
import { mesmoContato, variacoes } from "../whatsapp/telefone";

/** Nunca mais de um aviso por este intervalo, por mais que o dia esteja ruim. */
const SILENCIO_MS = 60 * 60 * 1000;

type Dono = { agenteId: string; agenteNome: string; telefone: string };

/**
 * De quem é o número que recebe o aviso.
 *
 * Sai da memória fundamental do agente pessoal, e não de uma configuração à
 * parte: o número já está escrito lá como parte do vínculo, e manter duas
 * cópias faria uma envelhecer sem ninguém notar.
 */
export async function donoDoAgente(env: Env): Promise<Dono | null> {
  const agente = await env.DB.prepare(
    "SELECT id, nome FROM agents WHERE ativo = 1 AND atende_cliente = 0 ORDER BY created_at LIMIT 1",
  ).first<{ id: string; nome: string }>();
  if (!agente) return null;

  const { results } = await env.DB.prepare(
    "SELECT conteudo FROM agent_memories WHERE agent_id = ? AND fundamental = 1",
  ).bind(agente.id).all<{ conteudo: string }>();

  for (const m of results ?? []) {
    /* Aceita 55 92 98407-8295, 5592984078295 e variações com pontuação. */
    const achado = m.conteudo.match(/\b(\d{2}[\s.-]?\d{2}[\s.-]?\d{4,5}[\s.-]?\d{4})\b/);
    if (!achado) continue;
    const telefone = achado[1]!.replace(/\D/g, "");
    if (telefone.length >= 12 && telefone.length <= 13) {
      return { agenteId: agente.id, agenteNome: agente.nome, telefone };
    }
  }
  return null;
}

/**
 * A conversa com o dono, por qualquer forma do número dele.
 *
 * Isto nasceu errado: a memória guarda o número COM o nono dígito e o
 * WhatsApp entrega as mensagens dele SEM. O resultado foi duas conversas
 * para a mesma pessoa — a Mel avisava numa e ele escrevia na outra, e ela
 * parecia estar ignorando ele.
 */
export async function conversaDoDono(env: Env, dono: Dono): Promise<string> {
  for (const forma of variacoes(dono.telefone)) {
    const existe = await env.DB.prepare(
      "SELECT id FROM conversations WHERE channel_customer_id = ? ORDER BY interna DESC LIMIT 1",
    ).bind(forma).first<{ id: string }>();
    if (existe) return existe.id;
  }

  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO conversations
       (id, channel, channel_conversation_id, channel_customer_id, customer_name,
        current_agent, status, interna, created_at, updated_at)
     VALUES (?, 'whatsapp', ?, ?, ?, ?, 'open', 1, ?, ?)`,
  ).bind(id, `interna:${dono.telefone}`, dono.telefone, dono.agenteNome, dono.agenteNome, agora, agora).run();

  return id;
}

export type Resultado =
  | { avisou: false; motivo: string }
  | { avisou: true; texto: string };

export async function avisarODonoSePreciso(env: Env): Promise<Resultado> {
  const dono = await donoDoAgente(env);
  if (!dono) return { avisou: false, motivo: "nenhum agente pessoal com número na memória" };

  const conversaId = await conversaDoDono(env, dono);

  /* Silêncio entre avisos, conferido na própria fila: dois ciclos do cron
   * podem correr juntos, e a conta só está certa se a prova vier do banco. */
  const recente = await env.DB.prepare(
    `SELECT 1 FROM outbox_messages
      WHERE conversation_id = ? AND created_at >= ?
      LIMIT 1`,
  ).bind(conversaId, new Date(Date.now() - SILENCIO_MS).toISOString()).first();

  if (recente) return { avisou: false, motivo: "já avisei há menos de uma hora" };

  const achados = await levantarODia(env);
  const texto = comoMensagem(achados, dono.agenteNome);
  if (!texto) return { avisou: false, motivo: "nada que justifique interromper" };

  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO outbox_messages
       (id, conversation_id, channel, to_channel_customer_id, message_type, body,
        status, attempts, scheduled_for, created_at, updated_at)
     VALUES (?, ?, 'whatsapp', ?, 'text', ?, 'pending', 0, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), conversaId, dono.telefone, texto, agora, agora, agora).run();

  return { avisou: true, texto };
}
