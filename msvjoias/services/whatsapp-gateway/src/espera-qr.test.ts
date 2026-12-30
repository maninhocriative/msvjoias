import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { EsperaDoQr } from "./espera";

/**
 * A espera pelo QR, exercitada de verdade — o módulo real, não uma cópia.
 *
 * Um teste anterior conferia se uma LINHA existia no código, e por isso uma
 * trava foi publicada hoje sem barrar nada. Aqui a classe roda: se o
 * comportamento mudar, o teste quebra, mesmo que o texto continue igual.
 */
describe("esperar o QR chegar", () => {
  it("devolve na hora o código que já existe", async () => {
    const e = new EsperaDoQr();
    e.entregar("codigo-1");
    await expect(e.esperar(12_000)).resolves.toBe("codigo-1");
  });

  it("segura a resposta até o código chegar", async () => {
    /* É isto que faz o pareamento parecer imediato: sem esperar, a tela
     * recebe null e só descobre no ciclo seguinte, 3 segundos depois. */
    const e = new EsperaDoQr();

    let respondeu = false;
    const pedido = e.esperar(12_000).then((r) => { respondeu = true; return r; });

    await new Promise((ok) => setTimeout(ok, 20));
    expect(respondeu).toBe(false);

    e.entregar("codigo-2");
    await expect(pedido).resolves.toBe("codigo-2");
  });

  it("desiste no prazo, para a tela não ficar pendurada", async () => {
    vi.useFakeTimers();
    const e = new EsperaDoQr();
    const pedido = e.esperar(12_000);

    await vi.advanceTimersByTimeAsync(12_001);
    await expect(pedido).resolves.toBeNull();
    vi.useRealTimers();
  });

  it("atende várias telas ao mesmo tempo com o mesmo código", async () => {
    const e = new EsperaDoQr();
    const tres = [e.esperar(12_000), e.esperar(12_000), e.esperar(12_000)];

    e.entregar("codigo-3");
    await expect(Promise.all(tres)).resolves.toEqual(["codigo-3", "codigo-3", "codigo-3"]);
  });

  it("a fila esvazia depois de entregar", async () => {
    /* Fila que só cresce é vazamento: cada pedido somaria uma função
     * pendurada para sempre. */
    const e = new EsperaDoQr();
    const pedido = e.esperar(12_000);
    expect(e.pendentes).toBe(1);

    e.entregar("codigo-4");
    await pedido;
    expect(e.pendentes).toBe(0);
  });

  it("quem desistiu no prazo sai da fila", async () => {
    vi.useFakeTimers();
    const e = new EsperaDoQr();
    const pedido = e.esperar(12_000);

    await vi.advanceTimersByTimeAsync(12_001);
    await pedido;
    expect(e.pendentes).toBe(0);
    vi.useRealTimers();
  });

  it("código que chega depois do prazo não ressuscita a resposta", async () => {
    /* Resolver duas vezes seria erro silencioso: a tela já seguiu com o null. */
    vi.useFakeTimers();
    const e = new EsperaDoQr();
    const pedido = e.esperar(12_000);

    await vi.advanceTimersByTimeAsync(12_001);
    e.entregar("tarde-demais");
    await expect(pedido).resolves.toBeNull();
    vi.useRealTimers();
  });

  it("limpar apaga o código, e aí a próxima espera de novo", async () => {
    vi.useFakeTimers();
    const e = new EsperaDoQr();
    e.entregar("codigo-5");
    expect(e.atual).toBe("codigo-5");

    e.limpar();
    const pedido = e.esperar(12_000);
    await vi.advanceTimersByTimeAsync(12_001);
    await expect(pedido).resolves.toBeNull();
    vi.useRealTimers();
  });

  it("entregar duas vezes seguidas deixa o último valendo", async () => {
    const e = new EsperaDoQr();
    e.entregar("velho");
    e.entregar("novo");
    await expect(e.esperar(12_000)).resolves.toBe("novo");
  });

  it("a rota do QR usa a espera, e não o código cru", () => {
    /* Esta é a única verificação de texto aqui, e existe porque o fio entre
     * a rota e a classe não dá para exercitar sem subir o servidor. */
    const idx = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const rota = idx.slice(idx.indexOf('app.get("/qr"'), idx.indexOf('app.get("/foto'));
    expect(rota).toContain("await esperarPeloQr(");
    expect(rota).not.toContain("qrDataUrl: getQr()");
  });
});
