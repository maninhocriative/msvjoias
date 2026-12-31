import { describe, expect, it } from "vitest";
import { responderComando } from "./comandos";
import type { Env } from "../types";

/** Um banco que responde zero a tudo: o que importa aqui é o que ela entende.
 *
 * `bind` devolve a si mesmo porque o levantamento passou a consultar com
 * parâmetro -- ele precisa saber qual é o número do dono para NÃO avisar o
 * dono sobre ele mesmo. Sem `bind` aqui, o teste quebrava por falta de
 * dublê, não por defeito no que ela entende. */
const resposta = {
  first: async () => ({ n: 0, total: 0, esperando: 0, falharam: 0 }),
  all: async () => ({ results: [] }),
  run: async () => ({ success: true }),
} as any;
resposta.bind = () => resposta;
const vazio = { DB: { prepare: () => resposta } } as unknown as Env;

const diz = async (texto: string) => (await responderComando(vazio, texto))?.texto ?? "";

describe("o que a Mel entende", () => {
  it("responde a um 'oi'", async () => {
    /* Ficar muda com um cumprimento parece defeito — e foi exatamente
     * assim que ela pareceu quebrada. */
    expect(await diz("Oi mel")).not.toBe("");
    expect(await diz("oi")).not.toBe("");
    expect(await diz("Bom dia")).not.toBe("");
  });

  it("entende o pedido com acento, sem acento e com pontuação", async () => {
    const a = await diz("quem está esperando?");
    const b = await diz("QUEM ESTA ESPERANDO");
    expect(a).toBe(b);
    expect(a).not.toMatch(/não entendi/i);
  });

  it("status, vendas e fila são pedidos diferentes", async () => {
    const status = await diz("status");
    const vendas = await diz("vendas de hoje");
    const fila = await diz("como está a fila");
    expect(new Set([status, vendas, fila]).size).toBe(3);
  });

  it("vendas responde em reais, não em centavos", async () => {
    expect(await diz("vendas")).toMatch(/R\$|Nenhuma venda/);
  });

  it("ajuda lista o que ela reconhece", async () => {
    const a = await diz("ajuda");
    for (const c of ["status", "esperando", "vendas", "fila"]) expect(a).toContain(c);
  });

  it("quando não entende, diz que não entendeu", async () => {
    /* Responder qualquer coisa é pior: ele acreditaria. */
    const r = await diz("manda um abraço pro cliente da peça de tungstênio");
    expect(r).toMatch(/não entendi/i);
    expect(r).toMatch(/ajuda/i);
  });

  it("aponta o ChatGPT para o que ela não faz", async () => {
    expect(await diz("blablabla")).toMatch(/ChatGPT/);
  });

  it("mensagem vazia não vira resposta", async () => {
    expect(await responderComando(vazio, "   ")).toBeNull();
  });
});
