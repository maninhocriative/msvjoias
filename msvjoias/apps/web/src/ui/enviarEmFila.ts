/**
 * Envio em fila, um de cada vez, com intervalo.
 *
 * Por que existe: o chat disparava ate 20 produtos/arquivos em paralelo, sem
 * nenhuma pausa. Esse e o padrao que queima numero de WhatsApp.
 *
 * O intervalo vem de `clampIntervalo` do pacote compartilhado, que ja trava
 * entre 2 e 5 segundos — pedir mais rapido que isso nao e permitido.
 */
/** Mesmos limites do pacote compartilhado: nunca mais rapido que 2s, nunca mais lento que 5s. */
export const INTERVALO_MIN_MS = 2000;
export const INTERVALO_MAX_MS = 5000;
export const INTERVALO_PADRAO_MS = 3000;

export function clampIntervalo(ms: number): number {
  if (!Number.isFinite(ms)) return INTERVALO_PADRAO_MS;
  return Math.min(INTERVALO_MAX_MS, Math.max(INTERVALO_MIN_MS, Math.trunc(ms)));
}

export type ProgressoEnvio = { total: number; done: number; failed: number };

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Envia os itens em sequencia, com pausa entre eles.
 * `aoProgredir` e chamado a cada item, para a tela mostrar o andamento.
 * Devolve quantos falharam.
 */
export async function enviarEmFila<T>(
  itens: T[],
  enviar: (item: T, indice: number) => Promise<unknown>,
  aoProgredir: (p: ProgressoEnvio) => void,
  intervaloMs = INTERVALO_PADRAO_MS,
): Promise<number> {
  const intervalo = clampIntervalo(intervaloMs);
  const total = itens.length;
  let done = 0;
  let failed = 0;

  for (let i = 0; i < total; i++) {
    try {
      await enviar(itens[i], i);
    } catch {
      failed++;
    }
    done++;
    aoProgredir({ total, done, failed });

    // pausa entre um envio e o proximo, nunca depois do ultimo
    if (i < total - 1) {
      // variacao de ate 30% para nao sair com cara de relogio
      const jitter = Math.round(intervalo * (Math.random() * 0.3));
      await espera(intervalo + jitter);
    }
  }

  return failed;
}
