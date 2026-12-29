/**
 * A Mel responde quando o dono escreve.
 *
 * Só a ele, e só pelo número que está na memória dela. Qualquer outro
 * número é cliente e segue o caminho normal do atendimento.
 */
import type { Env } from "../types";
import { donoDoAgente } from "./aviso";
import { responderComando } from "./comandos";
import { mesmoContato } from "../whatsapp/telefone";

type Entrada = { telefone: string; texto: string | null; deMim: boolean };

/**
 * Quantas mensagens dele respondemos de uma vez.
 *
 * Se ele mandar cinco mensagens seguidas, responder as cinco vira rajada —
 * e rajada no WhatsApp é o padrão que faz o número ser bloqueado. Responde
 * a última, que é a que ele está esperando resposta.
 */
export async function responderAoDonoSePreciso(env: Env, mensagens: Entrada[]): Promise<void> {
  const dono = await donoDoAgente(env);
  if (!dono) return;

  /* `deMim` é o eco do que a própria loja mandou: responder a isso seria a
   * Mel conversando sozinha, em laço. */
  const dele = mensagens.filter(
    (m) => !m.deMim && m.texto && mesmoContato(m.telefone, dono.telefone),
  );
  if (dele.length === 0) return;

  const ultima = dele[dele.length - 1]!;
  const resposta = await responderComando(env, ultima.texto!);
  if (!resposta) return;

  const { conversaDoDono } = await import("./aviso");
  const conversaId = await conversaDoDono(env, dono);
  const agora = new Date().toISOString();

  /* Entra na fila comum: é lá que estão o ritmo e o teto que protegem o
   * número. Resposta instantânea e sempre igual é o que o WhatsApp
   * reconhece como robô. */
  await env.DB.prepare(
    `INSERT INTO outbox_messages
       (id, conversation_id, channel, to_channel_customer_id, message_type, body,
        status, attempts, scheduled_for, created_at, updated_at)
     VALUES (?, ?, 'whatsapp', ?, 'text', ?, 'pending', 0, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), conversaId, ultima.telefone, resposta.texto, agora, agora, agora,
  ).run();

  console.log(`[dono] ${dono.agenteNome} respondeu ao dono`);
}
