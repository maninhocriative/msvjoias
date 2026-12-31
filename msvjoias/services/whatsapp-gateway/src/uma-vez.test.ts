import { describe, expect, it } from "vitest";
import { criarUmaVez, uidValido } from "./uma-vez.js";

const UID = "3EB0" + "A1B2C3D4E5F6071829";

describe("o mesmo envio pedido duas vezes sai uma vez so", () => {
  it("o pedido repetido NAO manda de novo: devolve o resultado do primeiro", async () => {
    let saidas = 0;
    const umaVez = criarUmaVez<string>();
    const enviar = async () => { saidas++; return `id-${saidas}`; };

    const a = await umaVez.fazer(UID, enviar);
    const b = await umaVez.fazer(UID, enviar);

    expect(saidas).toBe(1);
    expect(b).toBe(a);
  });

  it("pedido repetido ENQUANTO o primeiro ainda sai tambem nao duplica", async () => {
    let saidas = 0;
    let liberar: (v: string) => void = () => {};
    const umaVez = criarUmaVez<string>();
    const enviar = () => {
      saidas++;
      return new Promise<string>((ok) => { liberar = ok; });
    };

    const a = umaVez.fazer(UID, enviar);
    const b = umaVez.fazer(UID, enviar); // o primeiro ainda nao respondeu
    liberar("id-unico");

    expect(await a).toBe("id-unico");
    expect(await b).toBe("id-unico");
    expect(saidas).toBe(1);
  });

  it("chaves diferentes sao mensagens diferentes: as duas saem", async () => {
    let saidas = 0;
    const umaVez = criarUmaVez<number>();
    const enviar = async () => ++saidas;

    await umaVez.fazer(UID, enviar);
    await umaVez.fazer("3EB0" + "FFFFFFFFFFFFFFFFFF", enviar);

    expect(saidas).toBe(2);
  });

  it("envio que FALHOU pode ser tentado de novo, senao a mensagem nunca mais sai", async () => {
    let tentativas = 0;
    const umaVez = criarUmaVez<string>();
    const enviar = async () => {
      tentativas++;
      if (tentativas === 1) throw new Error("WhatsApp desconectado");
      return "saiu na segunda";
    };

    await expect(umaVez.fazer(UID, enviar)).rejects.toThrow("desconectado");
    expect(await umaVez.fazer(UID, enviar)).toBe("saiu na segunda");
    expect(tentativas).toBe(2);
  });

  it("nao cresce para sempre: passa do limite e esquece o mais velho", async () => {
    const umaVez = criarUmaVez<number>(3);
    for (let i = 0; i < 10; i++) await umaVez.fazer(`chave-${i}`, async () => i);
    expect(umaVez.tamanho).toBeLessThanOrEqual(3);
  });

  it("so aceita identificador no formato do WhatsApp", () => {
    expect(uidValido(UID)).toBe(true);
    expect(uidValido("3EB0" + "a1b2c3d4e5f6071829")).toBe(false); // minusculo
    expect(uidValido("3EB0" + "A1B2")).toBe(false);               // curto
    expect(uidValido("ABCD" + "A1B2C3D4E5F6071829")).toBe(false); // sem o prefixo
    expect(uidValido(undefined)).toBe(false);
    expect(uidValido("")).toBe(false);
  });
});
