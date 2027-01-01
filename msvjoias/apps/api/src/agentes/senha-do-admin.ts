/**
 * A gaveta particular abre com a senha de ADMIN dele.
 *
 * Pedido em 01/01: *"a senha vai ser a mesma do sistema que eu uso como
 * admin para mim entrar... só eu tenho essa senha"*.
 *
 * O servidor NÃO consegue ler a senha de admin: ela mora embaralhada no
 * Supabase, e nem o Supabase a desembaralha. O que dá para fazer é
 * PERGUNTAR — "essa senha é a dele?" — e o Supabase responde sim ou não.
 *
 * Por que existe um PASSE no meio:
 *
 * A pergunta custa uma ida à internet. Fazê-la a cada carregamento da tela
 * seria lento, e mandar a senha de admin em todo pedido a faria passear por
 * log, cabeçalho e cache. Então ele digita UMA vez, o servidor pergunta, e
 * devolve um passe curto. A tela manda o passe.
 *
 * O passe:
 *
 * - vale por pouco tempo e some;
 * - é de UMA pessoa — passe dele não abre a gaveta para outro login;
 * - é guardado como hash, igual à senha. Quem abrir o banco vê letras.
 *
 * O que isto NÃO protege: quem souber a senha de admin dele. Mas esse já
 * entra no sistema inteiro — a gaveta não seria o elo fraco.
 */
import type { Env } from "../types";

/** Quanto tempo o passe vale, em minutos. */
export const PASSE_MINUTOS = 30;

/** Quantos erros antes de esperar, e por quanto. */
export const ERROS_ATE_ESPERAR = 5;
export const ESPERA_MIN = 10;

/**
 * Quem pode abrir.
 *
 * Eu tinha escrito "owner" e "admin" de cabeça. NÃO EXISTE "owner"
 * neste sistema: os papéis são master_admin, admin, gerente, gestor e
 * vendedor (`normalizeRole`, em middleware/auth.ts). O dono é
 * master_admin -- então eu o barrava antes de sequer perguntar a senha,
 * e ele não tinha como abrir digitando o que fosse.
 *
 * Há um teste que compara esta lista com a de lá, para eu não inventar
 * outro nome amanhã.
 */
export const PAPEIS_QUE_ABREM = ["master_admin", "admin"];

export type Dono = { id: string; email: string | null; role?: string };

export type Resultado =
  | { ok: true; passe: string; expiraEm: string }
  | { ok: false; motivo: string; esperar?: number };

async function hashDe(valor: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(valor));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Pergunta ao Supabase se a senha é daquela pessoa.
 *
 * Usa a chave ANÔNIMA de propósito, não a de serviço: esta rota é a de
 * login, e com a chave de serviço eu estaria usando um poder que não preciso
 * para responder sim ou não.
 */
async function ehASenhaDele(env: Env, email: string, senha: string): Promise<boolean> {
  const url = (env as any).SUPABASE_URL;
  const anon = (env as any).SUPABASE_ANON_KEY;
  if (!url || !anon) return false;

  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "content-type": "application/json" },
    body: JSON.stringify({ email, password: senha }),
  }).catch(() => null);

  return r?.ok === true;
}

/** Quantos erros recentes, para não deixar tentar sem parar. */
async function errosRecentes(env: Env): Promise<number> {
  const desde = new Date(Date.now() - ESPERA_MIN * 60_000).toISOString();
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM agent_evolucao
      WHERE tipo = 'nao_consegui' AND titulo = 'Senha da memória' AND created_at >= ?`,
  ).bind(desde).first<{ n: number }>().catch(() => null);
  return Number(r?.n ?? 0);
}

/**
 * Ele digitou a senha. Confere e, acertando, devolve o passe.
 *
 * Só o DONO abre: um atendente com login válido não entra na gaveta do que é
 * dele com a Mel, nem sabendo a própria senha.
 */
export async function abrirComSenhaDeAdmin(
  env: Env, dono: Dono | null, senha: string,
): Promise<Resultado> {
  if (!dono?.email) {
    return { ok: false, motivo: "Entre no sistema antes de abrir esta gaveta." };
  }
  if (dono.role && !PAPEIS_QUE_ABREM.includes(dono.role)) {
    /* A recusa não diz "você não é o dono": quem tentou já sabe quem é, e a
     * frase só ensinaria que existe algo ali para procurar. */
    return { ok: false, motivo: "Senha errada." };
  }
  if (!String(senha ?? "").trim()) {
    return { ok: false, motivo: "Digite a sua senha do sistema." };
  }

  if (await errosRecentes(env) >= ERROS_ATE_ESPERAR) {
    return { ok: false, motivo: `Muitas tentativas. Espere ${ESPERA_MIN} minutos.`, esperar: ESPERA_MIN };
  }

  if (!(await ehASenhaDele(env, dono.email, senha))) {
    /* Cada erro fica registrado: se alguém ficar tentando, ele vai saber. */
    const agora = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO agent_evolucao (id, agent_id, tipo, titulo, detalhe, created_at, updated_at)
       VALUES (?, NULL, 'nao_consegui', 'Senha da memória', 'Alguém errou a senha da gaveta particular.', ?, ?)`,
    ).bind(crypto.randomUUID(), agora, agora).run().catch(() => {});
    return { ok: false, motivo: "Senha errada." };
  }

  const passe = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
  const expiraEm = new Date(Date.now() + PASSE_MINUTOS * 60_000).toISOString();
  const agora = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO particular_passe (id, passe_hash, user_id, email, expira_em, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), await hashDe(passe), dono.id, dono.email, expiraEm, agora).run();

  /* Limpeza na mesma ida: passe vencido não serve para nada e só ocupa. */
  await env.DB.prepare("DELETE FROM particular_passe WHERE expira_em < ?")
    .bind(agora).run().catch(() => {});

  return { ok: true, passe, expiraEm };
}

/**
 * A gaveta está aberta para QUEM está pedindo?
 *
 * Confere o dono junto: passe roubado de um cabeçalho não abre a gaveta num
 * login que não é o daquela pessoa.
 */
export async function passeVale(env: Env, dono: Dono | null, passe: string): Promise<boolean> {
  const valor = String(passe ?? "").trim();
  if (!valor || !dono?.id) return false;

  const linha = await env.DB.prepare(
    "SELECT id, user_id FROM particular_passe WHERE passe_hash = ? AND expira_em > ? LIMIT 1",
  ).bind(await hashDe(valor), new Date().toISOString()).first<{ id: string; user_id: string }>()
    .catch(() => null);

  if (!linha) return false;
  if (linha.user_id !== dono.id) return false;

  await env.DB.prepare("UPDATE particular_passe SET usado_em = ? WHERE id = ?")
    .bind(new Date().toISOString(), linha.id).run().catch(() => {});
  return true;
}

/** Fecha tudo agora: todo passe dele deixa de valer. */
export async function fecharAgora(env: Env, dono: Dono | null): Promise<void> {
  if (!dono?.id) return;
  await env.DB.prepare("DELETE FROM particular_passe WHERE user_id = ?").bind(dono.id).run();
}
