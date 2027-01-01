/**
 * A autonomia em três níveis.
 *
 *   1  faz sozinha
 *   2  faz e avisa depois
 *   3  só com o sim dele
 *
 * O documento manda fazer esta parte POR ÚLTIMO, e o motivo é bom: dar
 * independência antes de as travas existirem é como soltar o freio de mão
 * numa ladeira para ver se o carro para.
 *
 * As decisões que eu não deixei configuráveis, e por quê:
 *
 * - **Ação que não está na tabela é nível 3.** O padrão é pedir, nunca
 *   fazer. Ação nova nasce precisando do sim.
 * - **Algumas estão PRESAS no 3, no código.** Dinheiro, anúncio, apagar,
 *   publicar, e-mail, permissão e nível não descem nem pela tela. Se
 *   descessem, bastaria uma tela mal clicada para a agente passar a cobrar
 *   cliente sozinha.
 * - **Na dúvida entre dois níveis, vale o mais alto.**
 */
import type { Env } from "../types";

/**
 * O que NUNCA desce do 3, aconteça o que acontecer.
 *
 * A lista é fechada e mora aqui, não no banco: o que está no banco alguém
 * edita, e o estrago de editar isto por engano é dinheiro saindo.
 */
export const PRESAS_NO_3 = new Set([
  "cobrar", "lancar", "baixar_cobranca", "alterar_lancamento", "gerar_proxima",
  "cobranca_automatica", "emitir_recibo",
  "criar_campanha", "mudar_campanha", "editar_campanha",
  "publicar", "comentar", "responder_comentario",
  "apagar", "enviar_email",
  "mudar_permissao", "mudar_nivel", "mudar_configuracao",
  "mensagem_ao_cliente",
]);

export type Nivel = 1 | 2 | 3;

export type Veredito =
  | { pode: true; nivel: 1 }
  | { pode: true; nivel: 2; avisar: true }
  | { pode: false; nivel: 3; motivo: string };

/** O estado geral da autonomia. */
export type Estado = {
  parada: boolean;
  ensaio: boolean;
  porDia: number;
  porPessoa: number;
};

export async function estadoDaAutonomia(env: Env): Promise<Estado> {
  const { results } = await env.DB.prepare(
    `SELECT key, value FROM settings WHERE key IN
      ('autonomia_parada','autonomia_ensaio','autonomia_por_dia','autonomia_por_pessoa')`,
  ).all<{ key: string; value: string }>().catch(() => ({ results: [] }));

  const v = (k: string, padrao: string) =>
    (results ?? []).find((r) => r.key === k)?.value ?? padrao;

  return {
    parada: v("autonomia_parada", "0") === "1",
    ensaio: v("autonomia_ensaio", "1") === "1",
    porDia: Number(v("autonomia_por_dia", "20")) || 20,
    porPessoa: Number(v("autonomia_por_pessoa", "3")) || 3,
  };
}

/**
 * Esta ação pode sair sozinha agora?
 *
 * A ordem das recusas é do mais forte para o mais fraco, porque a primeira
 * que bate é a que ele vê — e ele precisa ver a razão mais importante.
 */
export async function podeSozinha(
  env: Env, acao: string, paraQuem: string | null, agora = new Date(),
): Promise<Veredito> {
  const nome = String(acao ?? "").trim();

  /* 1. Presa no código. Nem a tabela nem a tela mudam isto. */
  if (PRESAS_NO_3.has(nome)) {
    return { pode: false, nivel: 3, motivo: "esta ação sempre espera o seu sim" };
  }

  const linha = await env.DB.prepare(
    "SELECT nivel, aprovado FROM acao_nivel WHERE acao = ?",
  ).bind(nome).first<{ nivel: number; aprovado: number }>().catch(() => null);

  /* 2. Não está na tabela: nível 3. O padrão é pedir. */
  if (!linha) {
    return { pode: false, nivel: 3, motivo: "não sei o nível desta ação, então pergunto" };
  }

  const nivel = Math.min(3, Math.max(1, Number(linha.nivel))) as Nivel;
  if (nivel === 3) return { pode: false, nivel: 3, motivo: "esta ação espera o seu sim" };

  /* 3. Nível 1 não tem teto nem ensaio: é o que ela já faz hoje. */
  if (nivel === 1) return { pode: true, nivel: 1 };

  /* 4. Nível 2 sem a aprovação dele continua pedindo. */
  if (!linha.aprovado) {
    return { pode: false, nivel: 3, motivo: "ainda não aprovada para sair sozinha" };
  }

  const estado = await estadoDaAutonomia(env);

  /* 5. "Para tudo": o nível 2 inteiro volta a pedir, na hora. */
  if (estado.parada) {
    return { pode: false, nivel: 3, motivo: "você mandou parar tudo; volto a pedir" };
  }

  /* 6. Semana de ensaio: anota o que TERIA feito, e pede assim mesmo. */
  if (estado.ensaio) {
    return { pode: false, nivel: 3, motivo: "ainda estamos no ensaio: anoto e pergunto" };
  }

  /* 7. Os tetos do dia. */
  const dia = new Date(agora.getTime() - 24 * 3_600_000).toISOString();

  const noDia = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM acao_feita WHERE nivel = 2 AND ensaio = 0 AND created_at >= ?",
  ).bind(dia).first<{ n: number }>().catch(() => null);

  if (Number(noDia?.n ?? 0) >= estado.porDia) {
    return { pode: false, nivel: 3, motivo: `já fiz ${noDia!.n} coisas sozinha hoje; volto a perguntar` };
  }

  if (paraQuem) {
    const naPessoa = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM acao_feita WHERE nivel = 2 AND ensaio = 0 AND para_quem = ? AND created_at >= ?",
    ).bind(paraQuem, dia).first<{ n: number }>().catch(() => null);

    if (Number(naPessoa?.n ?? 0) >= estado.porPessoa) {
      return { pode: false, nivel: 3, motivo: "já mexi nessa pessoa vezes demais hoje; pergunto antes" };
    }
  }

  /* 8. Duas falhas seguidas na mesma ação: volta para o 3. */
  const { results: ultimas } = await env.DB.prepare(
    "SELECT deu_certo FROM acao_feita WHERE acao = ? AND ensaio = 0 ORDER BY created_at DESC LIMIT 2",
  ).bind(nome).all<{ deu_certo: number }>().catch(() => ({ results: [] }));

  if ((ultimas ?? []).length === 2 && ultimas!.every((u) => !u.deu_certo)) {
    return { pode: false, nivel: 3, motivo: "essa ação falhou duas vezes seguidas; volto a perguntar" };
  }

  return { pode: true, nivel: 2, avisar: true };
}

/** Registra o que ela fez — ou o que teria feito, no ensaio. */
export async function registrar(
  env: Env,
  f: {
    agenteId: string | null; acao: string; nivel: number; paraQuem?: string | null;
    resumo: string; desfazer?: string | null; deuCerto?: boolean; erro?: string | null;
    ensaio?: boolean;
  },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO acao_feita (id, agent_id, acao, nivel, para_quem, resumo, desfazer, deu_certo, erro, ensaio, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), f.agenteId ?? null, f.acao, f.nivel, f.paraQuem ?? null,
    String(f.resumo).slice(0, 400), f.desfazer ?? null,
    f.deuCerto === false ? 0 : 1, f.erro ?? null, f.ensaio ? 1 : 0,
    new Date().toISOString(),
  ).run().catch(() => { /* registro não derruba a ação */ });
}

/**
 * O "para tudo".
 *
 * Vale escrito e em áudio, e age na hora. Não tem confirmação de propósito:
 * quem diz "para tudo" quer que pare agora, não que pergunte se é isso
 * mesmo.
 */
const PARA_TUDO = /\b(para tudo|pare tudo|parar tudo|para com tudo|chega|cancela tudo|nao faz mais nada|não faz mais nada)\b/i;

export function mandouPararTudo(texto: string): boolean {
  const t = String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return PARA_TUDO.test(t);
}

export async function pararTudo(env: Env, parar: boolean): Promise<void> {
  await env.DB.prepare(
    "UPDATE settings SET value = ?, updated_at = ? WHERE key = 'autonomia_parada'",
  ).bind(parar ? "1" : "0", new Date().toISOString()).run();
}

/** O aviso de nível 2: o que foi feito, para quem, e como desfazer. */
export function comoAvisar(f: { acao: string; paraQuem?: string | null; resumo: string; desfazer?: string | null }): string {
  const quem = f.paraQuem ? ` para ${f.paraQuem}` : "";
  return [
    `Fiz${quem}: ${f.resumo}`,
    f.desfazer
      ? `Se não era isso, dá para desfazer: ${f.desfazer}.`
      : "Isso não dá para desfazer.",
  ].join("\n");
}
