/**
 * O vigia do número, dentro do CRM.
 *
 * Por que aqui e não no gateway: o gateway já tem as travas dele — ritmo,
 * "digitando", teto por hora. Elas não bastaram. Em 29/12/2026 a Meta
 * restringiu a conta e nenhuma delas percebeu, porque o que estava errado
 * não era o ritmo de uma mensagem: era o PADRÃO de muitas, e o padrão só
 * aparece olhando o histórico — que mora aqui.
 *
 * Nada pode depender de uma camada só. O gateway protege o envio; o CRM
 * protege o número.
 */
import type { Env } from "../types";
import { precisaDesligar, sinaisDosEnvios, sinalDeReconexao, type Envio, type Sinal } from "./sinais";

export type Resultado = {
  sinais: Sinal[];
  desligou: boolean;
  motivo?: string;
};

/**
 * Os envios recentes, do jeito que a lógica espera.
 *
 * Conta a partir do último desligamento, e não de 24 horas fixas: o que já
 * fez o vigia agir uma vez não deve fazê-lo agir de novo. Sem este corte,
 * um episódio resolvido ficaria disparando a decisão por um dia inteiro.
 */
async function enviosRecentes(env: Env, agora: Date): Promise<Envio[]> {
  const ultimoDesligamento = await env.DB.prepare(
    "SELECT MAX(created_at) AS quando FROM numero_vigia WHERE desligou = 1",
  ).first<{ quando: string | null }>();

  const vinteQuatroHoras = new Date(agora.getTime() - 24 * 60 * 60_000).toISOString();
  const desde = ultimoDesligamento?.quando && ultimoDesligamento.quando > vinteQuatroHoras
    ? ultimoDesligamento.quando.replace(" ", "T")
    : vinteQuatroHoras;

  const { results } = await env.DB.prepare(
    `SELECT o.created_at, o.to_channel_customer_id AS para, o.body,
            /* Mensagem que uma PESSOA escreveu na tela não entra na conta:
             * atendente respondendo rápido não é robô, e travar isso seria
             * pior que o problema. O que a identifica é a mensagem gêmea
             * gravada com sender_type 'human'. */
            EXISTS (
              SELECT 1 FROM messages m
               WHERE m.conversation_id = o.conversation_id
                 AND m.body = o.body
                 AND m.sender_type = 'human'
                 AND m.direction = 'outbound'
            ) AS da_pessoa
       FROM outbox_messages o
      WHERE o.created_at >= ?
      ORDER BY o.created_at`,
  ).bind(desde).all<{ created_at: string; para: string; body: string | null; da_pessoa: number }>();

  return (results ?? []).map((l) => ({
    em: new Date(l.created_at),
    para: l.para,
    texto: l.body ?? "",
    automatica: !l.da_pessoa,
  }));
}

/** Quantas vezes a conexão caiu na última hora. */
async function quedasNaHora(env: Env, agora: Date): Promise<number> {
  const desde = new Date(agora.getTime() - 60 * 60_000).toISOString().replace("T", " ").slice(0, 19);
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM whatsapp_connection_log
      WHERE estado = 'desconectado' AND created_at >= ?`,
  ).bind(desde).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/** Guarda o que foi visto. Sem registro, "caiu sozinho" é igual a "me protegi". */
async function anotar(env: Env, sinais: Sinal[], desligou: boolean): Promise<void> {
  if (sinais.length === 0) return;
  await env.DB.batch(
    sinais.map((s) =>
      env.DB.prepare(
        `INSERT INTO numero_vigia (id, sinal, gravidade, detalhe, quantidade, desligou)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(crypto.randomUUID(), s.sinal, s.gravidade, s.detalhe, s.quantidade, desligou ? 1 : 0),
    ),
  );
}

/**
 * Olha o histórico e, se o número estiver em risco, desliga na hora.
 *
 * Desligar é a ação certa e não a mais cautelosa: um número desconectado se
 * reconecta em segundos; um número banido não volta, e leva junto as
 * conversas dos clientes.
 */
export async function vigiarONumero(
  env: Env,
  desconectar: () => Promise<void>,
  agora = new Date(),
): Promise<Resultado> {
  /* O número já está fora? Então não há o que desligar.
   *
   * Isto não é detalhe: sem ele, o vigia repetia a decisão a cada cinco
   * minutos, porque continua enxergando as últimas 24 horas e o estrago que
   * o fez agir segue dentro da janela. O efeito seria o oposto do
   * pretendido — um número desconectando sozinho de cinco em cinco minutos
   * é, ele mesmo, padrão de robô. Foi o que aconteceu assim que entrou no ar.
   *
   * Mas "não desligar" é diferente de "não olhar": a análise continua, e o
   * que ela vir fica anotado. Quem está em loop de reconexão passa a maior
   * parte do tempo desconectado — parar de olhar aí seria ficar cego
   * justamente no caso que mais importa. */
  const conexao = await env.DB.prepare(
    "SELECT estado FROM whatsapp_connection_log ORDER BY created_at DESC LIMIT 1",
  ).first<{ estado: string }>();

  const jaEstaFora = Boolean(conexao) && conexao!.estado !== "conectado";

  const envios = await enviosRecentes(env, agora);
  const sinais = sinaisDosEnvios(envios, agora);

  const reconexao = sinalDeReconexao(await quedasNaHora(env, agora));
  if (reconexao) sinais.push(reconexao);

  if (sinais.length === 0) return { sinais: [], desligou: false };

  const desligar = precisaDesligar(sinais) && !jaEstaFora;

  if (!desligar) {
    /* Anota mesmo sem desligar: é o registro que permite entender depois
     * por que o número caiu, e distinguir "caiu sozinho" de "foi protegido". */
    await anotar(env, sinais, false);
    return { sinais, desligou: false };
  }

  /* Trava a fila ANTES de desconectar.
   *
   * Desconectar sem travar deixa a fila cheia: o número volta, a fila
   * esvazia de uma vez, e aí sim vira a rajada que estávamos evitando. */
  await env.DB.prepare(
    `UPDATE outbox_messages
        SET status = 'failed',
            last_error = 'Retido pelo vigia: padrão de risco para o número.'
      WHERE status = 'pending'`,
  ).run();

  await desconectar().catch((erro) => {
    console.error("[vigia] não consegui desconectar:", String(erro).slice(0, 150));
  });

  await anotar(env, sinais, true);

  const motivo = sinais.filter((s) => s.gravidade === "alto").map((s) => s.detalhe).join(" ");
  console.warn(`[vigia] número desligado. ${motivo}`);

  return { sinais, desligou: true, motivo };
}
