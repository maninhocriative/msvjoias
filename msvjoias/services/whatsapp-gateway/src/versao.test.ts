import { describe, expect, it, vi } from "vitest";
import { escolherVersao, LIMITE_DA_CONSULTA_MS } from "./versao.js";

const nunca = () => new Promise<{ version: [number, number, number] }>(() => {});

describe("a versao do WhatsApp nao segura a conexao", () => {
  it("usa a versao consultada quando ela chega a tempo", async () => {
    const v = await escolherVersao(async () => ({ version: [2, 3000, 1] }));
    expect(v).toEqual([2, 3000, 1]);
  });

  it("desiste no prazo quando a consulta nao responde, em vez de esperar para sempre", async () => {
    vi.useFakeTimers();
    try {
      const pedido = escolherVersao(nunca, 5_000);
      let terminou = false;
      void pedido.then(() => { terminou = true; });

      // antes do prazo ainda esta esperando
      await vi.advanceTimersByTimeAsync(4_900);
      expect(terminou).toBe(false);

      await vi.advanceTimersByTimeAsync(200);
      expect(await pedido).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("consulta que falha nao derruba a abertura: volta undefined", async () => {
    const v = await escolherVersao(async () => { throw new Error("sem internet"); });
    expect(v).toBeUndefined();
  });

  it("o prazo padrao e o da documentacao: 5 segundos", () => {
    expect(LIMITE_DA_CONSULTA_MS).toBe(5_000);
  });

  it("nao deixa relogio pendurado depois de responder", async () => {
    vi.useFakeTimers();
    try {
      await escolherVersao(async () => ({ version: [2, 1, 1] }), 60_000);
      // se o setTimeout tivesse ficado de pe, haveria timer na fila
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
