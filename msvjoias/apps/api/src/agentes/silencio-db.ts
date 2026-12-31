/**
 * Onde o silêncio fica guardado.
 *
 * Separado de `silencio.ts` de propósito: lá mora a leitura do que ele
 * escreveu, que se testa sozinha, sem banco. Aqui só a gravação.
 */
import type { Env } from "../types";

/** Até quando ela está calada, ou null se não está. */
export async function silencioAtivo(env: Env): Promise<string | null> {
  const linha = await env.DB.prepare(
    "SELECT ate FROM aviso_silencio WHERE id = 1 AND ate > ?",
  ).bind(new Date().toISOString()).first<{ ate: string }>();
  return linha?.ate ?? null;
}

/** Ele mandou parar: grava até quando. */
export async function guardarSilencio(env: Env, minutos: number, motivo: string): Promise<void> {
  const agora = new Date();
  const ate = new Date(agora.getTime() + minutos * 60_000).toISOString();
  await env.DB.prepare(
    `INSERT INTO aviso_silencio (id, ate, motivo, created_at) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET ate = excluded.ate, motivo = excluded.motivo, created_at = excluded.created_at`,
  ).bind(ate, motivo.slice(0, 200), agora.toISOString()).run();
}

/** Ele mandou voltar. */
export async function soltarSilencio(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM aviso_silencio WHERE id = 1").run();
}
