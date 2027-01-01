/**
 * A fila de aprovações: o que ela preparou e espera o seu "sim".
 *
 * A regra central das duas agentes é "ela prepara, ele confirma". A prévia
 * já existia e o "sim" já funcionava — pelo WhatsApp. Faltava a TELA: quem
 * está no CRM não tinha como ver o que estava esperando, e uma prévia que
 * ninguém vê vence em silêncio depois de uma hora.
 *
 * O que esta tela faz de diferente do WhatsApp, de propósito:
 *
 * - **Mostra as vencidas também.** Lá elas somem; aqui ele vê o que deixou
 *   passar. É como se descobre que a agente está preparando coisa que
 *   ninguém quer.
 * - **Confirmar aqui é explícito.** No WhatsApp um "pode" solto com duas
 *   prévias na fila faz ela perguntar qual; aqui ele aponta.
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { VALIDADE_DA_PREVIA_MIN, marcarFeita } from "../agentes/acoes-db";

export type Linha = {
  id: string; agente: string; acao: string; titulo: string; previa: string;
  dados: Record<string, unknown>; situacao: string; criada: string;
  vencida: boolean; resultado: string | null;
};

const lerDados = (t: unknown) => {
  try { return JSON.parse(String(t ?? "{}")) as Record<string, unknown>; }
  catch { return {}; }
};

/** GET /aprovacoes — esperando, vencidas e o que já foi decidido. */
export async function handleVerAprovacoes(env: Env): Promise<Response> {
  const limite = new Date(Date.now() - VALIDADE_DA_PREVIA_MIN * 60_000).toISOString();

  const { results } = await env.DB.prepare(
    `SELECT a.id, a.acao, a.titulo, a.previa, a.dados, a.situacao, a.resultado,
            a.created_at AS criada, a.decidido_em,
            COALESCE(g.nome, 'agente') AS agente
       FROM agent_acoes a
       LEFT JOIN agents g ON g.id = a.agent_id
      ORDER BY
        CASE a.situacao WHEN 'esperando' THEN 0 ELSE 1 END,
        a.created_at DESC
      LIMIT 80`,
  ).all<any>().catch(() => ({ results: [] }));

  const linhas: Linha[] = (results ?? []).map((r: any) => ({
    id: r.id,
    agente: r.agente,
    acao: r.acao,
    titulo: r.titulo,
    previa: r.previa,
    dados: lerDados(r.dados),
    situacao: r.situacao,
    resultado: r.resultado ?? null,
    criada: r.criada,
    /* Vencida é prévia esperando que passou da validade. Ela NÃO executa
     * mais — mas continua aparecendo, porque prévia que vence em silêncio é
     * como se a agente nunca tivesse perguntado. */
    vencida: r.situacao === "esperando" && String(r.criada) < limite,
  }));

  return jsonResponse({
    linhas,
    esperando: linhas.filter((l) => l.situacao === "esperando" && !l.vencida).length,
    vencidas: linhas.filter((l) => l.vencida).length,
    validadeMin: VALIDADE_DA_PREVIA_MIN,
  });
}

/**
 * POST /aprovacoes/:id — o sim ou o não, apontando qual.
 *
 * Confirmar uma VENCIDA é recusado: a prévia foi escrita com o que era
 * verdade há uma hora. Executar o texto de antes com os dados de agora é
 * exatamente o tipo de engano que a validade existe para evitar.
 */
export async function handleDecidirAprovacao(
  env: Env, id: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const decisao = String(corpo.decisao ?? "");

  if (decisao !== "confirmar" && decisao !== "recusar") {
    return jsonResponse({ error: "Diga se confirma ou recusa." }, { status: 400 });
  }

  const linha = await env.DB.prepare(
    "SELECT id, situacao, created_at FROM agent_acoes WHERE id = ?",
  ).bind(id).first<{ id: string; situacao: string; created_at: string }>();

  if (!linha) return jsonResponse({ error: "Não achei essa prévia." }, { status: 404 });
  if (linha.situacao !== "esperando") {
    return jsonResponse(
      { error: `Essa já foi ${linha.situacao}. Não dá para decidir de novo.` },
      { status: 409 },
    );
  }

  const limite = new Date(Date.now() - VALIDADE_DA_PREVIA_MIN * 60_000).toISOString();
  if (decisao === "confirmar" && String(linha.created_at) < limite) {
    return jsonResponse({
      error:
        `Essa prévia venceu (vale ${VALIDADE_DA_PREVIA_MIN} minutos). ` +
        "Peça para ela refazer, que os dados podem ter mudado.",
    }, { status: 409 });
  }

  const agora = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE agent_acoes SET situacao = ?, decidido_em = ?, updated_at = ? WHERE id = ? AND situacao = 'esperando'",
  ).bind(decisao === "confirmar" ? "confirmada" : "recusada", agora, agora, id).run();

  /* Confirmada NÃO é feita.
   *
   * Quem executa é o caminho de sempre — o mesmo do "sim" pelo WhatsApp. A
   * tela só decide. Executar daqui criaria um segundo caminho de execução,
   * que é a origem do problema que eu passei o dia consertando no envio. */
  return jsonResponse({
    ok: true,
    situacao: decisao === "confirmar" ? "confirmada" : "recusada",
    aviso: decisao === "confirmar"
      ? "Confirmada. Ela executa no próximo ciclo e anota o resultado aqui."
      : null,
  });
}

/** Usado pelo executor: marca o desfecho de quem ele confirmou pela tela. */
export async function concluirPelaTela(
  env: Env, id: string, resultado: string,
): Promise<boolean> {
  return marcarFeita(env, id, resultado);
}
