import { describe, expect, it } from "vitest";
import {
  dentroDaJanela, HORA_FIM, HORA_INICIO, horaEmManaus,
  POR_DIA, POR_HORA, vereditoDoRitmo,
} from "./ritmo-da-fila.js";

/** Hora de Manaus -> o instante UTC correspondente. Manaus e UTC-4. */
const emManaus = (dia: string, hora: number, minuto = 0) =>
  new Date(Date.UTC(2026, 11, Number(dia), hora + 4, minuto));

describe("a hora de Manaus, nao a do servidor", () => {
  it("converte certo: 23h UTC e 19h em Manaus", () => {
    expect(horaEmManaus(new Date("2026-12-31T23:00:00Z"))).toBe(19);
  });

  it("vira o dia pelo lado certo: 02h UTC ainda e 22h do dia anterior em Manaus", () => {
    expect(horaEmManaus(new Date("2026-12-31T02:00:00Z"))).toBe(22);
  });
});

describe("a janela de 8h as 21h", () => {
  it("as bordas, uma por uma", () => {
    expect(dentroDaJanela(emManaus("31", 7, 59))).toBe(false);
    expect(dentroDaJanela(emManaus("31", 8, 0))).toBe(true);
    expect(dentroDaJanela(emManaus("31", 20, 59))).toBe(true);
    expect(dentroDaJanela(emManaus("31", 21, 0))).toBe(false);
    expect(dentroDaJanela(emManaus("31", 21, 1))).toBe(false);
  });

  it("a madrugada inteira esta fora: foi ela que custou o numero", () => {
    for (const h of [0, 1, 2, 3, 4, 5, 6, 7, 22, 23]) {
      expect(dentroDaJanela(emManaus("31", h))).toBe(false);
    }
  });

  it("o horario comercial inteiro esta dentro", () => {
    for (let h = HORA_INICIO; h < HORA_FIM; h++) {
      expect(dentroDaJanela(emManaus("31", h))).toBe(true);
    }
  });
});

describe("o veredito da fila", () => {
  const dia = emManaus("31", 14);
  const madrugada = emManaus("31", 3);

  it("deixa passar no horario e dentro dos tetos", () => {
    expect(vereditoDoRitmo(dia, 0, 0)).toEqual({ pode: true });
    expect(vereditoDoRitmo(dia, POR_HORA - 1, POR_DIA - 1)).toEqual({ pode: true });
  });

  it("de madrugada NAO passa, nem com a fila vazia", () => {
    const v = vereditoDoRitmo(madrugada, 0, 0);
    expect(v.pode).toBe(false);
    expect(v.pode === false && v.motivo).toMatch(/Fora da janela/);
  });

  it("a janela vem ANTES dos tetos: de madrugada o motivo e o horario", () => {
    // importa para o log dizer a verdade sobre por que nao saiu
    const v = vereditoDoRitmo(madrugada, 999, 999);
    expect(v.pode === false && v.motivo).toMatch(/Fora da janela/);
  });

  it("para no teto por hora", () => {
    const v = vereditoDoRitmo(dia, POR_HORA, 0);
    expect(v.pode).toBe(false);
    expect(v.pode === false && v.motivo).toMatch(/por hora/);
  });

  it("para no teto por dia", () => {
    const v = vereditoDoRitmo(dia, 0, POR_DIA);
    expect(v.pode).toBe(false);
    expect(v.pode === false && v.motivo).toMatch(/por dia/);
  });

  it("os tetos sao os mesmos que o gateway ja usava", () => {
    expect(POR_HORA).toBe(30);
    expect(POR_DIA).toBe(100);
  });
});

/* -----------------------------------------------------------------------
 * E a rota da fila obedece? Decisao certa fora do caminho nao barra nada.
 * --------------------------------------------------------------------- */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rota = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "routes", "whatsapp-gateway.ts"),
  "utf8",
);

describe("a rota que entrega a fila obedece o ritmo", () => {
  it("consulta o veredito antes de reservar a mensagem", () => {
    const veredito = rota.indexOf("vereditoDoRitmo(quando");
    const reserva = rota.indexOf("SET status = 'sending'");
    expect(veredito).toBeGreaterThan(-1);
    // reservar primeiro e perguntar depois deixaria a mensagem presa em 'sending'
    expect(veredito).toBeLessThan(reserva);
  });

  it("conta do sent_at do banco, e nao de um contador na memoria", () => {
    expect(rota).toContain("WHERE status = 'sent' AND channel = 'whatsapp' AND sent_at >");
  });

  it("fora da janela a fila ESPERA, nao falha", () => {
    // marcar como falha faria a mensagem morrer por ter sido agendada de noite
    expect(rota).toContain("esperando: true");
    const trecho = rota.slice(rota.indexOf("if (!ritmo.pode)"), rota.indexOf("if (!ritmo.pode)") + 400);
    expect(trecho).not.toContain("'failed'");
  });
});
