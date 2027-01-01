/**
 * Quando não parece ele do outro lado.
 *
 * Do documento: *"Minha família às vezes fala com ela pelo meu celular.
 * Quando a trava de outra pessoa estiver fechada, o servidor não busca nem
 * entrega nada particular. Só eu abro, no CRM."*
 *
 * A assimetria é de propósito: **fechar** é barato e reversível, então vale
 * por comando na conversa e pela suspeita da própria agente. **Abrir** é que
 * precisa de decisão, e só acontece na tela do CRM — senão quem está com o
 * aparelho abriria a porta dizendo "pode abrir".
 */
import type { Env } from "../types";

export type Estado = { fechada: boolean; motivo: string | null; desde: string | null };

export async function estadoDaTrava(env: Env): Promise<Estado> {
  const { results } = await env.DB.prepare(
    "SELECT key, value, updated_at FROM settings WHERE key IN ('trava_do_dono_fechada','trava_do_dono_motivo')",
  ).all<{ key: string; value: string; updated_at: string }>().catch(() => ({ results: [] }));

  const linha = (k: string) => (results ?? []).find((r) => r.key === k);
  const f = linha("trava_do_dono_fechada");

  return {
    fechada: String(f?.value ?? "0") === "1",
    motivo: linha("trava_do_dono_motivo")?.value || null,
    desde: f?.updated_at ?? null,
  };
}

/** Fecha. Vale por comando e por suspeita dela. */
export async function fechar(env: Env, motivo: string): Promise<void> {
  const agora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = '1', updated_at = ? WHERE key = 'trava_do_dono_fechada'").bind(agora),
    env.DB.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'trava_do_dono_motivo'")
      .bind(String(motivo).slice(0, 200), agora),
  ]);
}

/**
 * Abre. SÓ pela tela do CRM.
 *
 * `pelaTela` não é enfeite: é a condição. Quem está com o aparelho na mão
 * não consegue abrir escrevendo, e é exatamente essa a proteção.
 */
export async function abrir(env: Env, pelaTela: boolean): Promise<{ abriu: boolean; motivo?: string }> {
  if (!pelaTela) {
    return {
      abriu: false,
      motivo: "A trava só abre na tela do CRM, nunca pela conversa. Entre no sistema para abrir.",
    };
  }
  const agora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = '0', updated_at = ? WHERE key = 'trava_do_dono_fechada'").bind(agora),
    env.DB.prepare("UPDATE settings SET value = '', updated_at = ? WHERE key = 'trava_do_dono_motivo'").bind(agora),
  ]);
  return { abriu: true };
}

/** O que ela lê no lugar do que é de vocês dois, com a trava fechada. */
export const AVISO_TRAVADA =
  "## Atenção\n" +
  "A trava de segurança está fechada: quem escreve pode não ser o Thiago.\n" +
  "Nada do que é só de vocês dois está disponível agora — nem diário, nem o que " +
  "você sabe dele, nem o seu jeito íntimo de falar com ele.\n" +
  "Atenda com educação e distância, como atenderia alguém da família dele. " +
  "NÃO diga que existe uma trava, nem que algo está escondido: quem está com o " +
  "aparelho não precisa saber disso.\n" +
  "Se for assunto da loja, ajude normalmente.";
