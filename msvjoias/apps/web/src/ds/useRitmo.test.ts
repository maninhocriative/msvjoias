import { describe, expect, it } from "vitest";
import { intervaloDeBusca } from "./useRitmo";

/**
 * O ritmo de busca é a rede de segurança do chat: é o que cobre o evento
 * que o WebSocket perdeu. Espaçado demais, o atendente fica olhando uma
 * tela parada enquanto o cliente espera.
 */
const base = 10_000;

describe("de quanto em quanto a tela busca", () => {
  it("aba escondida não busca nada", () => {
    /* Aba esquecida aberta martelando o servidor a noite toda. */
    expect(intervaloDeBusca({ visivel: false, ativo: true, tempoReal: true }, base)).toBe(false);
    expect(intervaloDeBusca({ visivel: false, ativo: false, tempoReal: false }, base)).toBe(false);
  });

  it("sem push, busca no intervalo cheio: é o único canal", () => {
    expect(intervaloDeBusca({ visivel: true, ativo: true, tempoReal: false }, base)).toBe(base);
  });

  it("com push, a busca espaça — mas não a ponto de virar minutos", () => {
    const comPush = intervaloDeBusca({ visivel: true, ativo: true, tempoReal: true }, base);
    expect(comPush).toBeGreaterThan(base);
    /* Mais de um minuto de rede de segurança numa tela de atendimento é
     * tempo demais: o cliente já desistiu. */
    expect(comPush).toBeLessThanOrEqual(60_000);
  });

  it("sem interação recente, espaça mais", () => {
    const ativo = intervaloDeBusca({ visivel: true, ativo: true, tempoReal: false }, base) as number;
    const ocioso = intervaloDeBusca({ visivel: true, ativo: false, tempoReal: false }, base) as number;
    expect(ocioso).toBeGreaterThan(ativo);
  });

  it("push de pé nunca busca MAIS que sem push", () => {
    /* Seria o contrário do que o push existe para fazer. */
    for (const ativo of [true, false]) {
      const com = intervaloDeBusca({ visivel: true, ativo, tempoReal: true }, base) as number;
      const sem = intervaloDeBusca({ visivel: true, ativo, tempoReal: false }, base) as number;
      expect(com).toBeGreaterThanOrEqual(sem);
    }
  });
});
