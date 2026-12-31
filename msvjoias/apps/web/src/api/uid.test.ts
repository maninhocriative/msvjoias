import { describe, expect, it } from "vitest";
import { ErroDeEnvio, novoUid, uidValido } from "./uid";

describe("identificador criado pela tela", () => {
  it("sai no formato que o WhatsApp aceita", () => {
    for (let i = 0; i < 50; i++) expect(uidValido(novoUid())).toBe(true);
  });

  it("nunca repete: cem seguidos sao cem diferentes", () => {
    const vistos = new Set(Array.from({ length: 100 }, () => novoUid()));
    expect(vistos.size).toBe(100);
  });

  it("recusa o que nao e identificador", () => {
    expect(uidValido("3EB0abcdefabcdefabcd")).toBe(false); // minusculo
    expect(uidValido("3EB0")).toBe(false);
    expect(uidValido(null)).toBe(false);
  });

  it("envio incerto NAO e erro comum: a tela precisa diferenciar", () => {
    expect(new ErroDeEnvio("x", "SEND_UNCERTAIN").incerto).toBe(true);
    expect(new ErroDeEnvio("x", "SEND_REFUSED").incerto).toBe(false);
    expect(new ErroDeEnvio("x").incerto).toBe(false);
  });
});
