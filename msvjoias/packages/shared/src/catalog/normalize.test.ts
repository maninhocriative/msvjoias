import { describe, it, expect } from "vitest";
import { normalizeTerm, tokenize, derivarAtributos, TERM_SEEDS } from "./normalize";

const porTermo = new Map(TERM_SEEDS.map((s) => [`${s.term}|${s.kind}`, s.canonical]));
const resolver = (texto: string, kind: string) => porTermo.get(`${normalizeTerm(texto)}|${kind}`) ?? null;

describe("normalizeTerm", () => {
  it("tira acento, caixa e pontuacao", () => {
    expect(normalizeTerm("Aliança DOURADA!")).toBe("alianca dourada");
    expect(normalizeTerm("  Tungstênio  ")).toBe("tungstenio");
    expect(normalizeTerm("Aço Polido – 3,5mm")).toBe("aco polido 3,5mm");
  });

  it("aguenta nulo e vazio", () => {
    expect(normalizeTerm(null)).toBe("");
    expect(normalizeTerm(undefined)).toBe("");
  });
});

describe("tokenize", () => {
  it("gera palavras e bigramas", () => {
    const t = tokenize("aço inox polido");
    expect(t).toContain("aco");
    expect(t).toContain("inox");
    expect(t).toContain("aco inox");
  });
});

describe("dicionario de cores", () => {
  // o caso que o usuario citou: nem sempre o cliente fala "dourado"
  it.each(["dourado", "dourada", "dourados", "douradas", "ouro", "gold", "amarelo", "doirada"])(
    "'%s' vira dourada",
    (termo) => expect(resolver(termo, "color")).toBe("dourada"),
  );

  it.each(["prata", "prateado", "prateada", "prateadas", "silver", "cromado"])(
    "'%s' vira prata",
    (termo) => expect(resolver(termo, "color")).toBe("prata"),
  );

  it.each(["preto", "preta", "pretas", "black", "solidblack"])(
    "'%s' vira preta",
    (termo) => expect(resolver(termo, "color")).toBe("preta"),
  );

  it.each(["azul", "azuis", "azulada", "blue"])(
    "'%s' vira azul",
    (termo) => expect(resolver(termo, "color")).toBe("azul"),
  );
});

describe("dicionario de materiais", () => {
  it.each(["tungstenio", "tungstênio", "tungsteno", "tungsten", "tugstenio", "tungistenio"])(
    "'%s' vira tungstenio",
    (termo) => expect(resolver(termo, "material")).toBe("tungstenio"),
  );

  it.each(["aco", "aço", "aços", "inox", "aco inox", "aco cirurgico"])(
    "'%s' vira aco",
    (termo) => expect(resolver(termo, "material")).toBe("aco"),
  );
});

describe("dicionario de categorias", () => {
  it.each(["alianca", "aliancas", "aliança", "alianças", "aliansa", "par de aliancas", "casamento", "noivado", "namoro"])(
    "'%s' vira aliancas",
    (termo) => expect(resolver(termo, "category")).toBe("aliancas"),
  );

  it.each(["pingente", "pingentes", "medalha", "medalhao", "fotogravacao", "cordao"])(
    "'%s' vira pingente",
    (termo) => expect(resolver(termo, "category")).toBe("pingente"),
  );

  it.each(["oculos", "óculos", "oculo", "armacao", "grau", "solar"])(
    "'%s' vira oculos",
    (termo) => expect(resolver(termo, "category")).toBe("oculos"),
  );
});

describe("intencao de preco", () => {
  it.each(["ate", "até", "no maximo", "abaixo de", "menos de"])(
    "'%s' vira price_max",
    (termo) => expect(resolver(termo, "intent")).toBe("price_max"),
  );

  it.each(["a partir de", "acima de", "mais de"])(
    "'%s' vira price_min",
    (termo) => expect(resolver(termo, "intent")).toBe("price_min"),
  );

  it.each(["mais barato", "barata", "em conta", "promocao"])(
    "'%s' vira cheapest",
    (termo) => expect(resolver(termo, "intent")).toBe("cheapest"),
  );
});

describe("derivarAtributos", () => {
  it("extrai material, cor, acabamento e espessura de nome real do catalogo", () => {
    const r = derivarAtributos("Aço polido dourado Espessura: 2,5mm", null, "E0614002");
    expect(r.material).toBe("aco");
    expect(r.color).toBe("dourada");
    expect(r.finish).toBe("polido");
    expect(r.thickness_mm).toBe(2.5);
  });

  it("reconhece tungstenio", () => {
    const r = derivarAtributos("Aliança de Tungstênio Preta Abaulada 6mm");
    expect(r.material).toBe("tungstenio");
    expect(r.color).toBe("preta");
    expect(r.thickness_mm).toBe(6);
  });

  it("reconhece escovado e prata", () => {
    const r = derivarAtributos("Aliança Basic Oui – Aço Escovado 3,5mm", "modelo prateado");
    expect(r.material).toBe("aco");
    expect(r.finish).toBe("escovado");
    expect(r.thickness_mm).toBe(3.5);
  });

  it("nao inventa atributo quando nao tem", () => {
    const r = derivarAtributos("Produto generico");
    expect(r.material).toBeNull();
    expect(r.color).toBeNull();
    expect(r.thickness_mm).toBeNull();
  });
});

describe("integridade do dicionario", () => {
  it("nao tem termo duplicado dentro do mesmo kind", () => {
    const vistos = new Set<string>();
    const dup: string[] = [];
    for (const s of TERM_SEEDS) {
      const k = `${s.term}|${s.kind}`;
      if (vistos.has(k)) dup.push(k);
      vistos.add(k);
    }
    expect(dup).toEqual([]);
  });

  it("todo termo ja esta normalizado", () => {
    const fora = TERM_SEEDS.filter((s) => s.term !== normalizeTerm(s.term));
    expect(fora).toEqual([]);
  });
});

describe("material por serie de SKU", () => {
  it("usa a serie quando o nome nao cita o material", () => {
    // "Abaulada Lapidada Dourada 6mm" nao diz tungstenio, mas a serie E0612 diz
    const r = derivarAtributos("Abaulada Lapidada Dourada 6mm", null, "E0612016");
    expect(r.material).toBe("tungstenio");
    expect(r.material_origem).toBe("serie_sku");
    expect(r.color).toBe("dourada");
  });

  it("o nome vence a serie", () => {
    const r = derivarAtributos("Aliança de Tungstênio Reta 3mm", null, "E0601099");
    expect(r.material).toBe("tungstenio");
    expect(r.material_origem).toBe("nome");
  });

  it("serie desconhecida nao inventa material", () => {
    const r = derivarAtributos("Reta Black Azul Escovado 8mm", null, "E0712008");
    expect(r.material).toBeNull();
    expect(r.material_origem).toBeNull();
  });

  it("sem sku nenhum tambem nao inventa", () => {
    expect(derivarAtributos("OCULOS 02", null, "").material).toBeNull();
  });
});

describe("cor rose e formatos", () => {
  it.each(["rose", "rosê", "rosé", "ouro rose", "rosada"])(
    "'%s' vira rose",
    (termo) => expect(resolver(termo, "color")).toBe("rose"),
  );

  it("grafite NAO e tratado como cor (e detalhe lateral no catalogo)", () => {
    expect(resolver("grafite", "color")).toBeNull();
  });

  it.each([["coracao", "coracao"], ["coração", "coracao"], ["redondo", "redondo"], ["octagonal", "octagonal"]])(
    "formato '%s' vira %s",
    (termo, esperado) => expect(resolver(termo, "shape")).toBe(esperado),
  );

  it("reconhece zirconia como detalhe", () => {
    expect(resolver("zirconias", "feature")).toBe("zirconia");
  });

  it("extrai formato de pingente real", () => {
    expect(derivarAtributos("Pingente Dourado Formato Coração", null, "PF01000103M").shape).toBe("coracao");
  });
});
