import { describe, it, expect } from "vitest";
import { intervaloDeBusca } from "./useRitmo";

const BASE = 10_000;

describe("intervaloDeBusca — custo no servidor", () => {
  it("aba escondida nao busca nada", () => {
    expect(intervaloDeBusca({ visivel: false, ativo: true, tempoReal: true }, BASE)).toBe(false);
    expect(intervaloDeBusca({ visivel: false, ativo: false, tempoReal: false }, BASE)).toBe(false);
  });

  it("com push de pe, a busca vira rede de seguranca", () => {
    // usuario olhando: 6x mais espacado que o polling puro
    expect(intervaloDeBusca({ visivel: true, ativo: true, tempoReal: true }, BASE)).toBe(60_000);
    // usuario parado: ainda mais espacado
    expect(intervaloDeBusca({ visivel: true, ativo: false, tempoReal: true }, BASE)).toBe(120_000);
  });

  it("sem push, a busca e o unico canal e fica mais apertada", () => {
    expect(intervaloDeBusca({ visivel: true, ativo: true, tempoReal: false }, BASE)).toBe(BASE);
    expect(intervaloDeBusca({ visivel: true, ativo: false, tempoReal: false }, BASE)).toBe(40_000);
  });

  it("push sempre custa menos que ficar sem push", () => {
    const com = intervaloDeBusca({ visivel: true, ativo: true, tempoReal: true }, BASE) as number;
    const sem = intervaloDeBusca({ visivel: true, ativo: true, tempoReal: false }, BASE) as number;
    expect(com).toBeGreaterThan(sem);
  });

  it("usuario parado nunca busca mais que usuario ativo", () => {
    for (const tempoReal of [true, false]) {
      const ativo = intervaloDeBusca({ visivel: true, ativo: true, tempoReal }, BASE) as number;
      const parado = intervaloDeBusca({ visivel: true, ativo: false, tempoReal }, BASE) as number;
      expect(parado).toBeGreaterThanOrEqual(ativo);
    }
  });
});

describe("economia real", () => {
  /** requisicoes por hora, por aba */
  const porHora = (ms: number | false) => (ms === false ? 0 : Math.round(3_600_000 / ms));

  it("corta a carga do cenario que estava em producao", () => {
    // antes: 10s fixos, mesmo com aba escondida e mesmo com websocket aberto
    const antes = porHora(10_000);
    const agora = porHora(intervaloDeBusca({ visivel: true, ativo: true, tempoReal: true }, BASE));
    expect(antes).toBe(360);
    expect(agora).toBe(60);
    expect(agora).toBeLessThan(antes / 5);
  });

  it("aba esquecida aberta deixa de custar qualquer coisa", () => {
    expect(porHora(intervaloDeBusca({ visivel: false, ativo: false, tempoReal: true }, BASE))).toBe(0);
  });
});
