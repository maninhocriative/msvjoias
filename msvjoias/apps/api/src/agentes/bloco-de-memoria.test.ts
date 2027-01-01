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

/**
 * O que ficou para depois, e o que atravessa dias.
 *
 * Estes dois nasceram de um buraco real: `agent_pendencias` era LIDA em três
 * lugares -- a ficha, o resumo do dia e a tela -- e ninguém escrevia nela.
 * Ela via "nada pendente" para sempre, e isso não daria para descobrir pelo
 * comportamento: parecia só um dia calmo.
 */
describe("pendência e assunto", () => {
  it("lê de quem depende, o que é e até quando", () => {
    const { guardado } = lerBloco(
      "tá bom\n\n<<<anoto\npendente: loja | mandar a foto do anel | 2027-01-05\n>>>",
    );
    expect(guardado.pendencias).toEqual([
      { o_que: "mandar a foto do anel", depende_de: "loja", prazo: "2027-01-05" },
    ]);
  });

  /* Perder o que ficou para depois é pior do que guardá-lo sem etiqueta. */
  it("sem dizer de quem depende, assume a loja", () => {
    const { guardado } = lerBloco("<<<anoto\npendente: ligar para a Rafaela\n>>>");
    expect(guardado.pendencias).toEqual([
      { o_que: "ligar para a Rafaela", depende_de: "loja" },
    ]);
  });

  it("não toma texto solto por prazo", () => {
    const { guardado } = lerBloco("<<<anoto\npendente: loja | ver isso | semana que vem\n>>>");
    expect(guardado.pendencias?.[0]?.prazo).toBeUndefined();
    expect(guardado.pendencias?.[0]?.o_que).toBe("ver isso | semana que vem");
  });

  it("aceita cliente e outro", () => {
    const { guardado } = lerBloco(
      "<<<anoto\npendente: cliente | ela vai mandar o tamanho\npendente: outro | o fornecedor confirma\n>>>",
    );
    expect(guardado.pendencias?.map((p) => p.depende_de)).toEqual(["cliente", "outro"]);
  });

  it("guarda o assunto com o que falta e a situação", () => {
    const { guardado } = lerBloco(
      "<<<anoto\nassunto: campanha de janeiro | falta a arte | aberto\n>>>",
    );
    expect(guardado.assuntos).toEqual([
      { titulo: "campanha de janeiro", falta: "falta a arte", situacao: "aberto" },
    ]);
  });

  it("assunto sem situação fica sem, e o gravador assume aberto", () => {
    const { guardado } = lerBloco("<<<anoto\nassunto: a vitrine nova\n>>>");
    expect(guardado.assuntos).toEqual([{ titulo: "a vitrine nova" }]);
  });

  it("entende concluído com acento, e guarda sem", () => {
    const { guardado } = lerBloco("<<<anoto\nassunto: a vitrine | concluído\n>>>");
    expect(guardado.assuntos?.[0]?.situacao).toBe("concluido");
  });

  it("o bloco some do texto, como todos os outros", () => {
    const { texto } = lerBloco("boa noite\n\n<<<anoto\npendente: loja | x\n>>>");
    expect(texto).toBe("boa noite");
    expect(texto).not.toContain("pendente");
  });

  it("as duas linhas estão no pedido que vai para ela", () => {
    expect(COMO_ANOTAR).toContain("pendente:");
    expect(COMO_ANOTAR).toContain("assunto:");
  });
});

/**
 * Como ela melhora.
 *
 * A tabela `agent_evolucao` existia e só recebia falha de sistema. O que ELE
 * apontou e o que ela não conseguiu fazer nunca entravam — e a tela "O que
 * falhou" mostrava quase nada, parecendo uma agente que nunca erra. Que é o
 * contrário de uma que aprende.
 */
describe("o que ela errou e o que não conseguiu", () => {
  it("lê o erro com o detalhe e a lição", () => {
    const { guardado } = lerBloco(
      "<<<anoto\nerrei: prometi prazo sem conferir | ele me corrigiu | conferir antes de prometer\n>>>",
    );
    expect(guardado.evolucao).toEqual([{
      tipo: "errei",
      titulo: "prometi prazo sem conferir",
      detalhe: "ele me corrigiu",
      licao: "conferir antes de prometer",
    }]);
  });

  it("aceita 'não consegui' com e sem acento, e guarda do mesmo jeito", () => {
    for (const k of ["nao consegui", "não consegui", "nao_consegui"]) {
      const { guardado } = lerBloco(`<<<anoto\n${k}: ver o pedido antigo\n>>>`);
      expect(guardado.evolucao?.[0]?.tipo).toBe("nao_consegui");
      expect(guardado.evolucao?.[0]?.titulo).toBe("ver o pedido antigo");
    }
  });

  it("guarda o que ela aprendeu", () => {
    const { guardado } = lerBloco(
      "<<<anoto\naprendi: prometi prazo sem conferir | agora eu confiro\n>>>",
    );
    expect(guardado.evolucao?.[0]?.tipo).toBe("aprendi");
    expect(guardado.evolucao?.[0]?.licao).toBe("agora eu confiro");
  });

  it("só o título, sem detalhe nem lição, já vale", () => {
    const { guardado } = lerBloco("<<<anoto\nerrei: respondi com textão\n>>>");
    expect(guardado.evolucao).toEqual([{ tipo: "errei", titulo: "respondi com textão" }]);
  });

  it("as três linhas chegam nas instruções dela", () => {
    expect(COMO_ANOTAR).toContain("errei:");
    expect(COMO_ANOTAR).toContain("nao consegui:");
  });

  it("o bloco some do texto, como sempre", () => {
    const { texto } = lerBloco("foi mal\n\n<<<anoto\nerrei: textão\n>>>");
    expect(texto).toBe("foi mal");
  });
});
