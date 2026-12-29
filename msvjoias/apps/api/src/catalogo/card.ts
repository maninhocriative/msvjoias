import type { Env } from "../types";

/**
 * O card de produto — uma fonte só, para todos os canais.
 *
 * Existe porque o mesmo produto precisa aparecer no painel, no WhatsApp e no
 * ChatGPT, e sem um lugar comum cada canal acaba montando o seu: um mostra o
 * preço com desconto, outro sem; um pega a foto principal, outro a primeira
 * que achar. A diferença só aparece quando o cliente compara o que viu no
 * WhatsApp com o que a loja diz — tarde demais.
 *
 * O que muda por canal é a APRESENTAÇÃO, não os dados.
 *
 * Sobre a foto: o `r2_key` é o endereço interno, serve para o CRM carregar a
 * imagem. Não é o que o cliente recebe e não é resposta para quem pede o
 * produto. Quem consome recebe uma URL HTTPS que abre sem sessão, derivada
 * na hora — então trocar a foto do produto troca o que sai, sem precisar
 * refazer nada que já esteja na fila.
 */

export type CardProduto = {
  id: string;
  sku: string;
  nome: string;
  descricao: string | null;
  precoCents: number;
  /** "R$ 139,00" — formatado uma vez, aqui, para os canais não divergirem. */
  preco: string;
  estoque: number | null;
  /** Endereço interno no R2. Para carregar, nunca para mostrar. */
  imageKey: string | null;
  /** URL HTTPS que abre sem sessão do CRM. É isto que os canais usam. */
  imagemUrl: string | null;
  contentType: string | null;
};

/** Por que o card não pôde ser montado — em palavras que servem na tela. */
export type FaltaNoCard = "sem_produto" | "sem_foto" | "sem_preco";

export const MOTIVO_DA_FALTA: Record<FaltaNoCard, string> = {
  sem_produto: "Produto não encontrado no catálogo.",
  sem_foto: "Este produto não tem foto cadastrada, e card de produto sem foto não é card.",
  sem_preco: "Este produto está sem preço cadastrado.",
};

export function formatarPreco(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Monta o endereço da foto de catálogo, de agente ou de usuário.
 *
 * Estes ficam abertos de propósito, e a diferença é de natureza: foto de
 * produto é material de divulgação — vai no card que o cliente recebe no
 * WhatsApp, é feita para circular. O que NÃO fica aberto é a mídia de
 * conversa, que passa por endereço assinado (ver `url-assinada`).
 *
 * Derivar aqui, em vez de guardar a URL pronta, garante que uma troca de
 * foto apareça em todo lugar de uma vez.
 */
export function urlDaImagem(base: string, imageKey: string | null): string | null {
  if (!imageKey) return null;
  return `${base.replace(/\/+$/, "")}/media/${imageKey.split("/").map(encodeURIComponent).join("/")}`;
}

type LinhaProduto = {
  id: string; sku: string; name: string; description: string | null;
  price_cents: number | null; stock: number | null;
  r2_key: string | null; content_type: string | null;
};

/* O estoque nao fica no produto: fica por TAMANHO, em
 * catalog_product_sizes -- que e como joia se vende mesmo (anel 16 acabou,
 * anel 18 tem). O que o card mostra e a soma, para responder "tem?"; quem
 * precisa saber qual tamanho pergunta ao catalogo.
 *
 * Escrevi `p.stock` na primeira versao, por achar que existia. O teste nao
 * pegou porque eu havia criado a tabela de teste com a coluna: o teste
 * provou a minha suposicao, nao o banco. So apareceu ao chamar de verdade. */
const SELECT_BASE = `
  SELECT p.id, p.sku, p.name, p.description, p.price_cents,
         (SELECT SUM(s.stock) FROM catalog_product_sizes s WHERE s.product_id = p.id) AS stock,
         i.r2_key, i.content_type
    FROM catalog_products p
    LEFT JOIN catalog_product_images i
      ON i.product_id = p.id AND i.is_primary = 1
`;

function montar(linha: LinhaProduto, base: string): CardProduto {
  return {
    id: linha.id,
    sku: linha.sku,
    nome: linha.name,
    descricao: linha.description,
    precoCents: Number(linha.price_cents ?? 0),
    preco: formatarPreco(Number(linha.price_cents ?? 0)),
    estoque: linha.stock === null || linha.stock === undefined ? null : Number(linha.stock),
    imageKey: linha.r2_key,
    imagemUrl: urlDaImagem(base, linha.r2_key),
    contentType: linha.content_type,
  };
}

/** Um produto, por SKU ou por id. */
export async function cardDoProduto(
  env: Env, chave: string, base: string,
): Promise<{ card: CardProduto | null; falta: FaltaNoCard | null }> {
  const linha = await env.DB.prepare(`${SELECT_BASE} WHERE p.sku = ? OR p.id = ? LIMIT 1`)
    .bind(chave, chave).first<LinhaProduto>();

  if (!linha) return { card: null, falta: "sem_produto" };
  const card = montar(linha, base);

  /* Devolve o card MESMO faltando foto, junto com o motivo. Quem só quer
   * mostrar dados usa assim; quem vai enviar card consulta `falta` e para.
   * Esconder o produto seria pior: o atendente ficaria sem saber que ele
   * existe. */
  if (!card.imageKey) return { card, falta: "sem_foto" };
  if (!card.precoCents) return { card, falta: "sem_preco" };
  return { card, falta: null };
}

/** Vários produtos, pela mesma montagem. */
export async function cardsPorBusca(
  env: Env, busca: string, limite: number, base: string,
): Promise<CardProduto[]> {
  const termo = `%${busca.trim().toLowerCase()}%`;
  const { results } = await env.DB.prepare(
    `${SELECT_BASE}
      WHERE (? = '%%' OR LOWER(p.name) LIKE ? OR LOWER(p.sku) LIKE ? OR LOWER(COALESCE(p.description,'')) LIKE ?)
      ORDER BY p.name LIMIT ?`,
  ).bind(termo, termo, termo, termo, limite).all<LinhaProduto>();

  return (results ?? []).map((l) => montar(l, base));
}

/**
 * A legenda do card, igual em todo canal.
 *
 * Nome, preço e descrição, nessa ordem — é a que o painel já usava, e mudar
 * faria o card do MCP sair diferente do card do painel para o mesmo produto.
 */
export function legendaDoCard(card: CardProduto): string {
  const partes = [`*${card.nome}*`, card.preco];
  if (card.descricao) partes.push(card.descricao.trim());
  return partes.join("\n");
}
