import { describe, expect, it } from "vitest";
import { dividirLote, esperaDaEntrega, loteFoiRecusado, TENTATIVAS } from "./lote.js";

describe("lote recusado se divide em vez de levar as boas junto", () => {
  it("divide em dois, com a metade maior na frente", () => {
    expect(dividirLote([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]);
    expect(dividirLote([1, 2])).toEqual([[1], [2]]);
  });

  it("para de dividir quando sobra uma: e o fim da busca, nao um laco", () => {
    expect(dividirLote([1])).toEqual([]);
    expect(dividirLote([])).toEqual([]);
  });

  it("dividindo sempre, chega na mensagem ruim sem perder as outras", () => {
    /* Simula o que o codigo faz: a mensagem 7 e a ruim, as outras 19 sao de
     * clientes de verdade. Antes, as 20 iam para o lixo. */
    const ruim = 7;
    const fila: number[][] = [Array.from({ length: 20 }, (_, i) => i)];
    const entregues: number[] = [];
    const descartadas: number[] = [];

    let voltas = 0;
    while (fila.length && voltas++ < 200) {
      const lote = fila.shift()!;
      if (!lote.includes(ruim)) { entregues.push(...lote); continue; }
      const partes = dividirLote(lote);
      if (partes.length) fila.unshift(...partes);
      else descartadas.push(...lote);
    }

    expect(descartadas).toEqual([ruim]);
    expect(entregues.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i).filter((n) => n !== ruim),
    );
  });

  it("reconhece so os codigos que sao culpa do lote", () => {
    expect(loteFoiRecusado(400)).toBe(true);
    expect(loteFoiRecusado(413)).toBe(true);
    expect(loteFoiRecusado(422)).toBe(true);
    // estes NAO sao culpa do lote: token trocado, CRM publicando, rede
    expect(loteFoiRecusado(401)).toBe(false);
    expect(loteFoiRecusado(404)).toBe(false);
    expect(loteFoiRecusado(500)).toBe(false);
    expect(loteFoiRecusado(null)).toBe(false);
  });

  it("a espera dobra ate um minuto e nao passa disso", () => {
    expect(esperaDaEntrega(0)).toBe(1_000);
    expect(esperaDaEntrega(1)).toBe(2_000);
    expect(esperaDaEntrega(5)).toBe(32_000);
    expect(esperaDaEntrega(6)).toBe(60_000);
    expect(esperaDaEntrega(99)).toBe(60_000);
  });

  it("insiste muito mais que as tres de antes: oscilacao curta nao perde mensagem", () => {
    expect(TENTATIVAS).toBeGreaterThanOrEqual(10);
    const total = Array.from({ length: TENTATIVAS }, (_, i) => esperaDaEntrega(i)).reduce((a, b) => a + b, 0);
    // cerca de dez minutos: da para um deploy do CRM passar
    expect(total).toBeGreaterThan(5 * 60_000);
    // mas tem teto: fila que nunca esvazia mata o processo no plano free
    expect(total).toBeLessThan(20 * 60_000);
  });
});

/* -----------------------------------------------------------------------
 * E a entrega usa isso de verdade?
 * --------------------------------------------------------------------- */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const inbox = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "inbox.ts"),
  "utf8",
);

describe("a entrega ao CRM divide em vez de descartar", () => {
  it("o 4xx que descartava o lote inteiro NAO existe mais", () => {
    // a linha que jogava fora mensagem de cliente com um erro no log
    expect(inbox).not.toContain("resposta.status >= 400 && resposta.status < 500");
  });

  it("lote recusado vira duas metades no mesmo lugar da fila", () => {
    expect(inbox).toContain("fila.splice(0, 1, ...partes)");
  });

  it("so registra e deixa para tras quando sobrou UMA mensagem", () => {
    const dividiu = inbox.indexOf("const partes = dividirLote(lote)");
    const desistiu = inbox.indexOf("mensagem recusada pelo CRM");
    expect(dividiu).toBeGreaterThan(-1);
    // desistir antes de tentar dividir levaria as boas junto
    expect(dividiu).toBeLessThan(desistiu);
  });

  it("insiste o teto novo, e nao as tres de antes", () => {
    expect(inbox).toContain("tentativa < TENTATIVAS");
    expect(inbox).not.toContain("const esperas = [0, 2_000, 6_000]");
  });
});
