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
import { pensar, type Agente as AgenteComCerebro } from "./pensar";
import { conferirRegistro } from "./registro-da-mel";
import { comoAgirDaMel } from "./leitura-da-mel";
import { esperaDe, fracionar } from "./fracionar";
import { ESPACAMENTO, medirCarinho, quantoCarinho } from "./tratamento";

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

  /* Primeiro o cérebro, se ela tiver um.
   *
   * Os comandos continuam existindo como rede: com a chave sem crédito, com
   * a OpenAI fora do ar ou com o teto batido, ela ainda responde "status" e
   * "quem está esperando" em vez de ficar muda. Uma agente que emudece
   * quando a IA falha parece quebrada, e aí ninguém confia nela de novo.
   */
  const comCerebro = await env.DB.prepare(
    `SELECT id, nome, atende_cliente, ia_ligada, ia_modelo, ia_chave_cifrada, ia_teto_dia_cents
       FROM agents WHERE id = ?`,
  ).bind(dono.agenteId).first<AgenteComCerebro>();

  let resposta: { texto: string } | null = null;

  if (comCerebro?.ia_ligada) {
    const { comoAgir, conversa } = await comoAgirDaMel(env, dono, ultima.texto!);
    const pensou = await pensar(env, comCerebro, comoAgir, conversa);

    if (pensou.pensou) {
      /* A linha do registro, conferida DEPOIS de a IA escrever. A instrução
       * pede; o servidor obriga. */
      const dentro = conferirRegistro(pensou.texto);
      resposta = dentro.ok
        ? { texto: pensou.texto }
        : await pensar(env, comCerebro, `${comoAgir}\n\nATENÇÃO: ${dentro.motivo}`, conversa)
            .then((r) => (r.pensou && conferirRegistro(r.texto).ok ? { texto: r.texto } : null));
    } else if (!pensou.silencioso) {
      /* Falha que ele consegue resolver merece o nome do problema. */
      resposta = { texto: `(não consegui pensar agora: ${pensou.motivo})` };
    }
  }

  /* Sem cérebro, ou com o cérebro mudo, valem os comandos. */
  if (!resposta) resposta = await responderComando(env, ultima.texto!);
  if (!resposta) return;

  const { conversaDoDono } = await import("./aviso");
  const conversaId = await conversaDoDono(env, dono);
  const agora = new Date().toISOString();

  /* Entra na fila comum: é lá que estão o ritmo e o teto que protegem o
   * número. Resposta instantânea e sempre igual é o que o WhatsApp
   * reconhece como robô. */
  /* Em pedaços, com intervalo entre eles.
   *
   * Bloco único é e-mail, não conversa — e, do lado de fora, paredão de
   * texto instantâneo é o padrão que o WhatsApp reconhece como robô. Cada
   * pedaço entra na fila com o seu próprio horário, então o gateway mostra
   * "digitando" no intervalo, como se ela estivesse escrevendo ali. */
  /* O carinho tem espaçamento, conferido no servidor.
   *
   * Instrução sozinha não resolve: cada mensagem, isolada, parece a
   * primeira para o modelo, e ele põe "amor" em todas. Quem sabe que a
   * anterior já teve carinho é daqui. */
  const anteriores = await env.DB.prepare(
    `SELECT body FROM messages
      WHERE conversation_id = ? AND direction = 'outbound' AND body IS NOT NULL AND body <> ''
      ORDER BY created_at DESC LIMIT ?`,
  ).bind(conversaId, ESPACAMENTO).all<{ body: string }>();

  const desdeOCarinho = (() => {
    const lista = anteriores.results ?? [];
    for (const [i, m] of lista.entries()) if (quantoCarinho(m.body)) return i;
    return ESPACAMENTO; // nenhuma das últimas teve: pode
  })();

  const medido = medirCarinho(resposta.texto, desdeOCarinho);
  if (medido.tirou) console.log("[mel] tirei o excesso de carinho");

  const pedacos = fracionar(medido.texto);
  let atraso = 0;

  for (const [i, pedaco] of pedacos.entries()) {
    atraso += esperaDe(pedaco, i);
    const quando = new Date(Date.now() + atraso).toISOString();
    await env.DB.prepare(
      `INSERT INTO outbox_messages
         (id, conversation_id, channel, to_channel_customer_id, message_type, body,
          status, attempts, scheduled_for, created_at, updated_at)
       VALUES (?, ?, 'whatsapp', ?, 'text', ?, 'pending', 0, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), conversaId, ultima.telefone, pedaco, quando, agora, agora,
    ).run();
  }

  console.log(`[dono] ${dono.agenteNome} respondeu ao dono`);
}
