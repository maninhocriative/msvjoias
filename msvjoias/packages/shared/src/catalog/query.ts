/**
 * Interpreta a mensagem do cliente e devolve filtros prontos para o catalogo.
 *
 * Regras que vieram da operacao:
 *  - "dourado" sozinho, numa conversa que ja era sobre alianca, significa
 *    "aliancas douradas" — a categoria vem do contexto, nao se perde.
 *  - "ate 500", "ate R$ 500", "uns 500 reais" viram teto de preco.
 *  - O cliente nunca escreve igual: tudo passa pelo dicionario normalizado.
 *  - Na duvida o filtro fica de fora. E melhor perguntar do que mandar errado.
 */
import { normalizeTerm, tokenize, TERM_SEEDS, type TermKind } from "./normalize";

export type FiltrosCatalogo = {
  category: string | null;
  color: string | null;
  material: string | null;
  finish: string | null;
  shape: string | null;
  feature: string | null;
  priceMinCents: number | null;
  priceMaxCents: number | null;
  /** true quando o cliente pediu explicitamente para ver modelos/catalogo */
  wantsCatalog: boolean;
  /** ordenacao pedida: barato primeiro, caro primeiro, ou null */
  sort: "price_asc" | "price_desc" | null;
  /** de onde veio cada campo, para o agente saber o que foi suposto */
  origem: Record<string, "mensagem" | "contexto">;
  /** o que falta para a busca ficar segura */
  faltando: string[];
};

export type ContextoConversa = {
  category?: string | null;
  color?: string | null;
  material?: string | null;
  priceMaxCents?: number | null;
};

const PORt_KIND: TermKind[] = ["category", "color", "material", "finish", "shape", "feature"];

/** indice termo -> canonico, por kind */
const INDICE = new Map<string, Map<string, string>>();
for (const kind of [...PORt_KIND, "intent" as TermKind]) {
  INDICE.set(kind, new Map());
}
for (const s of TERM_SEEDS) {
  INDICE.get(s.kind)?.set(s.term, s.canonical);
}

function acharPorKind(tokens: Set<string>, kind: TermKind): string | null {
  const mapa = INDICE.get(kind);
  if (!mapa) return null;
  // casa primeiro os termos mais longos (bigramas antes de palavra solta)
  const candidatos = [...mapa.keys()].sort((a, b) => b.length - a.length);
  for (const termo of candidatos) {
    if (tokens.has(termo)) return mapa.get(termo)!;
  }
  return null;
}

function temIntencao(texto: string, tokens: Set<string>, canonico: string): boolean {
  const mapa = INDICE.get("intent")!;
  for (const [termo, canon] of mapa) {
    if (canon !== canonico) continue;
    if (tokens.has(termo) || texto.includes(termo)) return true;
  }
  return false;
}

/**
 * Extrai valores em reais do texto e devolve em centavos.
 * Entende "500", "R$ 500", "500,00", "1.200", "500 reais", "500 pila".
 */
export function extrairValoresCents(texto: string): number[] {
  const t = normalizeTerm(texto);
  const achados: number[] = [];
  const re = /(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const inteiro = m[1].replace(/\./g, "");
    const centavos = (m[2] ?? "").padEnd(2, "0");
    const valor = Number(inteiro) * 100 + Number(centavos || 0);
    // ignora numeros que sao claramente espessura/tamanho, nao preco
    const depois = t.slice(m.index + m[0].length, m.index + m[0].length + 4);
    if (/^\s*mm/.test(depois)) continue;
    if (valor >= 1000) achados.push(valor); // a partir de R$ 10
  }
  return achados;
}

export function interpretarPedido(
  mensagem: string,
  contexto: ContextoConversa = {},
): FiltrosCatalogo {
  const texto = normalizeTerm(mensagem);
  const tokens = new Set(tokenize(mensagem));
  const origem: Record<string, "mensagem" | "contexto"> = {};

  const pegar = (campo: keyof ContextoConversa, kind: TermKind): string | null => {
    const daMensagem = acharPorKind(tokens, kind);
    if (daMensagem) {
      origem[campo as string] = "mensagem";
      return daMensagem;
    }
    const doContexto = (contexto[campo] ?? null) as string | null;
    if (doContexto) {
      origem[campo as string] = "contexto";
      return doContexto;
    }
    return null;
  };

  const category = pegar("category", "category");
  const color = pegar("color", "color");
  const material = pegar("material", "material");
  const finish = acharPorKind(tokens, "finish");
  const shape = acharPorKind(tokens, "shape");
  const feature = acharPorKind(tokens, "feature");

  // ---- preco ----
  const valores = extrairValoresCents(mensagem);
  let priceMaxCents: number | null = null;
  let priceMinCents: number | null = null;

  if (valores.length) {
    const querMax = temIntencao(texto, tokens, "price_max");
    const querMin = temIntencao(texto, tokens, "price_min");
    if (querMax && querMin && valores.length >= 2) {
      priceMinCents = Math.min(...valores);
      priceMaxCents = Math.max(...valores);
    } else if (querMin) {
      priceMinCents = Math.min(...valores);
    } else if (querMax) {
      priceMaxCents = Math.max(...valores);
    } else if (valores.length >= 2) {
      // "de 300 a 500" sem palavra de intencao
      priceMinCents = Math.min(...valores);
      priceMaxCents = Math.max(...valores);
    } else {
      // um valor solto numa conversa de compra costuma ser teto
      priceMaxCents = valores[0];
    }
    origem.price = "mensagem";
  } else if (contexto.priceMaxCents) {
    priceMaxCents = contexto.priceMaxCents;
    origem.price = "contexto";
  }

  const sort: FiltrosCatalogo["sort"] = temIntencao(texto, tokens, "cheapest")
    ? "price_asc"
    : temIntencao(texto, tokens, "most_expensive")
      ? "price_desc"
      : null;

  const wantsCatalog = temIntencao(texto, tokens, "catalog") || Boolean(category && (color || material || priceMaxCents));

  // ---- o que ainda falta perguntar ----
  const faltando: string[] = [];
  if (!category) faltando.push("category");
  if (category === "aliancas" && !material && !priceMaxCents) faltando.push("material_ou_orcamento");
  if (category === "aliancas" && !color && !priceMaxCents) faltando.push("cor_ou_orcamento");

  return {
    category,
    color,
    material,
    finish,
    shape,
    feature,
    priceMinCents,
    priceMaxCents,
    wantsCatalog,
    sort,
    origem,
    faltando,
  };
}

/** Monta o WHERE do D1 a partir dos filtros. Sempre parametrizado. */
export function montarConsulta(f: FiltrosCatalogo, limite = 12) {
  const where: string[] = ["p.active = 1"];
  const params: unknown[] = [];

  if (f.category) { where.push("p.category_slug = ?"); params.push(f.category); }
  if (f.color) { where.push("p.color = ?"); params.push(f.color); }
  if (f.material) { where.push("p.material = ?"); params.push(f.material); }
  if (f.finish) { where.push("p.finish = ?"); params.push(f.finish); }
  if (f.shape) { where.push("p.shape = ?"); params.push(f.shape); }
  if (f.feature) { where.push("p.feature = ?"); params.push(f.feature); }
  if (f.priceMinCents !== null) { where.push("p.price_cents >= ?"); params.push(f.priceMinCents); }
  if (f.priceMaxCents !== null) { where.push("p.price_cents <= ?"); params.push(f.priceMaxCents); }

  const ordem =
    f.sort === "price_desc" ? "p.price_cents DESC" :
    f.sort === "price_asc" ? "p.price_cents ASC" :
    "p.price_cents ASC";

  const sql = `
    SELECT p.id, p.sku, p.name, p.description, p.category_slug, p.material, p.color, p.finish,
           p.shape, p.feature, p.thickness_mm, p.price_cents, p.sold_per_unit, p.unit_label,
           (SELECT r2_key FROM catalog_product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.position ASC LIMIT 1) AS image_key,
           (SELECT GROUP_CONCAT(s.size, ',') FROM catalog_product_sizes s WHERE s.product_id = p.id AND s.stock > 0) AS sizes
      FROM catalog_products p
     WHERE ${where.join(" AND ")}
     ORDER BY ${ordem}
     LIMIT ?`;

  return { sql, params: [...params, limite] };
}

/**
 * Equilibra o resultado entre materiais.
 *
 * Sem isto, "alianca ate 500" ordenada por preco devolve so as de aco (as mais
 * baratas) e o cliente nunca ve tungstenio — o contrario do que a loja quer,
 * que e dizer "temos essas de tungstenio e essas de aco, qual voce prefere?".
 *
 * So entra em acao quando o cliente NAO pediu um material especifico.
 */
export function equilibrarPorMaterial<T extends { material: string | null; price_cents: number }>(
  produtos: T[],
  limite: number,
  materialPedido: string | null,
  ordenacaoExplicita: "price_asc" | "price_desc" | null = null,
): T[] {
  // material ja escolhido pelo cliente: respeita a ordem que veio do SQL
  if (materialPedido) return produtos.slice(0, limite);
  // "qual a mais barata?" é um pedido de ordem, nao de variedade:
  // equilibrar aqui iria contra o que o cliente pediu
  if (ordenacaoExplicita) return produtos.slice(0, limite);

  const grupos = new Map<string, T[]>();
  for (const p of produtos) {
    const k = p.material ?? "outros";
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k)!.push(p);
  }
  if (grupos.size <= 1) return produtos.slice(0, limite);

  // revezamento: pega um de cada material por vez, do mais barato ao mais caro
  const filas = [...grupos.values()].map((lista) => [...lista].sort((a, b) => a.price_cents - b.price_cents));
  const saida: T[] = [];
  let i = 0;
  while (saida.length < limite) {
    let pegouAlgum = false;
    for (const fila of filas) {
      if (i < fila.length && saida.length < limite) {
        saida.push(fila[i]);
        pegouAlgum = true;
      }
    }
    if (!pegouAlgum) break;
    i++;
  }
  return saida;
}

/**
 * Para equilibrar precisamos de mais linhas do que vamos mostrar.
 * Busca ate 4x o limite (teto de 60) e so depois corta.
 */
export function limiteDeBusca(limite: number, materialPedido: string | null): number {
  return materialPedido ? limite : Math.min(60, limite * 4);
}
