import { describe, expect, it } from "vitest";
import { centavosParaCampo, centavosParaReais, lerCentavos } from "./moeda";

describe("lerCentavos", () => {
  it("le o formato brasileiro", () => {
    expect(lerCentavos("1.234,56")).toBe(123456);
    expect(lerCentavos("218,00")).toBe(21800);
    expect(lerCentavos("0,99")).toBe(99);
    expect(lerCentavos("1.234.567,89")).toBe(123456789);
  });

  it("le ponto como decimal — o bug que custou R$ 21.800", () => {
    // era isto que o campo mostrava, vindo de toFixed(2)
    expect(lerCentavos("218.00")).toBe(21800);
    expect(lerCentavos("129.90")).toBe(12990);
    expect(lerCentavos("0.5")).toBe(50);
    expect(lerCentavos("7.5")).toBe(750);
  });

  it("trata ponto com tres casas como milhar, que e o uso no Brasil", () => {
    expect(lerCentavos("1.234")).toBe(123400);
    expect(lerCentavos("1.234.567")).toBe(123456789 - 89); // 123456700
  });

  it("le numero inteiro", () => {
    expect(lerCentavos("218")).toBe(21800);
    expect(lerCentavos("0")).toBe(0);
  });

  it("aceita numero e prefixo de moeda", () => {
    expect(lerCentavos(218.5)).toBe(21850);
    expect(lerCentavos("R$ 218,00")).toBe(21800);
    expect(lerCentavos(" R$1.000,00 ")).toBe(100000);
  });

  it("devolve null quando nao da para ler", () => {
    expect(lerCentavos("")).toBeNull();
    expect(lerCentavos("abc")).toBeNull();
    expect(lerCentavos(null)).toBeNull();
    expect(lerCentavos(undefined)).toBeNull();
    expect(lerCentavos("12a3")).toBeNull();
  });

  it("nao perde centavo no arredondamento", () => {
    // 33,33 tres vezes tem de fechar 99,99
    const parcela = lerCentavos("33,33")!;
    expect(parcela * 3).toBe(9999);
    expect(lerCentavos("0,07")).toBe(7);
    expect(lerCentavos("1,005")).toBe(101); // meio centavo sobe
  });

  it("aceita negativo, para ajuste e estorno", () => {
    expect(lerCentavos("-50,00")).toBe(-5000);
  });
});

describe("ida e volta", () => {
  it("o que a tela mostra, a tela consegue ler de volta", () => {
    for (const cents of [0, 99, 21800, 123456, 123456789, 50]) {
      expect(lerCentavos(centavosParaCampo(cents))).toBe(cents);
    }
  });
});

describe("formatacao", () => {
  it("formata para campo e para exibicao", () => {
    expect(centavosParaCampo(21800)).toBe("218,00");
    expect(centavosParaCampo(123456)).toBe("1.234,56");
    expect(centavosParaReais(21800)).toContain("218,00");
    expect(centavosParaReais(null)).toBe("R$ 0,00");
  });
});
