import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { enviarEmFila } from "./enviarEmFila";

describe("enviarEmFila — proteção contra bloqueio", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("envia um de cada vez, nunca em paralelo", async () => {
    let emVoo = 0;
    let maxSimultaneo = 0;
    const enviar = vi.fn(async () => {
      emVoo++;
      maxSimultaneo = Math.max(maxSimultaneo, emVoo);
      await Promise.resolve();
      emVoo--;
    });

    const p = enviarEmFila([1, 2, 3, 4], enviar, () => {}, 3000);
    await vi.runAllTimersAsync();
    await p;

    expect(enviar).toHaveBeenCalledTimes(4);
    expect(maxSimultaneo).toBe(1);   // o ponto todo: nunca dois ao mesmo tempo
  });

  it("espera entre um envio e o próximo", async () => {
    const momentos: number[] = [];
    const p = enviarEmFila([1, 2, 3], async () => { momentos.push(Date.now()); }, () => {}, 3000);
    await vi.runAllTimersAsync();
    await p;

    expect(momentos).toHaveLength(3);
    // pelo menos o intervalo mínimo entre cada um
    expect(momentos[1] - momentos[0]).toBeGreaterThanOrEqual(3000);
    expect(momentos[2] - momentos[1]).toBeGreaterThanOrEqual(3000);
  });

  it("não espera depois do último — não atrasa a tela à toa", async () => {
    const inicio = Date.now();
    const p = enviarEmFila([1], async () => {}, () => {}, 5000);
    await vi.runAllTimersAsync();
    await p;
    expect(Date.now() - inicio).toBeLessThan(1000);
  });

  it("respeita o piso de 2s mesmo se pedirem mais rápido", async () => {
    const momentos: number[] = [];
    const p = enviarEmFila([1, 2], async () => { momentos.push(Date.now()); }, () => {}, 50);
    await vi.runAllTimersAsync();
    await p;
    expect(momentos[1] - momentos[0]).toBeGreaterThanOrEqual(2000);
  });

  it("uma falha não derruba a fila", async () => {
    const enviados: number[] = [];
    const enviar = vi.fn(async (n: number) => {
      if (n === 2) throw new Error("falhou");
      enviados.push(n);
    });

    const p = enviarEmFila([1, 2, 3], enviar, () => {}, 2000);
    await vi.runAllTimersAsync();
    const falhas = await p;

    expect(falhas).toBe(1);
    expect(enviados).toEqual([1, 3]);   // continuou depois do erro
  });

  it("relata o progresso a cada item", async () => {
    const progresso: Array<{ done: number; failed: number }> = [];
    const p = enviarEmFila([1, 2, 3], async () => {}, (x) => progresso.push({ done: x.done, failed: x.failed }), 2000);
    await vi.runAllTimersAsync();
    await p;

    expect(progresso.map((x) => x.done)).toEqual([1, 2, 3]);
  });

  it("lista vazia não quebra", async () => {
    const p = enviarEmFila([], async () => {}, () => {}, 2000);
    await vi.runAllTimersAsync();
    expect(await p).toBe(0);
  });
});
