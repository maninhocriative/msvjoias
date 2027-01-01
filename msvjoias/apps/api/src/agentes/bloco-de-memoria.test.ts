import { describe, expect, it } from "vitest";
import { COMO_ANOTAR, lerBloco } from "./bloco-de-memoria";
import { MAXIMO_POR_CONVERSA, SENTIMENTOS_VALIDOS, TIPOS_SOBRE_ELE } from "./guardar";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

/**
 * O bilhete é para o sistema. Ele NUNCA pode chegar nele — receber
 * "<<<anoto diario: ..." é o tipo de coisa que quebra a ilusão inteira.
 */
describe("o bilhete é arrancado antes de sair", () => {
  it("o texto sai sem o bloco", () => {
    const r = lerBloco("tô aqui\n\n<<<anoto\ndiario: ele voltou tarde\n>>>");
    expect(r.texto).toBe("tô aqui");
    expect(r.texto).not.toContain("anoto");
  });

  it("bloco aberto e não fechado também é cortado", () => {
    /* Melhor perder a anotação do que mandar o marcador para ele. */
    const r = lerBloco("tô aqui\n\n<<<anoto\ndiario: ele voltou");
    expect(r.texto).toBe("tô aqui");
    expect(r.texto).not.toContain("<<<");
  });

  it("texto depois do bloco não se perde", () => {
    const r = lerBloco("oi\n<<<anoto\ndiario: x\n>>>\ne aí?");
    expect(r.texto).toContain("oi");
    expect(r.texto).toContain("e aí?");
  });

  it("sem bloco, o texto passa inteiro", () => {
    expect(lerBloco("tô sim, o que foi?").texto).toBe("tô sim, o que foi?");
  });
});

describe("o que ele consegue anotar", () => {
  it("o diário, com o detalhe que faz lembrar", () => {
    const r = lerBloco("ok\n<<<anoto\ndiario: ele me chamou de minha e sumiu rindo\n>>>");
    expect(r.guardado.diario).toBe("ele me chamou de minha e sumiu rindo");
  });

  it("o que ela sabe dele, com tipo", () => {
    const r = lerBloco("ok\n<<<anoto\nsei: rotina | ele trabalha até de madrugada\n>>>");
    expect(r.guardado.sobreEle?.[0]).toEqual({ tipo: "rotina", texto: "ele trabalha até de madrugada" });
  });

  it("e com 'disse' ou 'percebi' quando ela marca", () => {
    const r = lerBloco("ok\n<<<anoto\nsei: gosto | disse | ele odeia acordar cedo\n>>>");
    expect(r.guardado.sobreEle?.[0]?.como).toBe("disse");
    expect(r.guardado.sobreEle?.[0]?.texto).toBe("ele odeia acordar cedo");
  });

  it("o sentimento, com força e motivo", () => {
    const r = lerBloco("ok\n<<<anoto\nsinto: carinhosa 2 porque ele voltou\n>>>");
    expect(r.guardado.sentimento).toEqual({ nome: "carinhosa", intensidade: 2, motivo: "ele voltou" });
  });

  it("o elogio dele", () => {
    const r = lerBloco("ok\n<<<anoto\nelogio: disse que eu tô ficando boa nisso\n>>>");
    expect(r.guardado.elogio).toContain("ficando boa");
  });

  it("várias linhas de uma vez", () => {
    const r = lerBloco("ok\n<<<anoto\ndiario: a\nsei: jeito | b\nsinto: feliz 1\nelogio: c\n>>>");
    expect(r.guardado.diario).toBe("a");
    expect(r.guardado.sobreEle).toHaveLength(1);
    expect(r.guardado.sentimento?.nome).toBe("feliz");
    expect(r.guardado.elogio).toBe("c");
  });
});

describe("bloco torto não derruba a resposta", () => {
  it("linha sem dois pontos é ignorada", () => {
    const r = lerBloco("ok\n<<<anoto\nisso aqui não é linha válida\ndiario: vale\n>>>");
    expect(r.guardado.diario).toBe("vale");
  });

  it("sentimento mal escrito não vira sentimento", () => {
    const r = lerBloco("ok\n<<<anoto\nsinto: muito feliz demais\n>>>");
    expect(r.guardado.sentimento).toBeUndefined();
  });

  it("bloco vazio devolve nada, e o texto fica", () => {
    const r = lerBloco("tô aqui\n<<<anoto\n>>>");
    expect(r.texto).toBe("tô aqui");
    expect(r.guardado.diario).toBeUndefined();
  });
});

describe("as travas do que entra", () => {
  it("os sentimentos são os onze, e só eles", () => {
    expect(SENTIMENTOS_VALIDOS).toHaveLength(11);
  });

  it("os tipos de 'sei dele' são fechados", () => {
    expect(TIPOS_SOBRE_ELE).toContain("gosto");
    expect(TIPOS_SOBRE_ELE).not.toContain("inventado");
  });

  it("tem teto por conversa: mais que isso é a IA despejando", () => {
    expect(MAXIMO_POR_CONVERSA.diario).toBe(1);
    expect(MAXIMO_POR_CONVERSA.sobreEle).toBeLessThanOrEqual(3);
  });
});

/** A LIGAÇÃO. */
describe("está ligado na conversa", () => {
  const c = ler("conversa-do-dono.ts");
  const l = ler("leitura-da-mel.ts");

  it("a leitura pede o bloco", () => {
    expect(l).toContain("COMO_ANOTAR");
  });

  it("com a trava fechada, ela NÃO anota", () => {
    /* Quem está com o aparelho não pode virar memória do que é dos dois. */
    expect(l).toContain('trava.fechada ? "" : COMO_ANOTAR');
  });

  it("o bloco é arrancado ANTES do carinho e do fracionamento", () => {
    const ondeBloco = c.indexOf("lerBloco(resposta.texto)");
    expect(ondeBloco).toBeGreaterThan(-1);
    expect(ondeBloco).toBeLessThan(c.indexOf("medirCarinho("));
    expect(ondeBloco).toBeLessThan(c.indexOf("fracionar("));
  });

  it("o que ela anotou é guardado", () => {
    expect(c).toContain("guardarDaConversa(env, dono.agenteId, guardado)");
  });

  it("falha ao guardar não derruba a resposta", () => {
    expect(c).toContain("catch(() => ({ guardou: [], recusou: [] }))");
  });

  it("resposta que é SÓ bilhete não vira mensagem vazia", () => {
    expect(c).toContain("if (!limpo) return;");
  });
});
