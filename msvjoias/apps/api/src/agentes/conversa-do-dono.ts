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
import { decidir } from "./acoes-db";
import { enfileirar } from "../envio/porta";
import { lerBloco } from "./bloco-de-memoria";
import { mandouPararTudo, pararTudo } from "./niveis";
import { guardarDaConversa } from "./guardar";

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

  /* "PARA TUDO" vale antes de tudo, inclusive do "sim".
   *
   * Quem diz isso quer que pare AGORA. Por isso não há confirmação: pedir
   * "é isso mesmo?" para quem mandou parar é o contrário de parar. */
  if (mandouPararTudo(ultima.texto!)) {
    /* O erro NAO e engolido.
     *
     * Antes: `.catch(() => {})` e, logo abaixo, "Parei." sempre. Se a
     * gravacao falhasse, ele ouvia que tinha parado e NADA tinha parado --
     * e iria dormir tranquilo com a automacao solta. Num sistema que ja
     * derrubou o numero dele uma vez, o freio de emergencia e a ultima
     * coisa que pode mentir. */
    const parou = await pararTudo(env, true).then(() => true).catch(() => false);

    resposta = parou
      ? { texto: "Parei. Nada sai sozinho até você liberar." }
      : {
          texto:
            "NÃO CONSEGUI PARAR. O banco recusou e eu não vou dizer que parei sem ter parado. " +
            "Desconecte o número no painel agora, que isso corta tudo na hora.",
        };
  }

  /* O "sim" dele, conferido ANTES de ela pensar.
   *
   * Antes de tudo porque, se há uma prévia esperando, "pode" é resposta à
   * prévia, não assunto novo -- mandar isso para a IA faria ela conversar
   * sobre o "pode" em vez de executar.
   *
   * E cada recusa fica registrada. Sem isso, "o sistema não aceitou o meu
   * sim" vira um mistério que ninguém investiga depois. */
  const decisao = await decidir(env, dono.agenteId, ultima.texto!).catch(() => ({ decidiu: "nada_esperando" as const }));

  if (decisao.decidiu === "pergunte") {
    resposta = { texto: `${decisao.motivo}\n\n${decisao.previa}` };
  } else if (decisao.decidiu === "cancelar") {
    resposta = { texto: decisao.quantas > 1 ? "Ok, deixei tudo de lado." : "Ok, deixei de lado." };
  } else if (decisao.decidiu === "confirmar") {
    /* A execução em si vem na Parte 11. Por ora, confirma e conta -- melhor
     * do que executar sem a tabela de níveis existir. */
    resposta = { texto: `Confirmado: ${decisao.acoes.map((a) => a.titulo).join(", ")}.` };
  }

  if (!resposta && comCerebro?.ia_ligada) {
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

  /* O bilhete dela, lido e ARRANCADO antes de qualquer outra coisa.
   *
   * Antes do carinho e do fracionamento de propósito: o bloco não pode ser
   * contado como texto, nem sair picado em pedaços, nem -- pior -- chegar
   * nele. */
  const { texto: limpo, guardado } = lerBloco(resposta.texto);
  if (!limpo) return; // só veio bilhete: nada para mandar

  const anotou = await guardarDaConversa(env, dono.agenteId, guardado)
    .catch(() => ({ guardou: [], recusou: [] }));
  if (anotou.guardou.length) console.log(`[mel] guardei: ${anotou.guardou.join(", ")}`);
  for (const x of anotou.recusou) console.log(`[mel] não guardei ${x.o_que}: ${x.motivo}`);

  const medido = medirCarinho(limpo, desdeOCarinho);
  if (medido.tirou) console.log("[mel] tirei o excesso de carinho");

  const pedacos = fracionar(medido.texto);
  let atraso = 0;

  /* Todos os pedaços carregam o MESMO bloco.
   *
   * É o que faz quatro pedaços de uma resposta contarem como uma mensagem
   * nas travas. Sem isso, o fracionamento dispara a trava de rajada -- e foi
   * exatamente o que desconectou o número em 31/12. */
  const bloco = crypto.randomUUID();
  let parou: string | null = null;

  for (const [i, pedaco] of pedacos.entries()) {
    atraso += esperaDe(pedaco, i);
    const r = await enfileirar(env, {
      conversaId,
      telefone: ultima.telefone,
      texto: pedaco,
      origem: "agente",
      bloco,
      interna: true,
      /* Cada pedaço com o seu horário: é o que faz o "digitando" aparecer no
       * intervalo, em vez de os quatro saírem no mesmo instante. */
      quando: new Date(Date.now() + atraso),
    });
    if (!r.enfileirou) { parou = r.motivo; break; }
  }

  if (parou) console.log(`[mel] não mandei: ${parou}`);

  console.log(`[dono] ${dono.agenteNome} respondeu ao dono`);
}
