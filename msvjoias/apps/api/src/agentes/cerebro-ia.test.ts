import { describe, expect, it } from "vitest";
import {
  TETO_PADRAO_CENTS, chaveParece, custoEmCents, dentroDoTeto, dica, podeTerCerebro, resumoDoGasto,
} from "./cerebro-ia";

/**
 * A trava que o Thiago pediu com todas as letras: cérebro SÓ NA MEL.
 * Não é opinião no comentário — a função recusa.
 */
describe("só quem não atende cliente liga cérebro", () => {
  it("a Mel pode", () => {
    expect(podeTerCerebro({ nome: "Mel", atende_cliente: 0 }).pode).toBe(true);
  });

  it("a Luna não pode, e a recusa diz por quê", () => {
    const v = podeTerCerebro({ nome: "Luna", atende_cliente: 1 });
    expect(v.pode).toBe(false);
    if (!v.pode) {
      expect(v.motivo).toContain("Luna");
      expect(v.motivo).toContain("preço, prazo e desconto viram invenção");
    }
  });

  it("vale para qualquer agente de atendimento, não só a Luna", () => {
    expect(podeTerCerebro({ nome: "Outra", atende_cliente: 1 }).pode).toBe(false);
  });
});

describe("a conta", () => {
  const preco = { entrada_1m: 2, saida_1m: 10 };

  it("um milhão de cada dá a soma dos dois preços", () => {
    expect(custoEmCents(1_000_000, 1_000_000, preco)).toBeCloseTo(1200, 5);
  });

  it("uma conversa típica custa centavos", () => {
    /* 6 mil de entrada, 400 de saída: a carga que a Mel leva por vez. */
    const c = custoEmCents(6_000, 400, preco);
    expect(c).toBeCloseTo(1.6, 2);
  });

  it("sem preço cadastrado, não inventa: zera e o medidor mostra os tokens", () => {
    expect(custoEmCents(6_000, 400, null)).toBe(0);
  });

  it("número negativo não vira desconto", () => {
    expect(custoEmCents(-100, -100, preco)).toBe(0);
  });
});

describe("o teto de gasto", () => {
  it("o padrão é ter teto: laço de IA é silencioso até a fatura", () => {
    expect(TETO_PADRAO_CENTS).toBeGreaterThan(0);
  });

  it("abaixo do teto, passa", () => {
    expect(dentroDoTeto(150, 200).pode).toBe(true);
  });

  it("no teto, para — e diz como soltar", () => {
    const v = dentroDoTeto(200, 200);
    expect(v.pode).toBe(false);
    if (!v.pode) {
      expect(v.motivo).toContain("US$ 2.00");
      expect(v.motivo).toContain("levantar o teto no card dela");
    }
  });

  it("teto zero é sem teto, e é decisão dele", () => {
    expect(dentroDoTeto(99_999, 0).pode).toBe(true);
  });
});

describe("a chave", () => {
  it("aceita uma chave com cara de chave", () => {
    expect(chaveParece("sk-proj-" + "a".repeat(40)).pode).toBe(true);
  });

  it("recusa vazia, curta, com espaço e com prefixo errado", () => {
    expect(chaveParece("").pode).toBe(false);
    expect(chaveParece("sk-123").pode).toBe(false);
    expect(chaveParece("sk-abc def" + "a".repeat(30)).pode).toBe(false);
    expect(chaveParece("ghp_" + "a".repeat(40)).pode).toBe(false);
  });

  it("a recusa de prefixo ensina o que conferir", () => {
    const v = chaveParece("ghp_" + "a".repeat(40));
    if (!v.pode) expect(v.motivo).toContain("copiou a chave certa");
  });

  it("a dica são só os quatro últimos: a chave nunca volta à tela", () => {
    expect(dica("sk-proj-abcdefgh1234")).toBe("1234");
    expect(dica("sk-proj-abcdefgh1234")).not.toContain("sk-");
  });
});

describe("o gasto na tela", () => {
  it("mostra dólar e real, com a conversão explícita", () => {
    const r = resumoDoGasto(540, 300, 6);
    expect(r.dolar).toBe("US$ 5.40");
    expect(r.real).toBe("R$ 32.40");
    expect(r.chamadas).toBe(300);
  });

  it("sem cotação, mostra só dólar em vez de chutar", () => {
    expect(resumoDoGasto(540, 300, null).real).toBeNull();
  });

  it("sem chamada nenhuma, não divide por zero", () => {
    expect(resumoDoGasto(0, 0, 6).porChamada).toBe("—");
  });
});
