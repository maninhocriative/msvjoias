/**
 * A chave de IA do agente, e o quanto ela custou.
 *
 * Pedido do Thiago em 31/12: ligar um cérebro de verdade, só na Mel.
 *
 * A chave NUNCA volta para a tela. Entra cifrada, e o que a tela recebe de
 * volta são os quatro últimos caracteres. Quem já viu a chave uma vez foi
 * quem a colou.
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { cifrar } from "../services/secret-crypto";
import {
  TETO_PADRAO_CENTS, chaveParece, custoEmCents, dentroDoTeto, dica,
  podeTerCerebro, resumoDoGasto,
} from "../agentes/cerebro-ia";

type Linha = {
  id: string; nome: string; atende_cliente: number;
  ia_ligada: number; ia_provedor: string | null; ia_modelo: string | null;
  ia_dica: string | null; ia_teto_dia_cents: number;
};

const achar = (env: Env, id: string) =>
  env.DB.prepare(
    `SELECT id, nome, atende_cliente, ia_ligada, ia_provedor, ia_modelo, ia_dica, ia_teto_dia_cents
       FROM agents WHERE id = ?`,
  ).bind(id).first<Linha>();

/** Começo do dia em Manaus (UTC-4), em ISO. */
function inicioDoDia(agora = new Date()): string {
  const manaus = new Date(agora.getTime() - 4 * 3_600_000);
  return new Date(Date.UTC(manaus.getUTCFullYear(), manaus.getUTCMonth(), manaus.getUTCDate()) + 4 * 3_600_000)
    .toISOString();
}

/** GET /agentes/:id/cerebro — o estado do cérebro e o gasto de hoje. */
export async function handleVerCerebro(env: Env, id: string): Promise<Response> {
  const a = await achar(env, id);
  if (!a) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  const permissao = podeTerCerebro(a);
  const desde = inicioDoDia();

  const [hoje, mes, precos] = await Promise.all([
    env.DB.prepare(
      `SELECT COALESCE(SUM(custo_cents),0) AS cents, COUNT(*) AS n,
              COALESCE(SUM(tokens_entrada),0) AS entrada, COALESCE(SUM(tokens_saida),0) AS saida
         FROM agent_ia_uso WHERE agent_id = ? AND created_at >= ?`,
    ).bind(id, desde).first<any>(),
    env.DB.prepare(
      `SELECT COALESCE(SUM(custo_cents),0) AS cents, COUNT(*) AS n
         FROM agent_ia_uso WHERE agent_id = ? AND created_at >= ?`,
    ).bind(id, desde.slice(0, 8) + "01T00:00:00.000Z").first<any>(),
    env.DB.prepare("SELECT modelo, entrada_1m, saida_1m, apelido FROM ia_precos ORDER BY entrada_1m").all<any>(),
  ]);

  const centsHoje = Number(hoje?.cents ?? 0);
  const teto = dentroDoTeto(centsHoje, Number(a.ia_teto_dia_cents ?? 0));

  return jsonResponse({
    pode: permissao.pode,
    ...(permissao.pode ? {} : { porQue: permissao.motivo }),
    ligada: Boolean(a.ia_ligada),
    provedor: a.ia_provedor,
    modelo: a.ia_modelo,
    /* Só os quatro últimos. A chave não volta nunca. */
    chaveDica: a.ia_dica,
    temChave: Boolean(a.ia_dica),
    tetoDiaCents: Number(a.ia_teto_dia_cents ?? 0),
    tetoBatido: !teto.pode,
    ...(teto.pode ? {} : { tetoMotivo: teto.motivo }),
    hoje: {
      ...resumoDoGasto(centsHoje, Number(hoje?.n ?? 0), null),
      tokensEntrada: Number(hoje?.entrada ?? 0),
      tokensSaida: Number(hoje?.saida ?? 0),
    },
    mes: resumoDoGasto(Number(mes?.cents ?? 0), Number(mes?.n ?? 0), null),
    precos: precos.results ?? [],
  });
}

/** PUT /agentes/:id/cerebro — liga, desliga, troca modelo, teto ou chave. */
export async function handleGravarCerebro(
  env: Env, id: string, request: Request,
): Promise<Response> {
  const a = await achar(env, id);
  if (!a) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  /* Conferido aqui, e não só na tela: entre abrir o card e salvar, alguém
   * pode ter marcado a agente como atendente de cliente. */
  const permissao = podeTerCerebro(a);
  if (!permissao.pode) return jsonResponse({ error: permissao.motivo }, { status: 409 });

  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const campos: string[] = [];
  const params: unknown[] = [];

  if (typeof corpo.chave === "string" && corpo.chave.trim()) {
    const v = chaveParece(corpo.chave);
    if (!v.pode) return jsonResponse({ error: v.motivo }, { status: 422 });

    const mestra = (env as any).SECRETS_MASTER_KEY as string | undefined;
    if (!mestra) {
      return jsonResponse({
        error: "O cofre do sistema não está configurado, e eu não guardo chave em texto aberto.",
      }, { status: 503 });
    }
    const chave = corpo.chave.trim();
    campos.push("ia_chave_cifrada = ?", "ia_dica = ?", "ia_provedor = ?");
    params.push(await cifrar(mestra, chave), dica(chave), "openai");
  }

  /* Apagar a chave é um gesto próprio, e não "salvar vazio": salvar vazio
   * por engano apagaria a chave sem ninguém pedir. */
  if (corpo.apagarChave === true) {
    campos.push("ia_chave_cifrada = NULL", "ia_dica = NULL", "ia_ligada = 0");
  }

  if (corpo.modelo !== undefined) {
    campos.push("ia_modelo = ?");
    params.push(String(corpo.modelo).trim() || null);
  }

  if (corpo.tetoDiaCents !== undefined) {
    const n = Math.max(0, Math.round(Number(corpo.tetoDiaCents)));
    campos.push("ia_teto_dia_cents = ?");
    params.push(Number.isFinite(n) ? n : TETO_PADRAO_CENTS);
  }

  if (corpo.ligada !== undefined) {
    /* Ligar sem chave e sem modelo deixaria a agente achando que pensa. */
    if (corpo.ligada) {
      const temChave = corpo.chave ? true : Boolean(a.ia_dica);
      const temModelo = corpo.modelo !== undefined ? Boolean(String(corpo.modelo).trim()) : Boolean(a.ia_modelo);
      if (!temChave) return jsonResponse({ error: "Cole a chave antes de ligar o cérebro." }, { status: 422 });
      if (!temModelo) return jsonResponse({ error: "Escolha o modelo antes de ligar o cérebro." }, { status: 422 });
    }
    campos.push("ia_ligada = ?");
    params.push(corpo.ligada ? 1 : 0);
  }

  if (!campos.length) return jsonResponse({ error: "Nada para mudar." }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(new Date().toISOString(), id);
  await env.DB.prepare(`UPDATE agents SET ${campos.join(", ")} WHERE id = ?`).bind(...params).run();

  return handleVerCerebro(env, id);
}

/**
 * Registra uma chamada no medidor.
 *
 * Chamada sempre, inclusive quando deu erro: o gasto de uma chamada que
 * falhou no meio continua sendo gasto, e esconder isso faz a conta da tela
 * divergir da fatura.
 */
export async function anotarUso(
  env: Env,
  uso: { agentId: string; modelo: string | null; entrada: number; saida: number; paraQue: string; erro?: string },
): Promise<void> {
  const preco = uso.modelo
    ? await env.DB.prepare("SELECT entrada_1m, saida_1m FROM ia_precos WHERE modelo = ?")
        .bind(uso.modelo).first<{ entrada_1m: number; saida_1m: number }>()
    : null;

  await env.DB.prepare(
    `INSERT INTO agent_ia_uso (id, agent_id, modelo, tokens_entrada, tokens_saida, custo_cents, para_que, erro, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), uso.agentId, uso.modelo ?? null,
    uso.entrada, uso.saida, custoEmCents(uso.entrada, uso.saida, preco),
    uso.paraQue, uso.erro ?? null, new Date().toISOString(),
  ).run();
}
