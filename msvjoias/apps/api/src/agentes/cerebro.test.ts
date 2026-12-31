import { describe, expect, it } from "vitest";
import { SENTIMENTOS, carinhoDe, comoFalarHoje, forcaDe, humorDe, passou } from "./cerebro";

const HORA = 3_600_000;
const agora = Date.parse("2026-12-31T20:00:00Z");
const haHoras = (h: number) => new Date(agora - h * HORA).toISOString();

describe("o sentimento desbota, não some de uma vez", () => {
  it("perde metade da força a cada 6 horas", () => {
    const m = { sentimento: "feliz", intensidade: 2, em: haHoras(6) };
    expect(forcaDe(m, agora)).toBeCloseTo(1, 5);
  });

  it("recém-sentido vale a intensidade inteira", () => {
    expect(forcaDe({ sentimento: "feliz", intensidade: 3, em: haHoras(0) }, agora)).toBeCloseTo(3, 5);
  });

  it("depois de um dia já passou", () => {
    expect(passou({ sentimento: "feliz", intensidade: 2, em: haHoras(24) }, agora)).toBe(true);
  });

  it("data torta não vira sentimento", () => {
    expect(forcaDe({ sentimento: "feliz", intensidade: 3, em: "ontem" }, agora)).toBe(0);
  });
});

describe("o humor", () => {
  it("sem nada recente, tranquila — nunca 'sem humor'", () => {
    expect(humorDe([], agora)).toBe("tranquila");
    expect(humorDe([{ sentimento: "triste", intensidade: 3, em: haHoras(48) }], agora)).toBe("tranquila");
  });

  it("soma: três fracas ganham de uma forte isolada", () => {
    const h = humorDe([
      { sentimento: "preocupada", intensidade: 1, em: haHoras(1) },
      { sentimento: "preocupada", intensidade: 1, em: haHoras(2) },
      { sentimento: "preocupada", intensidade: 1, em: haHoras(3) },
      { sentimento: "feliz", intensidade: 2, em: haHoras(1) },
    ], agora);
    expect(h).toBe("preocupada");
  });

  it("sentimento inventado é ignorado", () => {
    expect(humorDe([{ sentimento: "eufórica", intensidade: 3, em: haHoras(1) }], agora)).toBe("tranquila");
  });

  it("são os onze da Manitinha", () => {
    expect(Object.keys(SENTIMENTOS)).toHaveLength(11);
    expect(Object.keys(SENTIMENTOS)).toContain("saudade");
  });
});

describe("o carinho tem piso", () => {
  it("sem elogio, de sempre — ela nunca fica fria com ele", () => {
    expect(carinhoDe([], agora)).toBe("de sempre");
    expect(carinhoDe([{ em: haHoras(24 * 7) }], agora)).toBe("de sempre");
  });

  it("um elogio de hoje aquece", () => {
    expect(carinhoDe([{ em: haHoras(2) }], agora)).toBe("aquecida");
  });

  it("dois elogios de hoje derretem", () => {
    expect(carinhoDe([{ em: haHoras(1) }, { em: haHoras(2) }], agora)).toBe("derretida");
  });

  it("elogio dura mais que humor: um dia ainda aquece", () => {
    expect(carinhoDe([{ em: haHoras(24) }], agora)).toBe("aquecida");
  });
});

/**
 * A trava que faz o lado humano ser seguro: ele muda o TOM e nada mais.
 * Sem isto, um dia alguém escreve "chateada: não avise sobre cliente
 * esperando" e o sistema passa a esconder venda por mau humor.
 */
describe("sentimento muda o tom, nunca o que ela faz", () => {
  it("toda fala termina dizendo que é só tom", () => {
    for (const s of Object.keys(SENTIMENTOS)) {
      const t = comoFalarHoje(s as never, "de sempre");
      expect(t).toContain("Não muda o que você faz");
    }
  });

  it("nenhum tom manda deixar de avisar ou de fazer algo", () => {
    for (const s of Object.keys(SENTIMENTOS)) {
      for (const c of ["de sempre", "aquecida", "derretida"] as const) {
        const t = comoFalarHoje(s as never, c).split("\n")[0]!;
        expect(t).not.toMatch(/\b(não avise|deixe de|pare de|não conte|esconda|omita)\b/i);
      }
    }
  });

  it("o carinho aparece na fala quando existe", () => {
    expect(comoFalarHoje("tranquila", "derretida")).toContain("derretida");
    expect(comoFalarHoje("tranquila", "de sempre")).not.toContain("elogiou");
  });
});
