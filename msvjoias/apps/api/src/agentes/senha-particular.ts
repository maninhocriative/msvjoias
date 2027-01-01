/**
 * A senha da gaveta particular.
 *
 * Pedido dele: o diário e o que é só dos dois não podem abrir com um clique.
 * Alguém com o CRM aberto na mesa não pode ler aquilo.
 *
 * Guardada como HASH, com salt, nunca em texto. Quem abrir o banco vê uma
 * linha de letras — não a senha.
 *
 * O que esta senha NÃO é: login. Ele já entrou no sistema para chegar aqui.
 * É a segunda porta, da mesma natureza do cofre de um escritório: protege de
 * quem passa, não de quem invade.
 */
import type { Env } from "../types";

/** Quantas tentativas erradas antes de esperar. */
export const ERROS_ATE_ESPERAR = 5;
/** Quanto esperar depois disso, em minutos. */
export const ESPERA_MIN = 10;

const ITERACOES = 120_000;

async function derivar(senha: string, salt: string): Promise<string> {
  const base = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: ITERACOES, hash: "SHA-256" },
    base, 256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ler(env: Env): Promise<{ hash: string; salt: string; minutos: number }> {
  const { results } = await env.DB.prepare(
    `SELECT key, value FROM settings WHERE key IN
      ('particular_senha_hash','particular_senha_salt','particular_minutos')`,
  ).all<{ key: string; value: string }>().catch(() => ({ results: [] }));

  const v = (k: string, p = "") => (results ?? []).find((r) => r.key === k)?.value ?? p;
  return { hash: v("particular_senha_hash"), salt: v("particular_senha_salt"), minutos: Number(v("particular_minutos", "20")) || 20 };
}

export async function temSenha(env: Env): Promise<boolean> {
  return Boolean((await ler(env)).hash);
}

/** Cria ou troca. Trocar exige a senha de agora — senão qualquer um troca. */
export async function definir(
  env: Env, nova: string, atual?: string,
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const n = String(nova ?? "").trim();
  if (n.length < 4) return { ok: false, motivo: "A senha precisa de pelo menos 4 caracteres." };

  const guardada = await ler(env);
  if (guardada.hash) {
    const confere = await conferir(env, String(atual ?? ""));
    if (!confere.ok) return { ok: false, motivo: "A senha de agora não confere." };
  }

  const salt = crypto.randomUUID();
  const hash = await derivar(n, salt);
  const agora = new Date().toISOString();

  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'particular_senha_hash'").bind(hash, agora),
    env.DB.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'particular_senha_salt'").bind(salt, agora),
  ]);
  return { ok: true };
}

export type Conferencia =
  | { ok: true; ate: string }
  | { ok: false; motivo: string; esperar?: number };

/**
 * Confere e abre por um tempo.
 *
 * Sem senha definida, a gaveta fica aberta — mas a tela avisa que não há
 * senha. Trancar antes de ele escolher uma o deixaria de fora da própria
 * memória.
 */
export async function conferir(env: Env, senha: string): Promise<Conferencia> {
  const g = await ler(env);
  if (!g.hash) return { ok: true, ate: new Date(Date.now() + g.minutos * 60_000).toISOString() };

  /* Erro demais, espera. Sem isto, dá para tentar a senha sem parar. */
  const desde = new Date(Date.now() - ESPERA_MIN * 60_000).toISOString();
  const erros = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM agent_evolucao WHERE tipo = 'nao_consegui' AND titulo = 'Senha da memória' AND created_at >= ?",
  ).bind(desde).first<{ n: number }>().catch(() => null);

  if (Number(erros?.n ?? 0) >= ERROS_ATE_ESPERAR) {
    return { ok: false, motivo: `Muitas tentativas. Espere ${ESPERA_MIN} minutos.`, esperar: ESPERA_MIN };
  }

  const hash = await derivar(String(senha ?? ""), g.salt);
  if (hash !== g.hash) {
    /* Cada erro fica registrado: se alguém ficar tentando, ele vai saber. */
    await env.DB.prepare(
      `INSERT INTO agent_evolucao (id, agent_id, tipo, titulo, detalhe, created_at, updated_at)
       VALUES (?, NULL, 'nao_consegui', 'Senha da memória', 'Alguém errou a senha da gaveta particular.', ?, ?)`,
    ).bind(crypto.randomUUID(), new Date().toISOString(), new Date().toISOString()).run().catch(() => {});
    return { ok: false, motivo: "Senha errada." };
  }

  return { ok: true, ate: new Date(Date.now() + g.minutos * 60_000).toISOString() };
}
