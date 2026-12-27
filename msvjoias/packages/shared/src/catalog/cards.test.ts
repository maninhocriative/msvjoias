import { describe, it, expect } from "vitest";
import {
  planejarCards, montarLegenda, formatarReais, clampIntervalo,
  agruparPorMaterial, resumoPorMaterial, MENSAGEM_INTERRUPCAO,
  INTERVALO_MIN_MS, INTERVALO_MAX_MS, type ProdutoCard,
} from "./cards";

const produto = (over: Partial<ProdutoCard> = {}): ProdutoCard => ({
  id: "p1", sku: "E0612016", name: "Abaulada Lapidada Dourada 6mm",
  category_slug: "aliancas", material: "tungstenio", color: "dourada",
  finish: null, thickness_mm: 6, price_cents: 54900, sold_per_unit: 1,
  unit_label: "unidade", image_key: "catalogo/E0612016/principal.jpg",
  sizes: "14,16,18,20", ...over,
});

describe("formatarReais", () => {
  it("formata em real brasileiro", () => {
    expect(formatarReais(54900).replace(/\u00a0/g, " ")).toBe("R$ 549,00");
    expect(formatarReais(9900).replace(/\u00a0/g, " ")).toBe("R$ 99,00");
  });
});

describe("montarLegenda", () => {
  it("monta o card com atributos, SKU, preco e tamanhos", () => {
    const l = montarLegenda(produto(), 1);
    expect(l).toContain("*1. Abaulada Lapidada Dourada 6mm*");
    expect(l).toContain("Tungstenio");
    expect(l).toContain("Dourada");
    expect(l).toContain("6mm");
    expect(l).toContain("SKU: E0612016");
    expect(l).toContain("549,00");
    expect(l).toContain("Tamanhos: 14, 16, 18, 20");
  });

  it("alianca avisa que o preco e da unidade e o par e o dobro", () => {
    const l = montarLegenda(produto({ price_cents: 54900, sold_per_unit: 1 }), 1);
    expect(l).toContain("Valor da unidade");
    expect(l).toContain("1.098,00"); // dobro de 549
  });

  it("produto que nao e vendido por unidade nao fala de par", () => {
    const l = montarLegenda(produto({ category_slug: "pingente", sold_per_unit: 0 }), 2);
    expect(l).not.toContain("par");
  });

  it("nao inventa atributo que o produto nao tem", () => {
    const l = montarLegenda(produto({ material: null, color: null, finish: null, thickness_mm: null, sizes: null }), 1);
    expect(l).not.toContain("✨");
    expect(l).not.toContain("Tamanhos");
  });
});

describe("planejarCards - escalonamento", () => {
  const agora = new Date("2026-12-26T12:00:00.000Z");

  it("espaca os cards no intervalo pedido", () => {
    const plano = planejarCards([produto({ id: "a" }), produto({ id: "b" }), produto({ id: "c" })], { intervalMs: 3000, agora });
    expect(plano.totalCards).toBe(3);
    expect(plano.cards.map((c) => c.delayMs)).toEqual([0, 3000, 6000]);
    expect(plano.cards[0].scheduledFor).toBe("2026-12-26T12:00:00.000Z");
    expect(plano.cards[2].scheduledFor).toBe("2026-12-26T12:00:06.000Z");
    expect(plano.duracaoTotalMs).toBe(6000);
  });

  it("numera os cards a partir de 1", () => {
    const plano = planejarCards([produto({ id: "a" }), produto({ id: "b" })], { agora });
    expect(plano.cards.map((c) => c.position)).toEqual([1, 2]);
  });

  it("lista vazia nao quebra", () => {
    const plano = planejarCards([], { agora });
    expect(plano.totalCards).toBe(0);
    expect(plano.duracaoTotalMs).toBe(0);
  });

  it("sempre carrega a mensagem de interrupcao", () => {
    expect(planejarCards([produto()], { agora }).mensagemInterrupcao).toBe(MENSAGEM_INTERRUPCAO);
  });
});

describe("clampIntervalo - protecao contra bloqueio", () => {
  it("nunca deixa enviar mais rapido que o minimo", () => {
    expect(clampIntervalo(0)).toBe(INTERVALO_MIN_MS);
    expect(clampIntervalo(500)).toBe(INTERVALO_MIN_MS);
    expect(clampIntervalo(-1)).toBe(INTERVALO_MIN_MS);
  });

  it("limita o maximo", () => {
    expect(clampIntervalo(60000)).toBe(INTERVALO_MAX_MS);
  });

  it("aceita valor dentro da faixa", () => {
    expect(clampIntervalo(2500)).toBe(2500);
    expect(clampIntervalo(4000)).toBe(4000);
  });

  it("valor invalido cai no padrao", () => {
    expect(clampIntervalo(Number.NaN)).toBe(3000);
  });

  it("o plano respeita o limite mesmo se pedirem rapido demais", () => {
    const plano = planejarCards([produto({ id: "a" }), produto({ id: "b" })], { intervalMs: 100 });
    expect(plano.intervalMs).toBe(INTERVALO_MIN_MS);
    expect(plano.cards[1].delayMs).toBe(INTERVALO_MIN_MS);
  });
});

describe("agrupamento por material", () => {
  const lista = [
    produto({ id: "1", material: "tungstenio", price_cents: 54900 }),
    produto({ id: "2", material: "tungstenio", price_cents: 49900 }),
    produto({ id: "3", material: "aco", price_cents: 12900 }),
  ];

  it("agrupa por material", () => {
    const g = agruparPorMaterial(lista);
    expect(g.tungstenio).toHaveLength(2);
    expect(g.aco).toHaveLength(1);
  });

  it("gera a frase 'temos essas de tungstenio e essas de aco'", () => {
    const frase = resumoPorMaterial(lista, 60000);
    expect(frase).toContain("2 de Tungstenio");
    expect(frase).toContain("1 de Aco");
    expect(frase).toContain("R$");
    expect(frase).toContain("qual você prefere?");
  });

  it("com um material so nao faz a pergunta de escolha", () => {
    expect(resumoPorMaterial([produto({ material: "aco" })], null)).toBeNull();
  });

  it("produto sem material vai para 'outros' e nao vira pergunta", () => {
    const g = agruparPorMaterial([produto({ material: null })]);
    expect(g.outros).toHaveLength(1);
    expect(resumoPorMaterial([produto({ material: null })], null)).toBeNull();
  });
});
