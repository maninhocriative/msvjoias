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
export const MAXIMO_POR_CONVERSA = { diario: 1, sobreEle: 3, sentimento: 1, elogio: 1, pendencias: 3, assuntos: 2, evolucao: 2 };

export type Guardado = {
  diario?: string | null;
  sobreEle?: { tipo: string; texto: string; como?: "disse" | "percebi" }[];
  sentimento?: { nome: string; intensidade: number; motivo?: string } | null;
  elogio?: string | null;
  /* O que ficou para depois. A tabela era lida em TRÊS lugares e
   * ninguém escrevia nela: ela via "nada pendente" para sempre. */
  pendencias?: { o_que: string; depende_de?: string; prazo?: string }[];
  /* O que atravessa dias: uma campanha, um pedido, uma obra. */
  assuntos?: { titulo: string; falta?: string; situacao?: string }[];
  /* Como ela melhora. A tabela existia e só recebia falha de sistema:
   * o que ELE apontou e o que ela não conseguiu fazer nunca entravam,
   * que é justamente o que faz ela deixar de repetir. */
  evolucao?: { tipo: string; titulo: string; detalhe?: string; licao?: string }[];
};

export type Resultado = {
  guardou: string[];
  recusou: { o_que: string; motivo: string }[];
};

export const DEPENDE_DE = ["loja", "cliente", "outro"];
export const SITUACOES = ["aberto", "concluido", "cancelado"];
export const TIPOS_EVOLUCAO = ["errei", "nao_consegui", "aprendi"];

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

  /* ── o que ficou para depois ─────────────────────────────────────────
   *
   * Esta tabela era lida em TRÊS lugares -- a ficha, o resumo do dia e a
   * tela -- e NINGUÉM escrevia nela. Ela via "nada pendente" para sempre,
   * e nunca daria para saber pelo comportamento: parecia só um dia calmo.
   *
   * Não repete: o mesmo "o que" aberto só entra uma vez. */
  for (const pe of (g.pendencias ?? []).slice(0, MAXIMO_POR_CONVERSA.pendencias)) {
    const o_que = limpo(pe?.o_que, 120);
    if (!o_que) continue;

    if (naoGuardar(o_que)) {
      r.recusou.push({ o_que: o_que.slice(0, 40), motivo: "tinha dado que não se guarda" });
      continue;
    }

    const depende = DEPENDE_DE.includes(String(pe?.depende_de)) ? String(pe!.depende_de) : "loja";
    /* Prazo só se for data de verdade: texto no lugar da data faria a
     * ordenação por prazo colocar "semana que vem" antes de hoje. */
    const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(pe?.prazo ?? "")) ? String(pe!.prazo) : null;

    const repetida = await env.DB.prepare(
      "SELECT id FROM agent_pendencias WHERE situacao = 'aberta' AND lower(o_que) = lower(?) LIMIT 1",
    ).bind(o_que).first<{ id: string }>().catch(() => null);
    if (repetida) continue;

    await env.DB.prepare(
      `INSERT INTO agent_pendencias (id, o_que, depende_de, prazo, situacao, criado_por, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'aberta', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), o_que, depende, prazo, agenteId, agora, agora).run()
      .then(() => r.guardou.push("pendência"))
      .catch(() => r.recusou.push({ o_que: o_que.slice(0, 40), motivo: "o banco recusou" }));
  }

  /* ── o que atravessa dias ────────────────────────────────────────────
   *
   * Assunto é diferente de pendência: a pendência é uma tarefa que fecha,
   * o assunto é a campanha, o pedido, a obra -- volta amanhã e depois.
   *
   * O MESMO título ATUALIZA, não duplica. Sem isso, a mesma campanha
   * viraria trinta linhas em um mês e a leitura dela ficaria inútil. */
  for (const as of (g.assuntos ?? []).slice(0, MAXIMO_POR_CONVERSA.assuntos)) {
    const titulo = limpo(as?.titulo, 80);
    if (!titulo) continue;

    const falta = limpo(as?.falta, 200) || null;
    const situacao = SITUACOES.includes(String(as?.situacao)) ? String(as!.situacao) : "aberto";

    const ja = await env.DB.prepare(
      "SELECT id FROM agent_assuntos WHERE agent_id = ? AND lower(titulo) = lower(?) LIMIT 1",
    ).bind(agenteId, titulo).first<{ id: string }>().catch(() => null);

    if (ja) {
      await env.DB.prepare(
        "UPDATE agent_assuntos SET falta = COALESCE(?, falta), situacao = ?, updated_at = ? WHERE id = ?",
      ).bind(falta, situacao, agora, ja.id).run()
        .then(() => r.guardou.push(`assunto: ${titulo}`))
        .catch(() => r.recusou.push({ o_que: titulo, motivo: "o banco recusou" }));
      continue;
    }

    await env.DB.prepare(
      `INSERT INTO agent_assuntos (id, agent_id, titulo, falta, situacao, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), agenteId, titulo, falta, situacao, agora, agora).run()
      .then(() => r.guardou.push(`assunto: ${titulo}`))
      .catch(() => r.recusou.push({ o_que: titulo, motivo: "o banco recusou" }));
  }
  /* ── como ela melhora ───────────────────────────────────────────────
   *
   * O documento é claro: ela anota o que ELE apontou e o que ela NÃO
   * conseguiu fazer. Até aqui a tabela só recebia falha de sistema, e
   * a tela "O que falhou" mostrava quase nada -- parecendo uma agente
   * que nunca erra, que é o contrário de uma que aprende.
   *
   * O título é de propósito GERAL e sem nome de cliente: é o que faz a
   * lição servir da próxima vez, com outra pessoa. */
  for (const ev of (g.evolucao ?? []).slice(0, MAXIMO_POR_CONVERSA.evolucao)) {
    const titulo = limpo(ev?.titulo, 100);
    const tipo = String(ev?.tipo ?? "");
    if (!titulo) continue;

    if (!TIPOS_EVOLUCAO.includes(tipo)) {
      r.recusou.push({ o_que: titulo.slice(0, 40), motivo: `tipo inválido: ${tipo}` });
      continue;
    }
    if (naoGuardar(titulo)) {
      r.recusou.push({ o_que: titulo.slice(0, 40), motivo: "tinha dado que não se guarda" });
      continue;
    }

    const detalhe = limpo(ev?.detalhe, 300) || null;
    const licao = limpo(ev?.licao, 300) || null;

    /* "aprendi" sobre algo já anotado RESOLVE o antigo em vez de virar
     * linha nova. Senão a tela acumula o erro e a correção lado a lado,
     * e ele não sabe qual vale. */
    if (tipo === "aprendi") {
      const antigo = await env.DB.prepare(
        "SELECT id FROM agent_evolucao WHERE agent_id = ? AND resolvido = 0 AND lower(titulo) = lower(?) LIMIT 1",
      ).bind(agenteId, titulo).first<{ id: string }>().catch(() => null);
      if (antigo) {
        await env.DB.prepare(
          "UPDATE agent_evolucao SET resolvido = 1, licao = COALESCE(?, licao), updated_at = ? WHERE id = ?",
        ).bind(licao, agora, antigo.id).run()
          .then(() => r.guardou.push(`aprendi: ${titulo}`))
          .catch(() => r.recusou.push({ o_que: titulo, motivo: "o banco recusou" }));
        continue;
      }
    }

    const repetido = await env.DB.prepare(
      "SELECT id FROM agent_evolucao WHERE agent_id = ? AND tipo = ? AND lower(titulo) = lower(?) AND resolvido = 0 LIMIT 1",
    ).bind(agenteId, tipo, titulo).first<{ id: string }>().catch(() => null);
    if (repetido) continue;

    await env.DB.prepare(
      `INSERT INTO agent_evolucao (id, agent_id, tipo, titulo, detalhe, licao, resolvido, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), agenteId, tipo, titulo, detalhe, licao, tipo === "aprendi" ? 1 : 0, agora, agora)
      .run()
      .then(() => r.guardou.push(`${tipo}: ${titulo}`))
      .catch(() => r.recusou.push({ o_que: titulo, motivo: "o banco recusou" }));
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
