import { describe, expect, it } from "vitest";
import { lerCardProduto } from "./cardProduto";
import { separarFormatacao } from "./formatoWhatsApp";

describe("lerCardProduto", () => {
  it("le o formato atual do catalogo, com descricao", () => {
    const card = lerCardProduto(
      "*1. Alianca Tungstenio Dourada*\n" +
        "✨ Tungstenio · Dourado · Polido · 6mm\n" +
        "📦 SKU: E0612016\n" +
        "💰 R$ 399,00\n" +
        "💍 Valor da unidade. O par sai por R$ 798,00.\n" +
        "📏 Tamanhos: 14, 16, 18\n" +
        "Acabamento espelhado, nao escurece com o tempo.",
    );
    expect(card).toEqual({
      nome: "Alianca Tungstenio Dourada",
      atributos: "Tungstenio · Dourado · Polido · 6mm",
      sku: "E0612016",
      preco: "R$ 399,00",
      nota: "Valor da unidade. O par sai por R$ 798,00.",
      tamanhos: "14, 16, 18",
      descricao: "Acabamento espelhado, nao escurece com o tempo.",
    });
  });

  it("le o formato antigo, que so tem nome e valor", () => {
    expect(lerCardProduto("*OCULOS 06*\nValor: R$ 399,00")).toEqual({
      nome: "OCULOS 06",
      preco: "R$ 399,00",
    });
  });

  it("nao confunde recado em negrito com card", () => {
    expect(lerCardProduto("*Atencao*\nchegamos as 18h")).toBeNull();
    expect(lerCardProduto("*So uma linha*")).toBeNull();
    expect(lerCardProduto("")).toBeNull();
    expect(lerCardProduto(null)).toBeNull();
  });
});

describe("separarFormatacao", () => {
  it("marca negrito, italico, riscado e mono", () => {
    expect(separarFormatacao("*oi* _tudo_ ~bem~ ```cod```")).toEqual([
      { tipo: "negrito", valor: "oi" },
      { tipo: "texto", valor: " " },
      { tipo: "italico", valor: "tudo" },
      { tipo: "texto", valor: " " },
      { tipo: "riscado", valor: "bem" },
      { tipo: "texto", valor: " " },
      { tipo: "mono", valor: "cod" },
    ]);
  });

  it("deixa em paz o que nao e formatacao", () => {
    // asterisco entre numeros e multiplicacao, nao negrito
    expect(separarFormatacao("2*3*4")).toEqual([{ tipo: "texto", valor: "2*3*4" }]);
    // sem fechamento, fica literal
    expect(separarFormatacao("*aberto")).toEqual([{ tipo: "texto", valor: "*aberto" }]);
    // nao atravessa linha
    expect(separarFormatacao("*um\ndois*")).toEqual([{ tipo: "texto", valor: "*um\ndois*" }]);
    // vazio e espaco ficam literais
    expect(separarFormatacao("** e * *")).toEqual([{ tipo: "texto", valor: "** e * *" }]);
  });

  it("preserva o preco com asterisco do catalogo", () => {
    expect(separarFormatacao("*OCULOS 06*\nValor: R$ 399,00")).toEqual([
      { tipo: "negrito", valor: "OCULOS 06" },
      { tipo: "texto", valor: "\nValor: R$ 399,00" },
    ]);
  });
});
