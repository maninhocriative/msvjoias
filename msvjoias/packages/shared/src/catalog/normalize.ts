/**
 * Normalizacao de termos do catalogo.
 *
 * Problema que isto resolve: o cliente nunca escreve do mesmo jeito.
 * "dourado", "douradas", "ouro", "gold" tem de cair todos no mesmo valor.
 * Toda comparacao do catalogo passa por aqui antes de ir ao banco.
 */

/** minusculo, sem acento, sem pontuacao, espacos colapsados. */
export function normalizeTerm(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Quebra um texto em palavras normalizadas, incluindo bigramas (ex "aco inox"). */
export function tokenize(value: string | null | undefined): string[] {
  const base = normalizeTerm(value).replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
  if (!base) return [];
  const palavras = base.split(" ");
  const tokens = new Set<string>(palavras);
  for (let i = 0; i < palavras.length - 1; i++) {
    tokens.add(`${palavras[i]} ${palavras[i + 1]}`);
  }
  return [...tokens];
}

export type TermKind = "category" | "color" | "material" | "finish" | "shape" | "feature" | "intent";

export type TermSeed = { term: string; kind: TermKind; canonical: string };

/**
 * Dicionario base. Cada entrada e uma forma que o cliente realmente digita.
 * Singular, plural, masculino, feminino, gíria e erro comum entram aqui.
 */
export const TERM_SEEDS: TermSeed[] = [
  // ---------- CATEGORIAS ----------
  ...expandir("category", "aliancas", [
    "alianca", "aliancas", "alianças", "aliança", "alianaca", "aliansa", "aliansas",
    "par de alianca", "par de aliancas", "par", "anel de compromisso",
    "casamento", "casar", "noivado", "noivar", "namoro", "compromisso", "bodas",
  ]),
  ...expandir("category", "aneis", [
    "anel", "aneis", "anéis", "aneu", "solitario", "solitaria", "aparador", "aparadores",
  ]),
  ...expandir("category", "pingente", [
    "pingente", "pingentes", "pingent", "medalha", "medalhas", "medalhao", "medalhoes",
    "fotogravacao", "foto gravacao", "foto no pingente", "gravar foto", "colar", "cordao", "corrente",
  ]),
  ...expandir("category", "oculos", [
    "oculos", "óculos", "oculo", "oclos", "armacao", "armacoes", "armaçao",
    "lente", "lentes", "grau", "solar", "de sol",
  ]),
  ...expandir("category", "personalizacao", [
    "personalizacao", "personalizado", "personalizada", "personalizar", "gravacao", "gravar",
  ]),

  // ---------- CORES ----------
  ...expandir("color", "dourada", [
    "dourado", "dourada", "dourados", "douradas", "doirado", "doirada",
    "ouro", "ouro amarelo", "gold", "golden", "amarelo", "amarela", "amarelado",
  ]),
  ...expandir("color", "prata", [
    "prata", "prateado", "prateada", "prateados", "prateadas", "silver",
    "cinza", "cromado", "cromada", "branco", "branca", "ouro branco",
  ]),
  ...expandir("color", "preta", [
    "preto", "preta", "pretos", "pretas", "black", "solidblack", "escuro", "escura", "fosco preto",
  ]),
  ...expandir("color", "azul", [
    "azul", "azuis", "azulado", "azulada", "blue", "azul escuro", "azul marinho",
  ]),
  ...expandir("color", "rose", [
    "rose", "rosê", "rosé", "roses", "rose gold", "ouro rose", "rosa", "rosado", "rosada",
  ]),
  // NAO mapear "grafite" como cor: no catalogo ele e detalhe lateral, nao a cor da peca
  // ("Reta Dourada Grafite 5mm" esta cadastrada como prata). Mapear daria produto errado.

  // ---------- MATERIAIS ----------
  ...expandir("material", "tungstenio", [
    "tungstenio", "tungstênio", "tungstenios", "tungsteno", "tungistenio",
    "tungstem", "tungsten", "tugstenio", "tunguistenio",
  ]),
  ...expandir("material", "aco", [
    "aco", "aço", "acos", "aços", "aco inox", "aço inox", "inox",
    "aco cirurgico", "aco inoxidavel", "aco escovado", "aco polido",
  ]),
  ...expandir("material", "prata", ["prata 925", "prata de lei"]),
  ...expandir("material", "ouro", ["ouro 18k", "ouro 750", "folheado", "folheada", "banhado", "banhada"]),

  // ---------- ACABAMENTO ----------
  ...expandir("finish", "polido", ["polido", "polida", "polidos", "polidas", "brilhante", "brilho"]),
  ...expandir("finish", "escovado", ["escovado", "escovada", "escovados", "escovadas", "fosco", "fosca", "matte"]),
  ...expandir("finish", "diamantado", ["diamantado", "diamantada", "diamantados", "diamantadas", "cravejado", "cravejada", "brilhos"]),
  ...expandir("finish", "chanfrado", ["chanfrado", "chanfrada", "chanfrados", "chanfradas"]),
  ...expandir("finish", "abaulado", ["abaulado", "abaulada", "abaulados", "abauladas", "anatomico", "anatomica"]),
  ...expandir("finish", "reta", ["reta", "reto", "retas", "retos", "quadrada", "quadrado"]),
  ...expandir("finish", "lapidado", ["lapidado", "lapidada", "lapidados", "lapidadas", "facetado", "facetada", "facetados", "facetadas"]),

  // ---------- FORMATO (sobretudo pingente) ----------
  ...expandir("shape", "coracao", ["coracao", "coração", "coracoes", "heart"]),
  ...expandir("shape", "redondo", ["redondo", "redonda", "redondos", "redondas", "circular"]),
  ...expandir("shape", "octagonal", ["octagonal", "octogonal", "oitavado", "sextavado"]),
  ...expandir("shape", "tag", ["tag", "tags", "army tag", "placa", "plaquinha"]),

  // ---------- DETALHE / PEDRA ----------
  ...expandir("feature", "zirconia", ["zirconia", "zirconias", "zirconia cravejada", "pedra", "pedras", "cristal", "cristais", "brilhante pedra"]),
  ...expandir("feature", "fotogravacao", ["fotogravacao", "foto gravada", "gravar foto", "foto gravacao"]),

  // ---------- INTENCAO DE PRECO ----------
  ...expandir("intent", "price_max", [
    "ate", "até", "no maximo", "maximo", "abaixo de", "menos de", "ate uns", "no maximo de", "limite de",
  ]),
  ...expandir("intent", "price_min", [
    "a partir de", "acima de", "mais de", "minimo", "no minimo",
  ]),
  ...expandir("intent", "cheapest", [
    "mais barato", "mais barata", "mais baratos", "mais baratas", "barato", "barata",
    "em conta", "economico", "economica", "promocao", "promocional",
  ]),
  ...expandir("intent", "most_expensive", [
    "mais caro", "mais cara", "melhor", "top de linha", "premium", "mais bonito", "mais bonita",
  ]),
  ...expandir("intent", "catalog", [
    "catalogo", "catálogo", "modelos", "modelo", "opcoes", "opcões", "ver", "mostrar",
    "quero ver", "me mostra", "tem foto", "manda foto", "fotos",
  ]),
];

function expandir(kind: TermKind, canonical: string, termos: string[]): TermSeed[] {
  const vistos = new Set<string>();
  const saida: TermSeed[] = [];
  for (const t of termos) {
    const n = normalizeTerm(t);
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    saida.push({ term: n, kind, canonical });
  }
  return saida;
}

/** Valores canonicos por tipo, para validar o que vem do banco. */
export const CANONICAL = {
  category: ["aliancas", "aneis", "pingente", "oculos", "personalizacao"],
  color: ["dourada", "prata", "preta", "azul"],
  material: ["tungstenio", "aco", "prata", "ouro"],
  finish: ["polido", "escovado", "diamantado", "chanfrado", "abaulado", "reta"],
} as const;

/**
 * Material por serie de SKU.
 *
 * Muitos produtos nao citam o material no nome ("Abaulada Lapidada Dourada 6mm"),
 * mas a serie do SKU identifica a linha. So entram aqui series em que os produtos
 * que DECLARAM o material no nome concordam entre si — nada de chute.
 *
 * Conferido no catalogo: E0601 e E0614 dizem "Aco" em 100% dos itens que citam;
 * E0612 diz "Tungstenio" em todos os 11 que citam; PF010/PM050 dizem "Inox".
 */
export const MATERIAL_POR_SERIE: Record<string, string> = {
  E0601: "aco",
  E0614: "aco",
  E0612: "tungstenio",
  PF010: "aco",
  PM050: "aco",
};

/** Material inferido pelo prefixo do SKU, ou null quando a serie e desconhecida. */
export function materialPorSku(sku: string | null | undefined): string | null {
  const s = String(sku ?? "").toUpperCase().trim();
  if (!s) return null;
  return MATERIAL_POR_SERIE[s.slice(0, 5)] ?? null;
}

/**
 * Deriva material, cor, acabamento, formato e espessura a partir do texto do produto.
 * Usado na importacao, porque o catalogo antigo so tinha isso solto no nome.
 *
 * Precedencia do material: o que esta escrito no nome vence; so quando o nome
 * cala e que a serie do SKU responde. Se nem isso, fica null — o catalogo prefere
 * nao saber a afirmar errado.
 */
export function derivarAtributos(name: string, description?: string | null, sku?: string | null) {
  const texto = `${name} ${description ?? ""}`;
  const tokens = new Set(tokenize(texto));

  const achar = (kind: TermKind): string | null => {
    for (const seed of TERM_SEEDS) {
      if (seed.kind === kind && tokens.has(seed.term)) return seed.canonical;
    }
    return null;
  };

  // espessura: "3,5mm", "1.5 mm", "2,5mm"
  const mm = normalizeTerm(texto).match(/(\d+(?:[.,]\d+)?)\s*mm/);
  const thickness = mm ? Number(mm[1].replace(",", ".")) : null;

  const materialTexto = achar("material");

  return {
    material: materialTexto ?? materialPorSku(sku),
    material_origem: materialTexto ? "nome" : materialPorSku(sku) ? "serie_sku" : null,
    color: achar("color"),
    finish: achar("finish"),
    shape: achar("shape"),
    feature: achar("feature"),
    thickness_mm: Number.isFinite(thickness) ? thickness : null,
  };
}
