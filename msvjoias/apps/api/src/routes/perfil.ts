/**
 * A tela do perfil do negócio.
 *
 * Sem ela, a tabela existe e ninguém alcança — que é exatamente o erro que
 * eu já cometi com a memória: tabelas criadas, nada escrevendo nelas e
 * nenhuma tela mostrando. Ele reclamou com razão: *"cadê a memória?"*.
 *
 * Esta é a tela que transforma a Luna em PRODUTO. Quem compra não fala
 * comigo: abre esta página, preenche o negócio dele e a agente passa a
 * atender daquele jeito. Sem uma linha de código trocada.
 *
 * O que esta rota recusa de propósito:
 *
 * - não aceita campo que não existe na tabela (o resto é ignorado, não erra)
 * - não deixa a agente sem nome nem o horário invertido
 * - não apaga resposta: desliga, para o dono poder voltar atrás
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { lerPerfil, oQueFalta, type Perfil } from "../agentes/perfil-do-negocio";

/** Os campos de texto que a tela manda. Nada fora desta lista entra. */
export const CAMPOS_TEXTO = [
  "nome", "ramo", "cidade", "agente_nome", "tom",
  "horario", "endereco", "entrega", "pagamento", "garantia", "trocas",
  "nunca_prometa", "chamar_humano", "nao_fazemos",
] as const;

export const TONS_VALIDOS = ["proximo", "neutro", "formal"] as const;

const LIMITE = 1200;

export type Recusa = { ok: false; motivo: string };
export type Aceite = { ok: true; campos: Record<string, string | number> };

/**
 * Confere o que a tela mandou.
 *
 * A trava que importa: horário de atendimento invertido. Com `de` maior que
 * `ate` ela ficaria "fora do horário" o dia inteiro, e nunca prometeria
 * resposta de gente a ninguém. Bug silencioso, e o dono só descobriria pelo
 * cliente reclamando.
 */
export function conferirPerfil(corpo: unknown): Recusa | Aceite {
  if (!corpo || typeof corpo !== "object") {
    return { ok: false, motivo: "Mande os campos do perfil." };
  }
  const c = corpo as Record<string, unknown>;
  const campos: Record<string, string | number> = {};

  for (const campo of CAMPOS_TEXTO) {
    if (!(campo in c)) continue;
    const v = c[campo];
    if (typeof v !== "string") return { ok: false, motivo: `O campo ${campo} tem de ser texto.` };
    if (v.length > LIMITE) return { ok: false, motivo: `O campo ${campo} passou de ${LIMITE} letras.` };
    campos[campo] = v.trim();
  }

  if (campos.tom !== undefined && !TONS_VALIDOS.includes(campos.tom as never)) {
    return { ok: false, motivo: `Tom desconhecido: ${campos.tom}. Use próximo, neutro ou formal.` };
  }
  if (campos.agente_nome !== undefined && campos.agente_nome === "") {
    return { ok: false, motivo: "A agente precisa de um nome: é como ela se apresenta." };
  }

  for (const campo of ["atende_de", "atende_ate"] as const) {
    if (!(campo in c)) continue;
    const n = Number(c[campo]);
    if (!Number.isInteger(n) || n < 0 || n > 23) {
      return { ok: false, motivo: `O campo ${campo} tem de ser uma hora de 0 a 23.` };
    }
    campos[campo] = n;
  }

  const de = campos.atende_de, ate = campos.atende_ate;
  if (typeof de === "number" && typeof ate === "number" && de >= ate) {
    return {
      ok: false,
      motivo: "O horário de atendimento está invertido: a hora de abrir tem de vir antes da de fechar.",
    };
  }

  if (Object.keys(campos).length === 0) {
    return { ok: false, motivo: "Nenhum campo conhecido veio no pedido." };
  }
  return { ok: true, campos };
}

/** GET /perfil-negocio — o perfil, as respostas e o que ainda falta. */
export async function handleVerPerfil(env: Env): Promise<Response> {
  const { perfil, respostas } = await lerPerfil(env);

  const todas = await env.DB.prepare(
    "SELECT id, pergunta, resposta, usada, ligada FROM perfil_resposta ORDER BY ligada DESC, usada DESC, created_at DESC LIMIT 200",
  ).all<{ id: string; pergunta: string; resposta: string; usada: number; ligada: number }>()
    .catch(() => ({ results: [] }));

  return jsonResponse({
    perfil,
    respostas: todas.results ?? [],
    emUso: respostas.length,
    falta: oQueFalta(perfil),
    tons: TONS_VALIDOS,
  });
}

/** PUT /perfil-negocio — salva só o que a tela mandou. */
export async function handleSalvarPerfil(env: Env, request: Request): Promise<Response> {
  const corpo = await request.json().catch(() => null);
  const conferido = conferirPerfil(corpo);
  if (!conferido.ok) return jsonResponse({ error: conferido.motivo }, { status: 400 });

  const chaves = Object.keys(conferido.campos);
  const sets = chaves.map((k) => `${k} = ?`).join(", ");
  const valores = chaves.map((k) => conferido.campos[k]!);

  await env.DB.prepare(
    `INSERT INTO perfil_negocio (id, atualizado_em) VALUES (1, datetime('now'))
     ON CONFLICT(id) DO NOTHING`,
  ).run();

  await env.DB.prepare(
    `UPDATE perfil_negocio SET ${sets}, atualizado_em = datetime('now') WHERE id = 1`,
  ).bind(...valores).run();

  const { perfil } = await lerPerfil(env);
  return jsonResponse({ ok: true, perfil, falta: oQueFalta(perfil) });
}

/** POST /perfil-negocio/respostas — o dono ensina o negócio dele. */
export async function handleNovaResposta(env: Env, request: Request): Promise<Response> {
  const corpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const pergunta = typeof corpo?.pergunta === "string" ? corpo.pergunta.trim() : "";
  const resposta = typeof corpo?.resposta === "string" ? corpo.resposta.trim() : "";

  if (!pergunta) return jsonResponse({ error: "Escreva a pergunta que os clientes fazem." }, { status: 400 });
  if (!resposta) return jsonResponse({ error: "Escreva a resposta, com as suas palavras." }, { status: 400 });
  if (pergunta.length > 300 || resposta.length > LIMITE) {
    return jsonResponse({ error: "Pergunta ou resposta grande demais." }, { status: 400 });
  }

  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO perfil_resposta (id, pergunta, resposta, created_at, updated_at)
     VALUES (?, ?, ?, datetime('now'), datetime('now'))`,
  ).bind(id, pergunta, resposta).run();

  return jsonResponse({ ok: true, id });
}

/** PATCH /perfil-negocio/respostas/:id — corrigir ou desligar. */
export async function handleMudarResposta(env: Env, id: string, request: Request): Promise<Response> {
  const corpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const sets: string[] = [];
  const valores: (string | number)[] = [];

  if (typeof corpo?.pergunta === "string" && corpo.pergunta.trim()) {
    sets.push("pergunta = ?"); valores.push(corpo.pergunta.trim());
  }
  if (typeof corpo?.resposta === "string" && corpo.resposta.trim()) {
    sets.push("resposta = ?"); valores.push(corpo.resposta.trim());
  }
  if (typeof corpo?.ligada === "boolean") {
    sets.push("ligada = ?"); valores.push(corpo.ligada ? 1 : 0);
  }
  if (sets.length === 0) return jsonResponse({ error: "Nada para mudar." }, { status: 400 });

  const r = await env.DB.prepare(
    `UPDATE perfil_resposta SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`,
  ).bind(...valores, id).run();

  if (!r.meta?.changes) return jsonResponse({ error: "Resposta não encontrada." }, { status: 404 });
  return jsonResponse({ ok: true });
}
