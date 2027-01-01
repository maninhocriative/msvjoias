/**
 * A blindagem, ligada ao banco.
 *
 * `blindagem.ts` tem as regras e se testa sozinho. Aqui mora o que ela
 * precisa do D1: o cofre do que é só dos dois, para comparar trecho a
 * trecho.
 *
 * Por que isto não existia: eu escrevi a conferência ontem, com teste, e
 * nunca a liguei em caminho nenhum. Trava com teste e sem chamador é trava
 * que não barra nada -- já aconteceu neste projeto, e aconteceu de novo.
 */
import type { Env } from "../types";
import { conferirSigilo, type Resultado } from "./blindagem";

/** Quanto do cofre entra na comparação. Acima disto, a consulta pesa mais do que ajuda. */
const TETO_DO_COFRE = 400;

/**
 * O que é só dos dois: diário, o que ela sabe dele, e as memórias internas.
 *
 * Memória `interno = 1` é o que ela sabe e não repete ao cliente — mesma
 * natureza do diário, e entra no cofre pelo mesmo motivo.
 */
export async function cofreDoDono(env: Env): Promise<{ textos: string[] }> {
  const [diario, sobreEle, internas] = await Promise.all([
    env.DB.prepare(
      "SELECT texto FROM agent_diario ORDER BY created_at DESC LIMIT ?",
    ).bind(TETO_DO_COFRE).all<{ texto: string }>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT texto FROM agent_sobre_ele ORDER BY updated_at DESC LIMIT ?",
    ).bind(TETO_DO_COFRE).all<{ texto: string }>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT conteudo AS texto FROM agent_memories WHERE interno = 1 OR fundamental = 1 LIMIT ?",
    ).bind(TETO_DO_COFRE).all<{ texto: string }>().catch(() => ({ results: [] })),
  ]);

  return {
    textos: [
      ...(diario.results ?? []),
      ...(sobreEle.results ?? []),
      ...(internas.results ?? []),
    ].map((l) => l.texto).filter(Boolean),
  };
}

/**
 * Este texto pode ir para quem NÃO é o dono?
 *
 * Chamada na borda de saída, depois de a IA escrever e antes de a mensagem
 * entrar na fila. A instrução pede; isto obriga.
 */
export async function podeSairParaFora(env: Env, conteudo: unknown): Promise<Resultado> {
  const cofre = await cofreDoDono(env).catch(() => ({ textos: [] as string[] }));
  return conferirSigilo(conteudo, cofre, { paraFora: true });
}
