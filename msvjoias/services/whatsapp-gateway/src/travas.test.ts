import { beforeEach, describe, expect, it } from "vitest";
import { estadoDoRitmo, podeEnviar, registrarEnvio, registrarFalha, zerarRitmo } from "./ritmo";
import { conferirSpintax, girar } from "./spintax";
import { jidDe, tempoDigitando } from "./sender";

/**
 * Estas travas sao o que separa "sistema funcionando" de "numero bloqueado".
 * Cada caso aqui corresponde a um jeito conhecido de queimar o numero.
 */

beforeEach(() => zerarRitmo());

describe("ritmo", () => {
  it("deixa a primeira mensagem sair na hora", () => {
    expect(podeEnviar().pode).toBe(true);
  });

  it("segura a segunda mensagem: rajada e o que mais queima numero", () => {
    const t = Date.now();
    registrarEnvio(t);
    const v = podeEnviar(t + 1000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("Intervalo");
  });

  it("libera depois do intervalo maximo", () => {
    const t = Date.now();
    registrarEnvio(t);
    // 70s e o teto da faixa sorteada
    expect(podeEnviar(t + 71_000).pode).toBe(true);
  });

  it("respeita o teto por hora", () => {
    const t = Date.now();
    for (let i = 0; i < 30; i += 1) registrarEnvio(t - 60_000 * i);
    const v = podeEnviar(t + 80_000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("por hora");
  });

  it("para por uma hora depois de 3 falhas seguidas", () => {
    const t = Date.now();
    registrarFalha(t);
    registrarFalha(t);
    expect(podeEnviar(t + 100_000).pode).toBe(true); // 2 falhas ainda passa
    registrarFalha(t);
    const v = podeEnviar(t + 100_000);
    expect(v.pode).toBe(false);
    if (!v.pode) expect(v.motivo).toContain("falhas seguidas");
  });

  it("um envio bem-sucedido zera as falhas", () => {
    const t = Date.now();
    registrarFalha(t);
    registrarFalha(t);
    registrarEnvio(t);
    expect(estadoDoRitmo(t).falhas_seguidas).toBe(0);
  });

  it("conta o que saiu, para a tela poder mostrar", () => {
    const t = Date.now();
    registrarEnvio(t - 1000);
    registrarEnvio(t - 2000);
    const e = estadoDoRitmo(t);
    expect(e.na_hora).toBe(2);
    expect(e.no_dia).toBe(2);
  });
});

describe("spintax", () => {
  it("escolhe uma das opcoes", () => {
    expect(girar("{Oi|Olá|Bom dia}, tudo bem?", () => 0)).toBe("Oi, tudo bem?");
    expect(girar("{Oi|Olá|Bom dia}, tudo bem?", () => 0.99)).toBe("Bom dia, tudo bem?");
  });

  it("resolve spintax aninhado", () => {
    expect(girar("{Oi|{Olá|Opa}}!", () => 0.99)).toBe("Opa!");
  });

  it("deixa em paz chave que nao e spintax", () => {
    expect(girar("use {nome} aqui")).toBe("use {nome} aqui");
  });

  it("RECUSA numero dentro de spintax: preco sorteado seria desastre", () => {
    const problemas = conferirSpintax("Sai por R$ {100|200}");
    expect(problemas.length).toBeGreaterThan(0);
    expect(problemas[0]).toContain("número");
  });

  it("recusa opcao vazia e chave desbalanceada", () => {
    expect(conferirSpintax("{Oi|}").length).toBeGreaterThan(0);
    expect(conferirSpintax("{Oi|Olá").some((p) => p.includes("desbalanceadas"))).toBe(true);
  });

  it("aceita variacao normal de saudacao", () => {
    expect(conferirSpintax("{Oi|Olá|Bom dia}! Como posso ajudar?")).toEqual([]);
  });
});

describe("digitando", () => {
  it("cresce com o texto, dentro do piso e do teto", () => {
    expect(tempoDigitando("oi", () => 0.5)).toBeGreaterThanOrEqual(1_800);
    expect(tempoDigitando("x".repeat(1000), () => 0.5)).toBeLessThanOrEqual(9_000);
    expect(tempoDigitando("x".repeat(100), () => 0.5)).toBeGreaterThan(tempoDigitando("oi", () => 0.5));
  });

  it("varia: tempo cravado e padrao facil de detectar", () => {
    const curto = tempoDigitando("x".repeat(100), () => 0);
    const longo = tempoDigitando("x".repeat(100), () => 1);
    expect(longo).toBeGreaterThan(curto);
  });
});

describe("endereco do WhatsApp", () => {
  it("monta o jid a partir do telefone", () => {
    expect(jidDe("5592991234567")).toBe("5592991234567@s.whatsapp.net");
    expect(jidDe("(92) 99123-4567 ")).toBe("92991234567@s.whatsapp.net");
  });

  it("NAO adivinha pais: isso ja mandou mensagem para a pessoa errada", () => {
    // 11 digitos sem DDI continuam 11 digitos; quem poe o 55 e o CRM
    expect(jidDe("92991234567")).toBe("92991234567@s.whatsapp.net");
  });

  it("recusa numero curto ou longo demais", () => {
    expect(() => jidDe("123")).toThrow(/inválido/i);
    expect(() => jidDe("1".repeat(20))).toThrow(/inválido/i);
  });
});
