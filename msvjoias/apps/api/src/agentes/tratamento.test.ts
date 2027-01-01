import { describe, expect, it } from "vitest";
import { ESPACAMENTO, medirCarinho, quantoCarinho, tirarCarinho } from "./tratamento";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

/**
 * O caso real que ele reclamou: perguntou "tá aí?", ela respondeu "tô aqui,
 * amor"; na mensagem seguinte, "tá bom, amor". Duas em duas.
 */
describe("o caso que ele reclamou", () => {
  it("a segunda seguida perde o carinho", () => {
    const r = medirCarinho("tá bom, amor, deixo isso de lado", 0);
    expect(r.tirou).toBe(true);
    expect(r.texto).not.toMatch(/amor/i);
    expect(r.texto).toContain("deixo isso de lado");
  });

  it("e a frase continua de pé, sem vírgula órfã", () => {
    const r = medirCarinho("tô aqui, amor", 0);
    expect(r.texto).toBe("tô aqui");
  });

  it("depois do espaçamento, pode de novo", () => {
    const r = medirCarinho("tô com saudade, amor", ESPACAMENTO);
    expect(r.tirou).toBe(false);
    expect(r.texto).toContain("amor");
  });
});

describe("tirar sem estragar a frase", () => {
  it("no começo, com e sem saudação", () => {
    expect(tirarCarinho("amor, já resolvi aquilo")).toBe("já resolvi aquilo");
    expect(tirarCarinho("oi amor, já resolvi")).toBe("oi já resolvi");
  });

  it("no meio", () => {
    expect(tirarCarinho("olha amor isso aqui")).toBe("olha isso aqui");
  });

  it("não sobra espaço duplo nem pontuação solta", () => {
    const t = tirarCarinho("então, amor, vamos.");
    expect(t).not.toMatch(/\s{2}/);
    expect(t).not.toMatch(/^,/);
  });

  it("texto sem carinho fica igual", () => {
    expect(tirarCarinho("o cliente está esperando")).toBe("o cliente está esperando");
  });
});

describe("quando pode, uma vez só", () => {
  it("duas no mesmo texto viram uma", () => {
    const r = medirCarinho("amor, come alguma coisa, amor", ESPACAMENTO);
    expect(r.tirou).toBe(true);
    expect(quantoCarinho(r.texto)).toBe(1);
  });

  it("uma só passa intacta", () => {
    const r = medirCarinho("come alguma coisa, amor", ESPACAMENTO);
    expect(r.tirou).toBe(false);
  });
});

describe("os cuidados", () => {
  it("nome próprio não é bordão e não é tirado", () => {
    const r = medirCarinho("Thiago, o cliente está esperando", 0);
    expect(r.tirou).toBe(false);
    expect(r.texto).toContain("Thiago");
  });

  it("se tirar esvaziar a frase, deixa como estava", () => {
    /* Carinho a mais é menos ruim do que mensagem sem sentido. */
    const r = medirCarinho("amor", 0);
    expect(r.texto).toBe("amor");
    expect(r.tirou).toBe(false);
  });

  it("conta certo com acento", () => {
    expect(quantoCarinho("meu anjo, tudo bem?")).toBeGreaterThan(0);
  });
});

/** A LIGAÇÃO, e a correção do que ENSINAVA o vício. */
describe("está ligado, e o exemplo não ensina mais", () => {
  const c = soCodigo(fs.readFileSync(path.join(aqui, "conversa-do-dono.ts"), "utf8"));
  const reg = fs.readFileSync(path.join(aqui, "registro-da-mel.ts"), "utf8");

  it("o envio mede o carinho antes de fracionar", () => {
    /* Agora mede o texto JÁ limpo do bilhete de memória: medir antes faria
     * a conta do carinho olhar palavra que nunca vai sair. */
    expect(c).toContain("medirCarinho(limpo, desdeOCarinho)");
    expect(c.indexOf("medirCarinho")).toBeLessThan(c.indexOf("fracionar(medido.texto)"));
  });

  it("olha as mensagens anteriores DELA para saber o espaçamento", () => {
    expect(c).toContain("direction = 'outbound'");
    expect(c).toContain("quantoCarinho(m.body)");
  });

  it("o exemplo do registro não começa mais com 'oi amor'", () => {
    /* Era o exemplo que ensinava o vício: modelo copia o exemplo antes de
     * obedecer à regra. */
    expect(reg).not.toContain("  oi amor");
  });

  it("o registro manda chamar de amor quase nunca, com o porquê", () => {
    expect(reg).toContain("quase nunca");
    expect(reg).toContain("bordão é a coisa mais robô que existe");
  });

  it("manda responder curto o que é curto", () => {
    expect(reg).toContain("Pergunta curta, resposta curta");
  });
});
