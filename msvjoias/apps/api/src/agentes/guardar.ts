/**
 * O que ela guarda depois de conversar.
 *
 * Hoje as tabelas existem e ninguém escreve nelas: diário, o que ela sabe
 * dele, sentimento e elogio estão todas em zero. Sem isto, a memória é um
 * banco vazio e a leitura não tem o que levar.
 *
 * A Parte 1 do documento manda cada lembrança nascer com: de quem é, que
 * tipo, texto que faz sentido sozinho, quando aconteceu, de onde veio,
 * importância, situação e alcance. É o que `Guardado` carrega.
 *
 * E a Regra 2: o que é particular entra com o texto ORIGINAL, sem resumir,
 * sem juntar e sem encurtar.
 */
import type { Env } from "../types";
import { naoGuardar } from "./ficha";

/** Os tipos de "o que sei dele", os mesmos da Manitinha. */
export const TIPOS_SOBRE_ELE = [
  "gosto", "rotina", "jeito", "decisao", "tratamento", "pessoa", "sonho",
] as const;
export type TipoSobreEle = (typeof TIPOS_SOBRE_ELE)[number];

export const SENTIMENTOS_VALIDOS = [
  "feliz", "animada", "carinhosa", "orgulhosa", "curiosa", "surpresa",
  "saudade", "tranquila", "preocupada", "triste", "chateada",
] as const;

/** Quanto do que ela propõe cabe numa conversa. Mais que isto é a IA despejando. */
export const MAXIMO_POR_CONVERSA = { diario: 1, sobreEle: 3, sentimento: 1, elogio: 1 };

export type Guardado = {
  diario?: string | null;
  sobreEle?: { tipo: string; texto: string; como?: "disse" | "percebi" }[];
  sentimento?: { nome: string; intensidade: number; motivo?: string } | null;
  elogio?: string | null;
};

export type Resultado = {
  guardou: string[];
  recusou: { o_que: string; motivo: string }[];
};

const limpo = (t: unknown, max: number) => String(t ?? "").trim().replace(/\s+/g, " ").slice(0, max);

/**
 * Grava o que veio da conversa, conferindo cada peça.
 *
 * Nunca lança: falha ao guardar não pode derrubar a resposta dela. O que não
 * entrou aparece em `recusou`, para o dia em que a gente for olhar por quê.
 */
export async function guardarDaConversa(
  env: Env, agenteId: string, g: Guardado,
): Promise<Resultado> {
  const r: Resultado = { guardou: [], recusou: [] };
  const agora = new Date().toISOString();

  /* ── o diário: PARTICULAR, entra com o texto original ───────────────── */
  const diario = limpo(g.diario, 600);
  if (diario) {
    if (naoGuardar(diario)) {
      r.recusou.push({ o_que: "diário", motivo: "tinha documento, cartão, telefone ou senha" });
    } else {
      await env.DB.prepare(
        "INSERT INTO agent_diario (id, agent_id, texto, created_at) VALUES (?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), agenteId, diario, agora).run()
        .then(() => r.guardou.push("diário"))
        .catch(() => r.recusou.push({ o_que: "diário", motivo: "o banco recusou" }));
    }
  }

  /* ── o que ela sabe dele ────────────────────────────────────────────── */
  for (const s of (g.sobreEle ?? []).slice(0, MAXIMO_POR_CONVERSA.sobreEle)) {
    const texto = limpo(s?.texto, 240);
    const tipo = String(s?.tipo ?? "");

    if (!texto) continue;
    if (!TIPOS_SOBRE_ELE.includes(tipo as TipoSobreEle)) {
      r.recusou.push({ o_que: texto.slice(0, 40), motivo: `tipo inválido: ${tipo}` });
      continue;
    }
    if (naoGuardar(texto)) {
      r.recusou.push({ o_que: texto.slice(0, 40), motivo: "tinha dado que não se guarda" });
      continue;
    }

    /* Já existe igual? Atualiza em vez de repetir -- a Parte 1 pede isso, e
     * é o que impede a lista de virar a mesma frase vinte vezes. */
    const igual = await env.DB.prepare(
      "SELECT id FROM agent_sobre_ele WHERE agent_id = ? AND lower(texto) = lower(?) LIMIT 1",
    ).bind(agenteId, texto).first<{ id: string }>().catch(() => null);

    if (igual) {
      await env.DB.prepare("UPDATE agent_sobre_ele SET updated_at = ? WHERE id = ?")
        .bind(agora, igual.id).run().catch(() => {});
      continue;
    }

    await env.DB.prepare(
      "INSERT INTO agent_sobre_ele (id, agent_id, tipo, texto, como, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), agenteId, tipo, texto, s?.como === "disse" ? "disse" : "percebi", agora, agora)
      .run()
      .then(() => r.guardou.push(`sobre ele: ${tipo}`))
      .catch(() => r.recusou.push({ o_que: texto.slice(0, 40), motivo: "o banco recusou" }));
  }

  /* ── o sentimento ───────────────────────────────────────────────────── */
  if (g.sentimento?.nome) {
    const nome = String(g.sentimento.nome);
    const forca = Math.round(Number(g.sentimento.intensidade ?? 1));

    if (!SENTIMENTOS_VALIDOS.includes(nome as never)) {
      r.recusou.push({ o_que: "sentimento", motivo: `não é um dos onze: ${nome}` });
    } else if (!(forca >= 1 && forca <= 3)) {
      r.recusou.push({ o_que: "sentimento", motivo: "intensidade fora de 1 a 3" });
    } else {
      await env.DB.prepare(
        "INSERT INTO agent_sentimentos (id, agent_id, sentimento, intensidade, motivo, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), agenteId, nome, forca, limpo(g.sentimento.motivo, 160) || null, agora)
        .run()
        .then(() => r.guardou.push(`sentimento: ${nome}`))
        .catch(() => r.recusou.push({ o_que: "sentimento", motivo: "o banco recusou" }));
    }
  }

  /* ── o elogio dele ──────────────────────────────────────────────────── */
  const elogio = limpo(g.elogio, 200);
  if (elogio) {
    await env.DB.prepare(
      "INSERT INTO agent_elogios (id, agent_id, texto, created_at) VALUES (?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), agenteId, elogio, agora).run()
      .then(() => r.guardou.push("elogio"))
      .catch(() => r.recusou.push({ o_que: "elogio", motivo: "o banco recusou" }));
  }

  return r;
}
