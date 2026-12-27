/**
 * Lê a legenda de um card de catálogo e devolve os campos separados.
 *
 * Por que ler o texto em vez de carregar o produto: a mensagem é o que o
 * cliente recebeu. Se o preço mudar amanhã no catálogo, a bolha tem de seguir
 * mostrando o que foi dito, não o preço de hoje. A bolha é um registro.
 *
 * Reconhece dois formatos:
 *   o atual, de `montarLegenda`      -> *1. Nome*  / 📦 SKU: / 💰 R$
 *   o antigo, do sistema de origem   -> *NOME*     / Valor: R$ 399,00
 */

export type CardProduto = {
  nome: string;
  preco?: string;
  sku?: string;
  atributos?: string;
  tamanhos?: string;
  nota?: string;
  descricao?: string;
};

const PRECO = /^(?:💰\s*|Valor:\s*)(R\$\s*[\d.,]+)/iu;
const SKU = /^(?:📦\s*)?SKU:\s*(.+)$/iu;
const ATRIBUTOS = /^✨\s*(.+)$/u;
const TAMANHOS = /^(?:📏\s*)?Tamanhos:\s*(.+)$/iu;
const NOTA = /^💍\s*(.+)$/u;
const TITULO = /^\*\s*(?:(\d+)\s*[.)-]\s*)?(.+?)\s*\*$/u;

/** Devolve null quando a mensagem não é um card de produto. */
export function lerCardProduto(corpo: string | null | undefined): CardProduto | null {
  if (!corpo) return null;
  const linhas = corpo.split("\n").map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return null;

  const titulo = linhas[0].match(TITULO);
  if (!titulo) return null;

  const card: CardProduto = { nome: titulo[2] };
  const sobra: string[] = [];

  for (const linha of linhas.slice(1)) {
    const preco = linha.match(PRECO);
    if (preco && !card.preco) { card.preco = preco[1].replace(/\s+/g, " "); continue; }
    const sku = linha.match(SKU);
    if (sku && !card.sku) { card.sku = sku[1]; continue; }
    const atributos = linha.match(ATRIBUTOS);
    if (atributos && !card.atributos) { card.atributos = atributos[1]; continue; }
    const tamanhos = linha.match(TAMANHOS);
    if (tamanhos && !card.tamanhos) { card.tamanhos = tamanhos[1]; continue; }
    const nota = linha.match(NOTA);
    if (nota && !card.nota) { card.nota = nota[1]; continue; }
    sobra.push(linha);
  }

  // sem preço não é card de produto: é só uma mensagem que começa em negrito
  if (!card.preco) return null;
  if (sobra.length) card.descricao = sobra.join("\n");
  return card;
}
