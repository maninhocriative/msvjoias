import { describe, it, expect } from "vitest";
import { interpretarPedido, extrairValoresCents, montarConsulta, equilibrarPorMaterial, limiteDeBusca } from "./query";

describe("extrairValoresCents", () => {
  it("entende as formas que o cliente escreve preco", () => {
    expect(extrairValoresCents("ate 500")).toEqual([50000]);
    expect(extrairValoresCents("R$ 500")).toEqual([50000]);
    expect(extrairValoresCents("500 reais")).toEqual([50000]);
    expect(extrairValoresCents("1.200")).toEqual([120000]);
    expect(extrairValoresCents("499,90")).toEqual([49990]);
  });

  it("nao confunde espessura com preco", () => {
    expect(extrairValoresCents("aliança 3,5mm")).toEqual([]);
    expect(extrairValoresCents("quero de 6mm ate 500")).toEqual([50000]);
  });

  it("ignora numero pequeno demais para ser preco", () => {
    expect(extrairValoresCents("quero 2 pares")).toEqual([]);
  });
});

describe("interpretarPedido - o caso do usuario", () => {
  it("'quero ver aliança' pega a categoria", () => {
    const f = interpretarPedido("quero ver aliança");
    expect(f.category).toBe("aliancas");
    expect(f.wantsCatalog).toBe(true);
  });

  it("'dourado' sozinho, com contexto de alianca, vira alianca dourada", () => {
    const f = interpretarPedido("dourado", { category: "aliancas" });
    expect(f.category).toBe("aliancas");
    expect(f.color).toBe("dourada");
    expect(f.origem.category).toBe("contexto");
    expect(f.origem.color).toBe("mensagem");
  });

  it("'douradas' no plural funciona igual", () => {
    expect(interpretarPedido("douradas", { category: "aliancas" }).color).toBe("dourada");
  });

  it("'eu quero ate R$500' vira teto de preco", () => {
    const f = interpretarPedido("eu quero ate R$500", { category: "aliancas" });
    expect(f.priceMaxCents).toBe(50000);
    expect(f.priceMinCents).toBeNull();
  });

  it("'alianca de tungstenio ate 600' combina categoria, material e teto", () => {
    const f = interpretarPedido("alianca de tungstenio ate 600");
    expect(f.category).toBe("aliancas");
    expect(f.material).toBe("tungstenio");
    expect(f.priceMaxCents).toBe(60000);
  });

  it("'de 300 a 500' vira faixa", () => {
    const f = interpretarPedido("quero de 300 a 500", { category: "aliancas" });
    expect(f.priceMinCents).toBe(30000);
    expect(f.priceMaxCents).toBe(50000);
  });

  it("'a partir de 400' vira piso", () => {
    const f = interpretarPedido("a partir de 400", { category: "aliancas" });
    expect(f.priceMinCents).toBe(40000);
    expect(f.priceMaxCents).toBeNull();
  });

  it("'mais barata' pede ordenacao por preco", () => {
    expect(interpretarPedido("qual a mais barata?", { category: "aliancas" }).sort).toBe("price_asc");
  });

  it("pingente de coracao pega categoria e formato", () => {
    const f = interpretarPedido("tem pingente de coração?");
    expect(f.category).toBe("pingente");
    expect(f.shape).toBe("coracao");
  });

  it("casamento leva para aliancas", () => {
    expect(interpretarPedido("vou casar, quero ver modelos").category).toBe("aliancas");
  });
});

describe("interpretarPedido - seguranca", () => {
  it("mensagem vazia nao inventa filtro", () => {
    const f = interpretarPedido("");
    expect(f.category).toBeNull();
    expect(f.color).toBeNull();
    expect(f.material).toBeNull();
    expect(f.priceMaxCents).toBeNull();
    expect(f.faltando).toContain("category");
  });

  it("cor sem categoria nem contexto nao assume categoria", () => {
    const f = interpretarPedido("dourado");
    expect(f.color).toBe("dourada");
    expect(f.category).toBeNull();
    expect(f.faltando).toContain("category");
  });

  it("'grafite' nao vira cor", () => {
    expect(interpretarPedido("quero a grafite", { category: "aliancas" }).color).toBeNull();
  });

  it("aponta o que falta perguntar para alianca", () => {
    const f = interpretarPedido("quero ver alianca");
    expect(f.faltando).toContain("material_ou_orcamento");
  });

  it("contexto de preco e reaproveitado quando a mensagem nao traz valor", () => {
    const f = interpretarPedido("e as douradas?", { category: "aliancas", priceMaxCents: 50000 });
    expect(f.priceMaxCents).toBe(50000);
    expect(f.origem.price).toBe("contexto");
  });
});

describe("montarConsulta", () => {
  it("monta SQL parametrizado com os filtros aplicados", () => {
    const f = interpretarPedido("alianca de tungstenio dourada ate 600");
    const { sql, params } = montarConsulta(f, 8);
    expect(sql).toContain("p.category_slug = ?");
    expect(sql).toContain("p.material = ?");
    expect(sql).toContain("p.color = ?");
    expect(sql).toContain("p.price_cents <= ?");
    expect(params).toEqual(["aliancas", "dourada", "tungstenio", 60000, 8]);
  });

  it("sem filtro nenhum ainda restringe a ativos", () => {
    const { sql, params } = montarConsulta(interpretarPedido(""), 5);
    expect(sql).toContain("p.active = 1");
    expect(params).toEqual([5]);
  });

  it("nao interpola valor do cliente direto no SQL", () => {
    const f = interpretarPedido("alianca'; DROP TABLE catalog_products;--");
    const { sql } = montarConsulta(f);
    expect(sql).not.toContain("DROP");
  });
});

describe("equilibrarPorMaterial - o cliente tem que ver os dois materiais", () => {
  const p = (material: string | null, price_cents: number, sku = "") => ({ material, price_cents, sku });

  it("reveza entre tungstenio e aco em vez de so mostrar o mais barato", () => {
    const lista = [
      p("aco", 9900), p("aco", 10900), p("aco", 12900), p("aco", 13900), p("aco", 14900),
      p("tungstenio", 37900), p("tungstenio", 39900), p("tungstenio", 44900),
    ];
    const r = equilibrarPorMaterial(lista, 4, null);
    const materiais = r.map((x) => x.material);
    expect(materiais.filter((m) => m === "aco").length).toBe(2);
    expect(materiais.filter((m) => m === "tungstenio").length).toBe(2);
  });

  it("dentro de cada material vai do mais barato para o mais caro", () => {
    const lista = [p("aco", 12900), p("aco", 9900), p("tungstenio", 44900), p("tungstenio", 37900)];
    const r = equilibrarPorMaterial(lista, 4, null);
    const aco = r.filter((x) => x.material === "aco").map((x) => x.price_cents);
    expect(aco).toEqual([9900, 12900]);
  });

  it("quando o cliente pediu um material, nao mexe na ordem", () => {
    const lista = [p("tungstenio", 37900), p("tungstenio", 39900), p("tungstenio", 44900)];
    const r = equilibrarPorMaterial(lista, 2, "tungstenio");
    expect(r.map((x) => x.price_cents)).toEqual([37900, 39900]);
  });

  it("com um material so devolve na ordem recebida", () => {
    const lista = [p("aco", 9900), p("aco", 10900)];
    expect(equilibrarPorMaterial(lista, 5, null)).toHaveLength(2);
  });

  it("nunca passa do limite", () => {
    const lista = Array.from({ length: 30 }, (_, i) => p(i % 2 ? "aco" : "tungstenio", 10000 + i));
    expect(equilibrarPorMaterial(lista, 6, null)).toHaveLength(6);
  });

  it("lista vazia nao quebra", () => {
    expect(equilibrarPorMaterial([], 5, null)).toEqual([]);
  });
});

describe("limiteDeBusca", () => {
  it("busca mais linhas quando precisa equilibrar", () => {
    expect(limiteDeBusca(8, null)).toBe(32);
  });
  it("nao infla quando o material ja foi escolhido", () => {
    expect(limiteDeBusca(8, "tungstenio")).toBe(8);
  });
  it("tem teto", () => {
    expect(limiteDeBusca(20, null)).toBe(60);
  });
});

describe("filtro de formato", () => {
  it("pingente de coracao filtra pelo formato", () => {
    const f = interpretarPedido("tem pingente de coração?");
    const { sql, params } = montarConsulta(f, 6);
    expect(sql).toContain("p.shape = ?");
    expect(params).toContain("coracao");
  });
});

describe("ordenacao explicita vence o equilibrio", () => {
  const p = (material: string | null, price_cents: number) => ({ material, price_cents });

  it("'mais barata' devolve as mais baratas, sem revezar material", () => {
    const lista = [p("aco", 9900), p("aco", 10900), p("tungstenio", 37900)];
    const r = equilibrarPorMaterial(lista, 2, null, "price_asc");
    expect(r.map((x) => x.price_cents)).toEqual([9900, 10900]);
  });

  it("sem ordenacao explicita volta a equilibrar", () => {
    const lista = [p("aco", 9900), p("aco", 10900), p("tungstenio", 37900)];
    const r = equilibrarPorMaterial(lista, 2, null, null);
    expect(r.map((x) => x.material)).toEqual(["aco", "tungstenio"]);
  });
});
