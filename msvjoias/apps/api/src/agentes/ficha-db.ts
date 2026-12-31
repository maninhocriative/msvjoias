/**
 * A ficha e as pendências, lidas do banco.
 *
 * Separado de `ficha.ts` de propósito: lá moram as regras, que se testam
 * sozinhas, sem banco. Aqui só a leitura e a gravação. Foi assim que uma
 * trava deste projeto passou a ser testável de verdade.
 */
import type { Env } from "../types";
import { AVISO_DA_FICHA, DEPENDE, comoLinha, type Depende, type LinhaDaFicha } from "./ficha";

export type Pendencia = {
  id: string;
  o_que: string;
  depende_de: string;
  prazo?: string;
  desde: string;
};

/** As linhas que valem agora. Linha trocada não entra: ela virou história. */
export async function fichaDe(env: Env, customerId: string | null): Promise<LinhaDaFicha[]> {
  if (!customerId) return [];
  const { results } = await env.DB.prepare(
    `SELECT id, ficha_tipo, conteudo, quem_disse, created_at, trocada_em
       FROM agent_memories
      WHERE customer_id = ? AND trocada_em IS NULL AND ficha_tipo IS NOT NULL
      ORDER BY
        /* O que a loja disse primeiro: é o que vale como compromisso, e o
         * modelo presta mais atenção no começo do que no meio. */
        CASE quem_disse WHEN 'loja' THEN 0 WHEN 'cliente' THEN 1 ELSE 2 END,
        created_at DESC
      LIMIT 60`,
  ).bind(customerId).all<any>();
  return (results ?? []).map(comoLinha);
}

/** O que ficou para depois. Sem cliente, as da loja inteira. */
export async function pendenciasDe(env: Env, customerId: string | null): Promise<Pendencia[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, o_que, depende_de, prazo, created_at
       FROM agent_pendencias
      WHERE situacao = 'aberta' AND (?1 IS NULL OR customer_id = ?1)
      ORDER BY prazo IS NULL, prazo, created_at
      LIMIT 30`,
  ).bind(customerId).all<any>();
  return (results ?? []).map((p) => ({
    id: p.id,
    o_que: p.o_que,
    depende_de: DEPENDE[p.depende_de as Depende] ?? p.depende_de,
    ...(p.prazo ? { prazo: p.prazo } : {}),
    desde: String(p.created_at).slice(0, 10),
  }));
}

/**
 * A ficha virada texto, para entrar no que a agente lê.
 *
 * Em texto corrido, e não em JSON: instrução espalhada em chaves vira
 * sugestão; em texto corrido vira ordem. Mesmo motivo do resto do prompt.
 */
export function fichaComoTexto(ficha: LinhaDaFicha[], pendencias: Pendencia[]): string {
  if (!ficha.length && !pendencias.length) return "";

  const linhas: string[] = ["## O que já sabemos desta pessoa", ""];

  if (ficha.length) {
    for (const l of ficha) {
      const mudou = l.ja_mudou_em ? ` — já mudou em ${l.ja_mudou_em}` : "";
      linhas.push(`- [${l.tipo}] ${l.fato} (disse: ${l.quem_disse}, desde ${l.desde}${mudou})`);
    }
  } else {
    linhas.push("- A ficha está vazia. Não invente histórico: pergunte.");
  }

  if (pendencias.length) {
    linhas.push("", "### Ficou para depois");
    for (const p of pendencias) {
      linhas.push(`- ${p.o_que} (${p.depende_de}${p.prazo ? `, até ${p.prazo}` : ""}, desde ${p.desde})`);
    }
  }

  linhas.push("", AVISO_DA_FICHA);
  return linhas.join("\n");
}
