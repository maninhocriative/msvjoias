/**
 * Monta o lote de cards de produto para o WhatsApp.
 *
 * Regras da operacao:
 *  - manda VARIOS cards de uma vez, nao um so
 *  - 2 a 5 segundos entre cada card, para nao tomar bloqueio
 *  - se o cliente escrever no meio, avisa uma unica vez que ainda esta enviando
 *  - alianca: o preco do card e da UNIDADE, o par sai pelo dobro
 */

export type ProdutoCard = {
  id: string;
  sku: string;
  name: string;
  category_slug: string;
  material: string | null;
  color: string | null;
  finish: string | null;
  thickness_mm: number | null;
  price_cents: number;
  sold_per_unit: number;
  unit_label: string | null;
  image_key: string | null;
  sizes: string | null;
  description?: string | null;
};

export type Card = {
  position: number;
  sku: string;
  productId: string;
  imageKey: string | null;
  caption: string;
  /** ms desde o inicio do lote em que este card deve sair */
  delayMs: number;
  scheduledFor: string;
};

export const INTERVALO_MIN_MS = 2000;
export const INTERVALO_MAX_MS = 5000;
export const INTERVALO_PADRAO_MS = 3000;

export function formatarReais(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Legenda do card, no formato que a loja ja usa no WhatsApp. */
export function montarLegenda(p: ProdutoCard, posicao: number): string {
  const linhas: string[] = [`*${posicao}. ${p.name}*`];

  const atributos: string[] = [];
  if (p.material) atributos.push(capitalizar(p.material));
  if (p.color) atributos.push(capitalizar(p.color));
  if (p.finish) atributos.push(capitalizar(p.finish));
  if (p.thickness_mm) atributos.push(`${String(p.thickness_mm).replace(".", ",")}mm`);
  if (atributos.length) linhas.push(`✨ ${atributos.join(" · ")}`);

  linhas.push(`📦 SKU: ${p.sku}`);
  linhas.push(`💰 ${formatarReais(p.price_cents)}`);

  // regra da loja: o valor do card e da unidade, o par sai pelo dobro
  if (p.sold_per_unit) {
    linhas.push(`💍 Valor da unidade. O par sai por ${formatarReais(p.price_cents * 2)}.`);
  }

  const tamanhos = (p.sizes ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (tamanhos.length) linhas.push(`📏 Tamanhos: ${tamanhos.join(", ")}`);

  // A descricao cadastrada no catalogo vai junto: e o que responde a pergunta
  // seguinte do cliente ("escurece?", "e banhado?") sem alguem ter de digitar.
  // Vai por ultimo e cortada, para o card nao virar um texto longo no celular.
  const descricao = (p.description ?? "").trim().replace(/\s+/g, " ");
  if (descricao) linhas.push(descricao.length > 180 ? `${descricao.slice(0, 177)}...` : descricao);

  return linhas.join("\n");
}

function capitalizar(v: string): string {
  return v.charAt(0).toUpperCase() + v.slice(1);
}

export type PlanoCards = {
  cards: Card[];
  totalCards: number;
  intervalMs: number;
  duracaoTotalMs: number;
  /** o que o agente fala antes de comecar a mandar */
  mensagemAbertura: string | null;
  /** o que o agente responde se o cliente escrever no meio do envio */
  mensagemInterrupcao: string;
};

export const MENSAGEM_INTERRUPCAO =
  "Calma, aguarde que ainda estou enviando mais modelos pra você! 😊";

/**
 * Transforma a lista de produtos num plano de envio escalonado.
 * `agora` entra como parametro para o teste ser deterministico.
 */
export function planejarCards(
  produtos: ProdutoCard[],
  opcoes: { intervalMs?: number; agora?: Date; abertura?: string | null } = {},
): PlanoCards {
  const intervalMs = clampIntervalo(opcoes.intervalMs ?? INTERVALO_PADRAO_MS);
  const agora = opcoes.agora ?? new Date();

  const cards: Card[] = produtos.map((p, i) => {
    const delayMs = i * intervalMs;
    return {
      position: i + 1,
      sku: p.sku,
      productId: p.id,
      imageKey: p.image_key,
      caption: montarLegenda(p, i + 1),
      delayMs,
      scheduledFor: new Date(agora.getTime() + delayMs).toISOString(),
    };
  });

  return {
    cards,
    totalCards: cards.length,
    intervalMs,
    duracaoTotalMs: cards.length ? (cards.length - 1) * intervalMs : 0,
    mensagemAbertura: opcoes.abertura ?? null,
    mensagemInterrupcao: MENSAGEM_INTERRUPCAO,
  };
}

export function clampIntervalo(ms: number): number {
  if (!Number.isFinite(ms)) return INTERVALO_PADRAO_MS;
  return Math.min(INTERVALO_MAX_MS, Math.max(INTERVALO_MIN_MS, Math.trunc(ms)));
}

/**
 * Agrupa por material para o agente poder dizer
 * "temos essas de tungstenio e essas de aco, qual voce prefere?".
 */
export function agruparPorMaterial(produtos: ProdutoCard[]): Record<string, ProdutoCard[]> {
  const grupos: Record<string, ProdutoCard[]> = {};
  for (const p of produtos) {
    const chave = p.material ?? "outros";
    (grupos[chave] ??= []).push(p);
  }
  return grupos;
}

/** Frase de abertura quando ha mais de um material na resposta. */
export function resumoPorMaterial(produtos: ProdutoCard[], tetoCents: number | null): string | null {
  const grupos = agruparPorMaterial(produtos);
  const chaves = Object.keys(grupos).filter((k) => k !== "outros");
  if (chaves.length < 2) return null;

  const partes = chaves.map((k) => `${grupos[k].length} de ${capitalizar(k)}`);
  const teto = tetoCents ? ` até ${formatarReais(tetoCents)}` : "";
  return `Encontrei ${partes.join(" e ")}${teto}. Vou te mostrar, qual você prefere?`;
}
