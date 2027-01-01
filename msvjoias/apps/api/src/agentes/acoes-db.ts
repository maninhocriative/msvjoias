/**
 * As ações preparadas, no banco.
 *
 * `acoes.ts` tem as regras e se testa sozinho. Aqui mora o que elas precisam
 * do D1: guardar a prévia, achar o que está esperando, e registrar a
 * decisão — inclusive quando ela é recusada.
 *
 * O registro da recusa não é detalhe. O documento pede, e o motivo é bom:
 * sem ele, "o sistema não aceitou o meu sim" vira um mistério que ninguém
 * consegue investigar depois.
 */
import type { Env } from "../types";
import { MAXIMO_POR_PEDIDO, VALEM_NA_HORA, comoPrevia, lerDecisao, type Preparada } from "./acoes";

/** Depois disto a prévia venceu: o mundo mudou e confirmar às cegas é risco. */
export const VALIDADE_DA_PREVIA_MIN = 60;

export type EmEspera = {
  id: string; acao: string; titulo: string; previa: string;
  dados: Record<string, unknown>; ordem: number; criada: string;
};

/** Guarda uma prévia, esperando o sim. */
export async function guardar(
  env: Env, agenteId: string, p: Preparada, dados: Record<string, unknown>,
): Promise<string> {
  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO agent_acoes (id, agent_id, acao, titulo, previa, dados, situacao, ordem, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, agenteId, p.acao, p.titulo, p.previa, JSON.stringify(dados),
    /* O que vale na hora já nasce confirmado: não há o que esperar. */
    p.valeNaHora ? "confirmada" : "esperando",
    p.ordem, agora, agora,
  ).run();
  return id;
}

/** O que está esperando o sim, da mais antiga para a mais nova. */
export async function esperando(env: Env, agenteId: string): Promise<EmEspera[]> {
  const limite = new Date(Date.now() - VALIDADE_DA_PREVIA_MIN * 60_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, acao, titulo, previa, dados, ordem, created_at AS criada
       FROM agent_acoes
      WHERE agent_id = ? AND situacao = 'esperando' AND created_at >= ?
      ORDER BY created_at, ordem
      LIMIT ?`,
  ).bind(agenteId, limite, MAXIMO_POR_PEDIDO).all<any>();

  return (results ?? []).map((r) => ({
    ...r,
    dados: (() => { try { return JSON.parse(r.dados); } catch { return {}; } })(),
  }));
}

export type Veredito =
  | { decidiu: "confirmar"; acoes: EmEspera[] }
  | { decidiu: "cancelar"; quantas: number }
  | { decidiu: "nao_entendi" }
  | { decidiu: "nada_esperando" }
  | { decidiu: "pergunte"; motivo: string; previa: string };

/**
 * O que fazer com o que ele escreveu.
 *
 * As regras que o documento pede, na ordem em que importam:
 * - prévia vencida não executa: mostra de novo
 * - mais de uma esperando e um "sim" solto: pergunta qual
 * - na dúvida, NÃO é sim
 */
export async function decidir(
  env: Env, agenteId: string, texto: string,
): Promise<Veredito> {
  const lista = await esperando(env, agenteId);
  if (!lista.length) {
    /* Pode haver prévia vencida. Vale mostrar de novo em vez de ignorar. */
    const vencidas = await env.DB.prepare(
      `SELECT titulo, previa FROM agent_acoes
        WHERE agent_id = ? AND situacao = 'esperando'
        ORDER BY created_at DESC LIMIT 1`,
    ).bind(agenteId).first<{ titulo: string; previa: string }>();

    if (vencidas && lerDecisao(texto) === "confirmar") {
      await registrarRecusa(env, agenteId, texto, "a prévia venceu");
      return {
        decidiu: "pergunte",
        motivo: "Essa prévia já venceu — passou de uma hora. Confere de novo, que eu refaço.",
        previa: `${vencidas.titulo}\n${vencidas.previa}`,
      };
    }
    return { decidiu: "nada_esperando" };
  }

  const d = lerDecisao(texto);

  if (d === "cancelar") {
    const agora = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE agent_acoes SET situacao = 'recusada', decidido_em = ?, updated_at = ? WHERE agent_id = ? AND situacao = 'esperando'",
    ).bind(agora, agora, agenteId).run();
    return { decidiu: "cancelar", quantas: lista.length };
  }

  if (d === "nao_entendi") {
    await registrarRecusa(env, agenteId, texto, "não entendi como sim nem como não");
    return { decidiu: "nao_entendi" };
  }

  /* Mais de uma esperando e um "sim" solto: não dá para saber qual. */
  if (lista.length > 1) {
    await registrarRecusa(env, agenteId, texto, `${lista.length} ações esperando; não dá para saber qual`);
    return {
      decidiu: "pergunte",
      motivo: "Tem mais de uma coisa esperando. Me diz o número de qual você quer.",
      previa: comoPrevia(lista.map((a, i) => ({
        acao: a.acao, titulo: a.titulo, previa: a.previa, dados: a.dados,
        ordem: i + 1, valeNaHora: false,
      }))),
    };
  }

  return { decidiu: "confirmar", acoes: lista };
}

/**
 * Marca como feita. Roda UMA vez, mesmo que ele repita o sim.
 *
 * A condição `situacao = 'esperando'` no UPDATE é o que garante isso: a
 * segunda tentativa não encontra linha para mudar.
 */
export async function marcarFeita(
  env: Env, id: string, resultado: string,
): Promise<boolean> {
  const agora = new Date().toISOString();
  const r = await env.DB.prepare(
    "UPDATE agent_acoes SET situacao = 'feita', resultado = ?, decidido_em = ?, updated_at = ? WHERE id = ? AND situacao = 'esperando'",
  ).bind(String(resultado).slice(0, 500), agora, agora, id).run();
  return Boolean(r.meta?.changes);
}

/**
 * Guarda a confirmação que não foi aceita.
 *
 * Sem isto, "o sistema não aceitou o meu sim" é um mistério. Com isto, dá
 * para abrir a lista e ver o que ele escreveu e qual regra recusou.
 */
export async function registrarRecusa(
  env: Env, agenteId: string, texto: string, motivo: string,
): Promise<void> {
  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO agent_evolucao (id, agent_id, tipo, titulo, detalhe, created_at, updated_at)
     VALUES (?, ?, 'nao_consegui', ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), agenteId,
    "Confirmação não aceita",
    `Ele escreveu: "${String(texto).slice(0, 120)}". Motivo: ${motivo}.`,
    agora, agora,
  ).run().catch(() => { /* registro não pode derrubar a decisão */ });
}
