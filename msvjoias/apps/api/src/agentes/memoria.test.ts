import { describe, expect, it } from "vitest";
import { apresentacao, comoTexto, type Memoria } from "./memoria";

const mem = (tipo: Memoria["tipo"], conteudo: string): Memoria => ({
  id: crypto.randomUUID(), tipo, conteudo,
  customer_id: null, origem: "pessoa", revisado: 1, created_at: "2026-12-29",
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
