import { describe, expect, it, vi } from "vitest";
import { criarCorrente } from "./ordem.js";

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

describe("um evento de cada vez, na ordem em que chegaram", () => {
  it("o lento NAO e ultrapassado pelo rapido que veio depois", async () => {
    const ordem: string[] = [];
    const c = criarCorrente();

    // o primeiro demora 50ms, o segundo e instantaneo
    void c.emOrdem(async () => { await espera(50); ordem.push("primeiro"); });
    void c.emOrdem(async () => { ordem.push("segundo"); });
    await c.esperar();

    expect(ordem).toEqual(["primeiro", "segundo"]);
  });

  it("sem a corrente, o rapido passaria na frente (e o defeito que isto conserta)", async () => {
    const ordem: string[] = [];
    // de proposito SEM corrente, para mostrar o que acontecia antes
    await Promise.all([
      (async () => { await espera(50); ordem.push("primeiro"); })(),
      (async () => { ordem.push("segundo"); })(),
    ]);
    expect(ordem).toEqual(["segundo", "primeiro"]);
  });

  it("nunca roda duas ao mesmo tempo", async () => {
    let rodando = 0;
    let juntas = 0;
    const c = criarCorrente();

    for (let i = 0; i < 8; i++) {
      void c.emOrdem(async () => {
        rodando += 1;
        if (rodando > 1) juntas += 1;
        await espera(5);
        rodando -= 1;
      });
    }
    await c.esperar();

    expect(juntas).toBe(0);
  });

  it("uma que FALHA nao congela as seguintes", async () => {
    const feitas: string[] = [];
    const falhas: unknown[] = [];
    const c = criarCorrente((e) => falhas.push(e));

    void c.emOrdem(async () => { throw new Error("mensagem com problema"); });
    void c.emOrdem(async () => { feitas.push("depois da falha"); });
    await c.esperar();

    expect(feitas).toEqual(["depois da falha"]);
    expect(falhas).toHaveLength(1);
  });

  it("dez eventos seguidos entram exatamente na ordem", async () => {
    const ordem: number[] = [];
    const c = criarCorrente();
    for (let i = 0; i < 10; i++) {
      // o primeiro e o mais lento: o pior caso para a ordem
      const atraso = 30 - i * 3;
      void c.emOrdem(async () => { await espera(atraso); ordem.push(i); });
    }
    await c.esperar();
    expect(ordem).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("da para esperar a corrente esvaziar no desligamento", async () => {
    const c = criarCorrente();
    void c.emOrdem(async () => { await espera(20); });
    void c.emOrdem(async () => { await espera(20); });
    expect(c.pendentes).toBe(2);
    await c.esperar();
    expect(c.pendentes).toBe(0);
  });

  it("falha nao derruba o processo: o erro vai para quem a corrente avisar", async () => {
    const avisado = vi.fn();
    const c = criarCorrente(avisado);
    void c.emOrdem(async () => { throw new Error("x"); });
    await c.esperar();
    expect(avisado).toHaveBeenCalledOnce();
  });
});

/* -----------------------------------------------------------------------
 * Os testes acima provam a CORRENTE. Estes provam que a sessao usa ela.
 * Trava certa que nao esta ligada no caminho nao barra nada.
 * --------------------------------------------------------------------- */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sessao = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "session.ts"),
  "utf8",
);

describe("a sessao trata os eventos pela corrente", () => {
  it("mensagem nova entra pela corrente, e nao solta", () => {
    const handler = sessao.indexOf('sock.ev.on("messages.upsert"');
    const entrega = sessao.indexOf("await entregarAoCrm(normalizadas)");
    const naCorrente = sessao.indexOf("void emOrdem(async () => {", handler);
    expect(handler).toBeGreaterThan(-1);
    expect(naCorrente).toBeGreaterThan(handler);
    expect(naCorrente).toBeLessThan(entrega);
  });

  it("o recibo de leitura tambem: nao pode chegar antes da mensagem", () => {
    const handler = sessao.indexOf('sock.ev.on("messages.update"');
    const naCorrente = sessao.indexOf("void emOrdem(", handler);
    const entrega = sessao.indexOf("entregarRecibos(", handler);
    expect(naCorrente).toBeGreaterThan(handler);
    expect(naCorrente).toBeLessThan(entrega);
  });

  it("o download do anexo fica FORA da corrente: video nao segura mensagem", () => {
    // chamado com void, sem await, de proposito
    expect(sessao).toContain("void baixarAnexos(messages, normalizadas)");
    expect(sessao).not.toContain("await baixarAnexos(");
  });

  it("o desligamento espera o que esta em tratamento", () => {
    const encerrar = sessao.indexOf("export async function encerrar");
    const espera = sessao.indexOf("corrente.esperar()", encerrar);
    const fecha = sessao.indexOf("sock?.end(undefined)", encerrar);
    expect(espera).toBeGreaterThan(encerrar);
    // esperar DEPOIS de fechar o socket nao adianta
    expect(espera).toBeLessThan(fecha);
  });
});
