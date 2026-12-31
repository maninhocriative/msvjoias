/**
 * Textão vira conversa.
 *
 * A Mel estava respondendo em bloco único, e bloco único não é WhatsApp — é
 * e-mail. Na Manitinha a regra é simples e boa: LINHA EM BRANCO SEPARA, e
 * cada pedaço vira uma mensagem.
 *
 * Isso resolve duas coisas de uma vez. A conversa fica com ritmo de gente, e
 * o número fica mais seguro: três mensagens com intervalo e "digitando" no
 * meio parecem pessoa; um paredão de texto instantâneo parece robô, e é
 * exatamente o padrão que o WhatsApp olha.
 */

/** Acima disto, um pedaço ainda é textão e é quebrado no ponto final. */
const LETRAS_DEMAIS = 320;
/** Nunca mais do que isto numa resposta: rajada queima número. */
export const MAXIMO_DE_PEDACOS = 4;

/**
 * Quebra pelo ponto final mais próximo do meio.
 *
 * Pelo meio, e não no limite: cortar no limite deixa um pedaço gordo e um
 * magrinho, e a conversa fica com cara de texto picado à força.
 */
function quebrarLongo(texto: string): string[] {
  if (texto.length <= LETRAS_DEMAIS) return [texto];

  const fins: number[] = [];
  const re = /[.!?…](?=\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) fins.push(m.index + 1);

  if (!fins.length) return [texto];

  const meio = texto.length / 2;
  const corte = fins.reduce((a, b) => (Math.abs(b - meio) < Math.abs(a - meio) ? b : a));

  /* Corte que deixa um lado quase vazio não melhora nada. */
  if (corte < 40 || texto.length - corte < 40) return [texto];

  return [
    texto.slice(0, corte).trim(),
    ...quebrarLongo(texto.slice(corte).trim()),
  ];
}

/**
 * De um texto, as mensagens que vão sair.
 *
 * Linha em branco separa. Depois disso, pedaço ainda grande é quebrado no
 * ponto. No fim, o que passar do teto é juntado de volta no último: perder
 * o final da frase é pior do que uma mensagem um pouco maior.
 */
export function fracionar(texto: string): string[] {
  const inteiro = String(texto ?? "").replace(/\r\n/g, "\n").trim();
  if (!inteiro) return [];

  const pedacos = inteiro
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap(quebrarLongo);

  if (pedacos.length <= MAXIMO_DE_PEDACOS) return pedacos;

  const cabem = pedacos.slice(0, MAXIMO_DE_PEDACOS - 1);
  const resto = pedacos.slice(MAXIMO_DE_PEDACOS - 1).join("\n\n");
  return [...cabem, resto];
}

/**
 * Quanto esperar antes de cada pedaço, em milissegundos.
 *
 * O primeiro sai logo — ela já estava "digitando" enquanto pensava. Os
 * seguintes esperam o tempo de alguém digitar aquilo, com um tanto de
 * variação: intervalo exato e igual é assinatura de robô.
 */
export function esperaDe(pedaco: string, indice: number, aleatorio = Math.random): number {
  if (indice === 0) return 0;
  const porLetra = 28 + aleatorio() * 22;        // 28–50 ms por letra
  const bruto = pedaco.length * porLetra;
  return Math.round(Math.min(Math.max(bruto, 1_200), 6_500));
}
