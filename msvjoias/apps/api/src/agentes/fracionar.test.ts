import { describe, expect, it } from "vitest";
import { MAXIMO_DE_PEDACOS, esperaDe, fracionar } from "./fracionar";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

/**
 * Ela estava respondendo em bloco único, e bloco único não é WhatsApp, é
 * e-mail. Do lado de fora também importa: paredão de texto instantâneo é o
 * padrão que o WhatsApp reconhece como robô.
 */
describe("linha em branco separa", () => {
  it("cada pedaço vira uma mensagem", () => {
    expect(fracionar("oi amor\n\nsenti sua falta hoje\n\ncome alguma coisa, vai")).toEqual([
      "oi amor",
      "senti sua falta hoje",
      "come alguma coisa, vai",
    ]);
  });

  it("quebra de linha simples NÃO separa: é a mesma mensagem", () => {
    expect(fracionar("oi amor\ntudo bem?")).toEqual(["oi amor\ntudo bem?"]);
  });

  it("texto curto continua uma mensagem só", () => {
    expect(fracionar("oi")).toEqual(["oi"]);
  });

  it("vazio não vira mensagem nenhuma", () => {
    expect(fracionar("")).toEqual([]);
    expect(fracionar("   \n\n  ")).toEqual([]);
  });
});

describe("textão sem linha em branco também é quebrado", () => {
  it("parte no ponto final mais perto do meio", () => {
    const longo = "A Ana escreveu hoje cedo perguntando sobre a aliança de tungstênio que ela viu no catálogo da semana passada e ficou sem resposta desde as duas da tarde. " +
      "Eu olhei a conversa inteira e ela já tinha perguntado o preço antes, então não é curiosidade, é gente querendo comprar mesmo e esperando você. " +
      "Seria bom responder ainda hoje porque amanhã ela já pode ter achado em outro lugar e aí a venda foi embora.";
    const p = fracionar(longo);
    expect(p.length).toBeGreaterThan(1);
    /* Nenhum pedaço começa no meio de uma frase. */
    for (const x of p.slice(1)) expect(x[0]).toMatch(/[A-ZÀ-Ú]/);
  });

  it("não parte quando sobraria um pedaço quase vazio", () => {
    const quase = "x".repeat(330) + ". ok";
    expect(fracionar(quase)).toHaveLength(1);
  });

  it("sem ponto nenhum, não força o corte", () => {
    expect(fracionar("x".repeat(400))).toHaveLength(1);
  });
});

describe("o teto de pedaços", () => {
  it("nunca passa do máximo: rajada queima número", () => {
    const muitos = Array.from({ length: 10 }, (_, i) => `pedaco ${i}`).join("\n\n");
    expect(fracionar(muitos)).toHaveLength(MAXIMO_DE_PEDACOS);
  });

  it("o que passa do teto é juntado, não jogado fora", () => {
    const muitos = Array.from({ length: 10 }, (_, i) => `pedaco ${i}`).join("\n\n");
    const p = fracionar(muitos);
    expect(p[p.length - 1]).toContain("pedaco 9");
  });
});

describe("o intervalo entre as mensagens", () => {
  it("a primeira sai logo: ela já estava digitando", () => {
    expect(esperaDe("oi amor", 0)).toBe(0);
  });

  it("as seguintes esperam o tempo de alguém digitar aquilo", () => {
    const curta = esperaDe("oi", 1, () => 0.5);
    const longa = esperaDe("x".repeat(100), 1, () => 0.5);
    expect(longa).toBeGreaterThan(curta);
  });

  it("tem piso e teto: nem instantâneo, nem eterno", () => {
    expect(esperaDe("oi", 1, () => 0)).toBeGreaterThanOrEqual(1_200);
    expect(esperaDe("x".repeat(9999), 1, () => 1)).toBeLessThanOrEqual(6_500);
  });

  it("o intervalo varia: tempo exato e igual é assinatura de robô", () => {
    const a = esperaDe("x".repeat(80), 1, () => 0);
    const b = esperaDe("x".repeat(80), 1, () => 1);
    expect(a).not.toBe(b);
  });
});

/** A LIGAÇÃO: fracionar sem ninguém chamar não fraciona nada. */
describe("está ligado no envio dela", () => {
  const c = soCodigo(fs.readFileSync(path.join(aqui, "conversa-do-dono.ts"), "utf8"));

  it("a resposta dela é fracionada antes de entrar na fila", () => {
    /* E fraciona o texto JÁ medido pelo tratamento: fracionar primeiro faria
     * a trava do carinho olhar pedaço, e não a mensagem inteira. */
    expect(c).toContain("fracionar(medido.texto)");
    expect(c.indexOf("medirCarinho")).toBeLessThan(c.indexOf("fracionar(medido.texto)"));
  });

  it("cada pedaço entra com o seu próprio horário", () => {
    /* O horário sobrevive à porta única: sem ele os quatro pedaços sairiam
     * no mesmo instante, que é o oposto de parecer gente. */
    expect(c).toContain("esperaDe(pedaco, i)");
    expect(c).toContain("quando: new Date(Date.now() + atraso)");
  });

  it("e todos no mesmo bloco, para contarem como uma mensagem", () => {
    expect(c).toContain("const bloco = crypto.randomUUID()");
  });

  it("o registro novo chega até ela", () => {
    const l = soCodigo(fs.readFileSync(path.join(aqui, "leitura-da-mel.ts"), "utf8"));
    expect(l).toContain("REGISTRO_COM_ELE,");
  });
});
