import { describe, expect, it } from "vitest";
import { decidirQueda, esperaDaQueda } from "./quedas";

/**
 * A decisão por código de queda custou a sessão do número da loja.
 *
 * Em 29/12, durante uma instabilidade, veio um 401 ("aparelho removido").
 * O gateway apagava a sessão na primeira vez — e foi preciso parear de
 * novo, com o celular na mão. A documentação do sistema que já roda diz
 * para apagar só na segunda vez seguida.
 *
 * A regra de fundo: apagar a sessão é a ÚLTIMA coisa, porque é a única que
 * obriga alguém a ir buscar o celular.
 */
describe("o que fazer em cada queda", () => {
  it("515 e reinicio pedido, nao falha", () => {
    // vem logo depois de parear o QR com sucesso
    expect(decidirQueda(515, 1)).toBe("reabrir");
    expect(decidirQueda(515, 9)).toBe("reabrir");
  });

  it("440 e outra conexao: parar, nunca reconectar", () => {
    /* Reconectar aqui é o que mantém o loop vivo: a nova derruba esta,
     * esta derruba a nova, sem fim. */
    expect(decidirQueda(440, 1)).toBe("substituida");
  });

  it("403 e conta recusada: parar e avisar", () => {
    expect(decidirQueda(403, 1)).toBe("recusada");
  });

  it("401 tenta uma vez antes de apagar", () => {
    // foi este o caso que custou a sessão
    expect(decidirQueda(401, 1)).toBe("tentar");
    expect(decidirQueda(401, 2)).toBe("apagar");
  });

  it("500 aguenta seis vezes antes de apagar", () => {
    /* 500 cobre qualquer falha desconhecida da biblioteca: apagar por um
     * erro genérico é trocar problema passageiro por pareamento manual. */
    expect(decidirQueda(500, 5)).toBe("tentar");
    expect(decidirQueda(500, 6)).toBe("apagar");
  });

  it("instabilidade comum so tenta de novo", () => {
    for (const codigo of [408, 428, 503, 500 - 1]) {
      expect(decidirQueda(codigo, 20)).toBe("tentar");
    }
  });

  it("sem codigo, tenta de novo", () => {
    // não saber o motivo não é razão para apagar a sessão
    expect(decidirQueda(null, 50)).toBe("tentar");
    expect(decidirQueda(undefined, 50)).toBe("tentar");
  });
});

describe("espera entre tentativas", () => {
  it("dobra a cada vez", () => {
    expect(esperaDaQueda(0)).toBe(2_000);
    expect(esperaDaQueda(1)).toBe(4_000);
    expect(esperaDaQueda(2)).toBe(8_000);
  });

  it("para de crescer em um minuto", () => {
    // sem teto, uma noite de instabilidade deixaria a espera em horas
    expect(esperaDaQueda(30)).toBe(60_000);
  });
});
