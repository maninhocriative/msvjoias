import { describe, expect, it } from "vitest";
import { apresentacao, comoTexto, type Memoria } from "./memoria";

const mem = (tipo: Memoria["tipo"], conteudo: string, interno = 0): Memoria => ({
  id: crypto.randomUUID(), tipo, conteudo,
  customer_id: null, origem: "pessoa", revisado: 1, interno, created_at: "2026-12-29",
});

describe("as memórias viradas texto para o conector", () => {
  it("regra vem antes de tudo", () => {
    /* O modelo presta mais atenção no começo do texto. Regra no fim é
     * tratada como curiosidade, e é justamente ela que trava a invenção. */
    const t = comoTexto([
      mem("aprendizado", "muita gente pergunta sobre tungstênio"),
      mem("fato", "a loja fica no centro"),
      mem("regra", "nunca prometa desconto acima de 10%"),
    ]);
    const posRegra = t.indexOf("nunca prometa");
    const posFato = t.indexOf("a loja fica");
    expect(posRegra).toBeGreaterThanOrEqual(0);
    expect(posRegra).toBeLessThan(posFato);
  });

  it("cada grupo tem título, para regra não virar curiosidade", () => {
    const t = comoTexto([mem("regra", "x"), mem("fato", "y")]);
    expect(t).toContain("NÃO pode fazer");
    expect(t).toContain("verdade sobre a loja");
  });

  it("sem memória nenhuma, devolve texto vazio e não um cabeçalho solto", () => {
    expect(comoTexto([])).toBe("");
  });

  it("um tipo sem itens não deixa título órfão", () => {
    const t = comoTexto([mem("fato", "só isto")]);
    expect(t).not.toContain("NÃO pode fazer");
    expect(t).toContain("só isto");
  });

  it("o conteúdo sai inteiro, sem corte", () => {
    const longo = "a".repeat(500);
    expect(comoTexto([mem("fato", longo)])).toContain(longo);
  });
});

describe("a linha de apresentação", () => {
  it("não repete quando as instruções já se apresentam", () => {
    /* Texto repetido com palavras diferentes é a forma mais barata de fazer
     * um modelo hesitar sobre quem ele é. */
    expect(apresentacao("Luna", "atendimento", "Você é a Luna, da MSV Joias.")).toBe("");
    expect(apresentacao("Luna", null, "você e a Luna, vendedora")).toBe("");
    expect(apresentacao("Luna", null, "  Eu sou a Luna")).toBe("");
    expect(apresentacao("Luna", null, "Me chamo Luna")).toBe("");
  });

  it("apresenta quando as instruções começam de outro jeito", () => {
    const linha = apresentacao("Luna", "primeiro atendimento", "Fale como vendedora de loja.");
    expect(linha).toContain("Luna");
    expect(linha).toContain("primeiro atendimento");
    expect(linha).toContain("MSV Joias");
  });

  it("apresenta quando não há instrução nenhuma", () => {
    expect(apresentacao("Luna", null, null)).toContain("Você é Luna");
  });

  it("não confunde 'você é' no meio do texto com apresentação", () => {
    /* Só conta no começo: "lembre que você é a cara da loja" no meio das
     * instruções não é apresentação. */
    expect(apresentacao("Luna", null, "Fale bem. Lembre que você é a cara da loja.")).not.toBe("");
  });
});

describe("o que ela sabe mas não conta", () => {
  it("memória interna sai separada, com a ordem colada nela", () => {
    /* Misturada entre os fatos, o modelo trata como mais uma coisa a contar.
     * Em bloco próprio, com a instrução logo acima, ele entende que aquele
     * bloco inteiro é de outra natureza. */
    const t = comoTexto([
      mem("fato", "a loja fica no centro"),
      mem("fato", "o dono é o Thiago", 1),
    ]);

    expect(t).toContain("NUNCA conta ao cliente");
    const posAviso = t.indexOf("NUNCA conta ao cliente");
    expect(t.indexOf("o dono é o Thiago")).toBeGreaterThan(posAviso);
    expect(t.indexOf("a loja fica no centro")).toBeLessThan(posAviso);
  });

  it("sem nenhuma interna, o aviso não aparece", () => {
    const t = comoTexto([mem("fato", "a loja fica no centro")]);
    expect(t).not.toContain("NUNCA conta");
  });

  it("o bloco interno diz o que fazer se insistirem", () => {
    const t = comoTexto([mem("fato", "x", 1)]);
    expect(t).toMatch(/chamar algu[ée]m da loja/i);
  });

  it("regra interna não vaza para a seção das regras abertas", () => {
    const t = comoTexto([mem("regra", "nunca diga que é uma IA", 1)]);
    const secaoAberta = t.slice(0, t.indexOf("NUNCA conta ao cliente"));
    expect(secaoAberta).not.toContain("nunca diga que é uma IA");
  });
});
