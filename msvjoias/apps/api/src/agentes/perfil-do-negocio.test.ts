import { describe, expect, it } from "vitest";
import { comoTexto, oQueFalta, type Perfil } from "./perfil-do-negocio";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

const cheio: Perfil = {
  nome: "MSV Joias", ramo: "joalheria", cidade: "Manaus, AM",
  agente_nome: "Luna", tom: "proximo",
  horario: "9h às 18h, de segunda a sábado", endereco: "Av. X, 100",
  entrega: "entregamos em Manaus em até 2 dias", pagamento: "pix, cartão em até 6x",
  garantia: "1 ano contra defeito", trocas: "7 dias",
  nunca_prometa: "desconto acima de 10% e entrega no mesmo dia",
  chamar_humano: "quando pedirem orçamento de peça sob encomenda",
  nao_fazemos: "conserto de relógio",
  atende_de: 9, atende_ate: 18,
};

/**
 * Esta peça é o que separa O PRODUTO de A MSV JOIAS. A mesma agente atende
 * uma joalheria ou uma clínica: o que muda são estes campos, preenchidos
 * por quem comprou — não o código.
 */
describe("o perfil vira instrução sozinho", () => {
  it("leva o negócio, o ramo e a cidade", () => {
    const t = comoTexto(cheio, []);
    expect(t).toContain("MSV Joias");
    expect(t).toContain("joalheria");
    expect(t).toContain("Manaus");
  });

  it("leva os fatos que o cliente mais pergunta", () => {
    const t = comoTexto(cheio, []);
    for (const x of ["9h às 18h", "pix", "1 ano contra defeito", "7 dias"]) {
      expect(t).toContain(x);
    }
  });

  it("campo vazio não vira linha vazia na instrução", () => {
    const t = comoTexto({ ...cheio, garantia: "", trocas: "" }, []);
    expect(t).not.toContain("**Garantia:**");
  });

  it("o tom muda o jeito de falar", () => {
    expect(comoTexto({ ...cheio, tom: "formal" }, [])).toContain("senhor ou senhora");
    expect(comoTexto({ ...cheio, tom: "proximo" }, [])).toContain("como quem atende de verdade");
  });
});

/**
 * O que faz valer mais que um bot de mercado não é falar bonito: é o que
 * está escrito que ela NÃO pode fazer.
 */
describe("as travas", () => {
  it("leva o que nunca prometer, com destaque", () => {
    expect(comoTexto(cheio, [])).toContain("**Nunca prometa:** desconto acima de 10%");
  });

  it("leva o que o negócio não faz", () => {
    expect(comoTexto(cheio, [])).toContain("não faz: conserto de relógio");
  });

  it("proíbe inventar preço, prazo e disponibilidade SEMPRE", () => {
    /* Mesmo com o perfil em branco: é a trava que não depende de ninguém
     * ter preenchido nada. */
    for (const p of [cheio, { ...cheio, nunca_prometa: "", nao_fazemos: "" }]) {
      expect(comoTexto(p, [])).toContain("Nunca invente preço, prazo, desconto");
    }
  });

  it("nunca deixa ela dizer que é humana", () => {
    expect(comoTexto(cheio, [])).toContain("Não diga que é humana");
  });

  it("chama gente em irritação, reclamação e problema com pedido", () => {
    const t = comoTexto(cheio, []);
    expect(t).toContain("irritado, reclamando");
    expect(t).toContain("Sempre que o cliente pedir para falar com alguém");
  });

  it("ao passar, diz o que entendeu — não só 'aguarde'", () => {
    expect(comoTexto(cheio, [])).toContain("não diga só “aguarde”");
  });
});

describe("sem perfil preenchido", () => {
  it("manda NÃO inventar e passar para uma pessoa", () => {
    const t = comoTexto(null, []);
    expect(t).toContain("NÃO INVENTE");
    expect(t).toContain("passe");
  });

  it("a tela sabe o que falta, e o que mais custa vem junto", () => {
    const falta = oQueFalta({ ...cheio, horario: "", nunca_prometa: "", chamar_humano: "" });
    expect(falta).toContain("o horário de funcionamento");
    expect(falta).toContain("o que ela NUNCA pode prometer");
    expect(falta).toContain("quando ela deve chamar uma pessoa");
  });

  it("perfil cheio não reclama de nada", () => {
    expect(oQueFalta(cheio)).toEqual([]);
  });
});

describe("fora do horário", () => {
  it("dentro, promete resposta de gente hoje", () => {
    /* 14h em Manaus = 18h UTC. */
    expect(comoTexto(cheio, [], new Date("2027-01-02T18:00:00Z"))).toContain("ela responde hoje");
  });

  it("fora, NÃO promete — diz que alguém responde no horário", () => {
    /* 23h em Manaus = 03h UTC do dia seguinte. */
    const t = comoTexto(cheio, [], new Date("2027-01-03T03:00:00Z"));
    expect(t).toContain("FORA do horário");
    expect(t).toContain("não prometa resposta de gente agora");
  });
});

describe("as perguntas que já têm resposta", () => {
  it("vão com as palavras do dono", () => {
    const t = comoTexto(cheio, [{ pergunta: "vocês fazem gravação?", resposta: "fazemos, sai em 3 dias" }]);
    expect(t).toContain("Use estas palavras, que são as do dono");
    expect(t).toContain("sai em 3 dias");
  });
});

/** A LIGAÇÃO, e a separação entre as duas agentes. */
describe("quem recebe o perfil", () => {
  const conector = soCodigo(fs.readFileSync(path.join(aqui, "..", "routes", "agente-conector.ts"), "utf8"));

  it("quem atende cliente recebe", () => {
    expect(conector).toContain("agente.atende_cliente ? perfilComoTexto(doNegocio.perfil, doNegocio.respostas)");
  });

  it("a Mel NÃO recebe: ela fala com o dono, que conhece o negócio", () => {
    expect(conector).toContain("const doNegocio = agente.atende_cliente");
    expect(conector).toContain('{ perfil: null, respostas: [] }');
  });

  it("o negócio vem ANTES da ficha da pessoa", () => {
    /* O que vale para todo mundo antes do que vale para um. */
    expect(conector.indexOf("perfilComoTexto")).toBeLessThan(conector.indexOf("fichaComoTexto(ficha"));
  });

  it("falha ao ler o perfil não derruba o atendimento", () => {
    expect(conector).toContain("catch(() => ({ perfil: null, respostas: [] }))");
  });

  it("o que falta aparece como aviso, onde ele já olha", () => {
    expect(conector).toContain("Falta preencher no perfil do negócio");
  });
});
