/**
 * Ela procura antes de dizer que não lembra.
 *
 * Do documento, a parte que não depende de serviço pago:
 *
 *   1. Primeiro as lembranças e os resumos.
 *   2. Se nada servir, vai sozinha às MENSAGENS salvas.
 *   3. Achou um trecho: lê o que está em volta, para ter contexto.
 *   4. SÓ DEPOIS DISSO dizer que não lembra.
 *
 * A busca por SENTIDO (Vectorize + Workers AI) entra depois, quando ele
 * aprovar o custo. O desenho já está pronto para ela: `buscar` devolve uma
 * lista ordenada, e juntar outra fonte é acrescentar candidatos.
 *
 * DE QUEM É A BUSCA QUEM DECIDE É O SERVIDOR, pelo pedido — nunca um
 * telefone ou nome escrito na mensagem. Por isso não há SELECT livre aqui.
 */
import type { Env } from "../types";

/** Quanto cabe numa leitura. Do documento: 12 e 6.000 para ele. */
export const TETO_DONO = { itens: 12, letras: 6_000 };
/** E 5 e 1.500 para cliente. */
export const TETO_CLIENTE = { itens: 5, letras: 1_500 };

/** Palavras que não ajudam a achar nada. */
const VAZIAS = new Set(
  ("de da do das dos que com para pra por o a os as um uma e em no na nos nas se eu ele ela foi ser ter " +
   "meu minha seu sua isso isto aqui ali mais menos muito ja nao sim ok").split(" "),
);

export const semAcento = (t: string) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * As palavras que valem procurar.
 *
 * "ok", figurinha e "boa noite" não viram busca: o documento pede isso
 * explicitamente, e é o que evita buscar a cada mensagem à toa.
 */
export function palavrasDe(pergunta: string): string[] {
  const t = semAcento(pergunta);
  if (/^(ok|ta|tá|certo|blz|beleza|boa noite|bom dia|boa tarde|valeu|obrigado|👍|😂|❤️)[.!]*$/.test(t.trim())) {
    return [];
  }
  const todas = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const boas = [...new Set(todas.filter((p) => p.length > 2 && !VAZIAS.has(p)))];
  return boas.slice(0, 6);
}

/**
 * O SQL que abaixa letra COM acento.
 *
 * O SQLite só abaixa a-z: sem isto, "José" não casa com "jose" e a busca
 * perde metade do português.
 */
const TROCAS: Record<string, string> = {
  a: "áàãâäÁÀÃÂÄ", e: "éèêëÉÈÊË", i: "íìîïÍÌÎÏ",
  o: "óòõôöÓÒÕÔÖ", u: "úùûüÚÙÛÜ", c: "çÇ", n: "ñÑ",
};
export function semAcentoSql(coluna: string): string {
  return Object.entries(TROCAS).reduce(
    (sql, [para, de]) => [...de].reduce((x, letra) => `replace(${x}, '${letra}', '${para}')`, sql),
    `lower(${coluna})`,
  );
}

export type Achado = {
  de: "lembranca" | "diario" | "sobre-ele" | "resumo" | "conversa";
  texto: string;
  quando: string;
  /** Quantas das palavras procuradas estão aqui. Ordena o resultado. */
  peso: number;
};

export type Resultado = {
  procurei: string[];
  achados: Achado[];
  /** Quando nada bateu com TODAS as palavras e a busca foi afrouxada. */
  afrouxou: boolean;
  /** O que a busca não alcança, para ela não afirmar que não existe. */
  naoAlcanca: string | null;
};

/**
 * Procura, em níveis.
 *
 * Primeiro o que já virou lembrança; só depois as mensagens cruas. A ordem
 * importa: lembrança foi revisada, mensagem é o que alguém falou no meio de
 * uma conversa.
 */
export async function buscar(
  env: Env, agenteId: string, pergunta: string, opcoes: { conversaId?: string | null } = {},
): Promise<Resultado> {
  const palavras = palavrasDe(pergunta);
  if (!palavras.length) {
    return { procurei: [], achados: [], afrouxou: false, naoAlcanca: null };
  }

  const como = (col: string, junto: boolean) =>
    palavras.map((_, i) => `instr(${semAcentoSql(col)}, ?${i + 1}) > 0`).join(junto ? " AND " : " OR ");

  const nasLembrancas = async (junto: boolean): Promise<Achado[]> => {
    const [mem, dia, sobre, res] = await Promise.all([
      env.DB.prepare(
        `SELECT conteudo AS texto, created_at FROM agent_memories
          WHERE revisado = 1 AND (${como("conteudo", junto)}) LIMIT 20`,
      ).bind(...palavras).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT texto, created_at FROM agent_diario
          WHERE agent_id = ?${palavras.length + 1} AND (${como("texto", junto)}) LIMIT 20`,
      ).bind(...palavras, agenteId).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT texto, updated_at AS created_at FROM agent_sobre_ele
          WHERE agent_id = ?${palavras.length + 1} AND (${como("texto", junto)}) LIMIT 20`,
      ).bind(...palavras, agenteId).all<any>().catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT texto, dia AS created_at FROM agent_resumos
          WHERE agent_id = ?${palavras.length + 1} AND (${como("texto", junto)}) LIMIT 10`,
      ).bind(...palavras, agenteId).all<any>().catch(() => ({ results: [] })),
    ]);

    const juntar = (lista: any[], de: Achado["de"]): Achado[] =>
      (lista ?? []).map((l) => ({
        de, texto: String(l.texto), quando: String(l.created_at ?? "").slice(0, 10),
        peso: contarPalavras(l.texto, palavras),
      }));

    return [
      ...juntar(mem.results!, "lembranca"),
      ...juntar(dia.results!, "diario"),
      ...juntar(sobre.results!, "sobre-ele"),
      ...juntar(res.results!, "resumo"),
    ];
  };

  /* Nível 1: o que já virou lembrança, com todas as palavras juntas. */
  let achados = await nasLembrancas(true);
  let afrouxou = false;

  /* Nível 2: as mensagens cruas. Só se o nível 1 não serviu. */
  if (!achados.length) {
    const { results } = await env.DB.prepare(
      `SELECT m.body AS texto, m.media_leitura AS lido, m.created_at, m.direction
         FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE (?${palavras.length + 1} IS NULL OR m.conversation_id = ?${palavras.length + 1})
          AND (${como("COALESCE(m.body,'') || ' ' || COALESCE(m.media_leitura,'')", true)})
        ORDER BY m.created_at DESC LIMIT 12`,
    ).bind(...palavras, opcoes.conversaId ?? null).all<any>().catch(() => ({ results: [] }));

    achados = (results ?? []).map((m: any) => ({
      de: "conversa" as const,
      texto: String(m.texto || m.lido || ""),
      quando: String(m.created_at ?? "").slice(0, 10),
      peso: contarPalavras(`${m.texto ?? ""} ${m.lido ?? ""}`, palavras),
    })).filter((a) => a.texto);
  }

  /* Nível 3: afrouxa para QUALQUER palavra, e avisa que afrouxou. */
  if (!achados.length && palavras.length > 1) {
    achados = await nasLembrancas(false);
    afrouxou = achados.length > 0;
  }

  /* O que a busca não alcança: áudio sem transcrição. Ela precisa saber
   * disso para não afirmar que algo não existe. */
  const mudos = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM messages WHERE media_storage_key IS NOT NULL AND media_leitura IS NULL",
  ).first<{ n: number }>().catch(() => null);

  return {
    procurei: palavras,
    achados: achados.sort((a, b) => b.peso - a.peso || b.quando.localeCompare(a.quando)),
    afrouxou,
    naoAlcanca: Number(mudos?.n ?? 0)
      ? `${mudos!.n} áudios ou arquivos ainda não lidos não aparecem na busca`
      : null,
  };
}

function contarPalavras(texto: string, palavras: string[]): number {
  const t = semAcento(texto);
  return palavras.filter((p) => t.includes(p)).length;
}

/** O resultado virado texto, para entrar no que ela lê. */
export function comoTexto(r: Resultado, teto = TETO_DONO): string {
  if (!r.procurei.length) return "";

  if (!r.achados.length) {
    return [
      "## Procurei na memória",
      `Procurei por: ${r.procurei.join(", ")}.`,
      "**Não achei nada sobre isso.** Diga que não lembra e peça para ele contar.",
      "Não complete de cabeça nem invente o que poderia ter sido.",
      ...(r.naoAlcanca ? [`(${r.naoAlcanca}.)`] : []),
    ].join("\n");
  }

  const nome: Record<Achado["de"], string> = {
    lembranca: "lembrança", diario: "diário", "sobre-ele": "sobre ele",
    resumo: "resumo", conversa: "conversa antiga",
  };

  const linhas: string[] = ["## O que achei na memória", ""];
  let letras = 0;

  for (const a of r.achados.slice(0, teto.itens)) {
    const l = `- [${nome[a.de]}, ${a.quando}] ${a.texto}`;
    if (letras + l.length > teto.letras) break;
    linhas.push(l);
    letras += l.length;
  }

  if (r.afrouxou) {
    linhas.push("", "**Cuidado:** nada tinha todas as palavras juntas. Isto só tem algumas — confira se é mesmo o assunto antes de afirmar.");
  }
  /* O que a busca não alcança vai junto do resultado: sem isso ela afirma
   * que algo não existe quando na verdade não foi procurado. */
  if (r.naoAlcanca) linhas.push("", `(${r.naoAlcanca}.)`);

  linhas.push("", "Use para responder melhor, não para mostrar que lembra. Uma por vez, e só se ajudar.");
  return linhas.join("\n");
}
