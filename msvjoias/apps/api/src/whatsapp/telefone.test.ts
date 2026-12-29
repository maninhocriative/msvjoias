import { describe, expect, it } from "vitest";
import { mesmoContato, telefoneValido, variacoes } from "./telefone";

describe("telefone que pode virar conversa", () => {
  it("aceita celular brasileiro com e sem o nono dígito", () => {
    /* Os dois existem no WhatsApp: números antigos ficaram sem o 9. */
    expect(telefoneValido("5592984153396")).toBe(true);  // 13 dígitos
    expect(telefoneValido("559284078295")).toBe(true);   // 12 dígitos
  });

  it("recusa número curto demais para ser telefone", () => {
    expect(telefoneValido("5592")).toBe(false);
    expect(telefoneValido("123")).toBe(false);
  });

  it("recusa identificador interno do WhatsApp disfarçado de número", () => {
    /* Um LID não convertido vem como número longo demais. */
    expect(telefoneValido("1234567890123456789")).toBe(false);
  });

  it("recusa número todo igual", () => {
    expect(telefoneValido("5555555555555")).toBe(false);
    expect(telefoneValido("000000000000")).toBe(false);
  });

  it("recusa DDD que não existe", () => {
    expect(telefoneValido("5509984153396")).toBe(false); // DDD 09
    expect(telefoneValido("5501984153396")).toBe(false); // DDD 01
  });

  it("recusa celular de 9 dígitos que não começa com 9", () => {
    expect(telefoneValido("5592884153396")).toBe(false);
  });

  it("não aplica a regra brasileira a número estrangeiro", () => {
    /* 1 (415) 555-2671 — nos Estados Unidos, 11 dígitos é o normal. */
    expect(telefoneValido("14155552671")).toBe(true);
    /* 351 912 345 678 — Portugal. */
    expect(telefoneValido("351912345678")).toBe(true);
  });

  it("vazio e lixo não passam", () => {
    expect(telefoneValido("")).toBe(false);
    expect(telefoneValido(null)).toBe(false);
    expect(telefoneValido("abc")).toBe(false);
  });
});

describe("o mesmo contato escrito de dois jeitos", () => {
  it("com e sem o nono dígito é a mesma pessoa", () => {
    expect(mesmoContato("5592984153396", "559284153396")).toBe(true);
  });

  it("números diferentes continuam diferentes", () => {
    expect(mesmoContato("5592984153396", "5592984153397")).toBe(false);
  });

  it("fora do Brasil, um dígito a mais é outra pessoa", () => {
    /* Sem esta trava, dois clientes dos Estados Unidos viram um só. */
    expect(mesmoContato("14155552671", "4155552671")).toBe(false);
  });

  it("devolve as duas formas do número brasileiro", () => {
    expect(variacoes("5592984153396").sort()).toEqual(["559284153396", "5592984153396"]);
    expect(variacoes("559284153396").sort()).toEqual(["559284153396", "5592984153396"]);
  });

  it("número estrangeiro tem uma forma só", () => {
    expect(variacoes("14155552671")).toEqual(["14155552671"]);
  });
});
