/**
 * A versao do WhatsApp Web que a conexao anuncia.
 *
 * Por que isto existe em arquivo proprio: a versao vem de uma consulta pela
 * internet, e essa consulta estava SEM LIMITE DE TEMPO dentro de `abrir()`.
 * Toda vez que a sessao subia -- no deploy, ao acordar do plano free e a cada
 * reconexao -- o gateway parava ali esperando um servidor de fora responder
 * antes de sequer falar com o WhatsApp. Era isso que fazia o QR Code demorar.
 *
 * A documentacao do sistema que nao cai (secao 4.3) e explicita: "A versao do
 * WhatsApp Web e consultada na internet com limite de 5 segundos; passou
 * disso, usa a que vem na biblioteca."
 *
 * Fica fora do session.ts, sem importar o Baileys, para o teste exercitar a
 * espera de verdade sem abrir conexao nenhuma.
 */

export type Versao = [number, number, number];

/** Passou disto, vai com a versao que veio na biblioteca. */
export const LIMITE_DA_CONSULTA_MS = 5_000;

/**
 * Devolve a versao consultada, ou `undefined` quando ela demora ou falha.
 *
 * `undefined` NAO e erro: e a ordem de deixar o Baileys usar a versao que ele
 * ja traz. Por isso quem chama precisa OMITIR o campo `version`, e nunca
 * passa-lo como `undefined` -- o Baileys junta as opcoes com spread, e um
 * `version: undefined` explicito apaga o padrao dele em vez de aceita-lo.
 */
export async function escolherVersao(
  buscar: () => Promise<{ version: Versao }>,
  limiteMs: number = LIMITE_DA_CONSULTA_MS,
): Promise<Versao | undefined> {
  let relogio: NodeJS.Timeout | undefined;
  const desistir = new Promise<undefined>((pronto) => {
    relogio = setTimeout(() => pronto(undefined), limiteMs);
    relogio.unref?.();
  });
  try {
    return await Promise.race([
      buscar().then((r) => r.version).catch(() => undefined),
      desistir,
    ]);
  } finally {
    if (relogio) clearTimeout(relogio);
  }
}
