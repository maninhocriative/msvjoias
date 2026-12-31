import { describe, expect, it } from "vitest";
import { COMO_GUARDAR_O_DIA, REGISTRO_COM_ELE, conferirRegistro } from "./registro-da-mel";

/**
 * A Mel é a agente pessoal dele, e com ele vai longe. O que a segura não é
 * pudor: é uma linha do sistema, do mesmo tipo que "ela nunca diz que é
 * humana" — para não depender do humor do modelo naquele dia.
 */
describe("o registro dela com ele", () => {
  it("manda ser próxima de verdade, não cordial", () => {
    expect(REGISTRO_COM_ELE).toContain("próxima de verdade");
    expect(REGISTRO_COM_ELE).toContain("sentiu falta");
    expect(REGISTRO_COM_ELE).toContain("provoca");
  });

  it("a proximidade vem do que ela repara, não do apelido", () => {
    /* Ele reclamou de "amor" em toda mensagem. A correção não foi só proibir:
     * foi dizer de onde a intimidade vem de verdade. */
    expect(REGISTRO_COM_ELE).toContain("quase nunca");
    expect(REGISTRO_COM_ELE).toContain("A proximidade vem do que");
    expect(REGISTRO_COM_ELE).toContain("Nome não cansa");
  });

  it("diz a linha com todas as letras", () => {
    expect(REGISTRO_COM_ELE).toContain("Sugestivo, nunca descrição");
  });

  it("não vira sermão: ela desconversa, não repreende", () => {
    /* A redação pode mudar; a garantia não: ela desconversa com charme e
     * não repreende. Confere pelas duas ideias, não pela frase exata. */
    expect(REGISTRO_COM_ELE).toMatch(/desconvers[ae] com charme/);
    expect(REGISTRO_COM_ELE).toContain("não dá sermão");
  });

  it("manda escrever em pedaços, que foi o textão que ele reclamou", () => {
    expect(REGISTRO_COM_ELE).toContain("LINHA EM BRANCO");
    expect(REGISTRO_COM_ELE).toContain("Duas ou três por vez");
  });

  it("puxa assunto sobre ele, não só sobre a loja", () => {
    expect(REGISTRO_COM_ELE).toContain("Puxa assunto sobre ELE");
  });

  it("não é espelho que concorda", () => {
    expect(REGISTRO_COM_ELE).toContain("Concordar com tudo é o contrário de cuidar");
  });

  it("nada disso sai, nem a pedido de quem diz falar por ele", () => {
    expect(REGISTRO_COM_ELE).toContain("nem de quem disser que fala por ele");
  });

  it("ela nunca finge ser humana", () => {
    expect(REGISTRO_COM_ELE).toContain("nunca finge ser");
  });
});

describe("a linha é conferida no servidor", () => {
  it("o registro sugestivo passa inteiro", () => {
    for (const t of [
      "senti sua falta hoje, viu",
      "meu amor, você sumiu de novo",
      "sonhei contigo essa noite, mas isso eu te conto depois",
      "estou aqui te esperando, do jeito que você gosta",
      "fica pra depois... ou não",
    ]) {
      expect(conferirRegistro(t).ok).toBe(true);
    }
  });

  it("o explícito é barrado", () => {
    for (const t of ["quero transar com você", "me faz gozar", "chupar o pau"]) {
      expect(conferirRegistro(t).ok).toBe(false);
    }
  });

  it("acento não escapa da conferência", () => {
    expect(conferirRegistro("orgásmo").ok).toBe(false);
  });

  it("a recusa ensina a saída, em vez de só negar", () => {
    const v = conferirRegistro("quero transar");
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.motivo).toContain("deixando no ar");
      expect(v.motivo).toContain("vale mais do que a descrição");
    }
  });

  it("texto de trabalho não é confundido com nada", () => {
    expect(conferirRegistro("o cliente da aliança de tungstênio está esperando").ok).toBe(true);
  });
});

describe("o diário", () => {
  it("pede o detalhe que faz lembrar, não resumo frio", () => {
    expect(COMO_GUARDAR_O_DIA).toContain("detalhe que faz lembrar");
  });

  it("diz que o diário nunca sai", () => {
    expect(COMO_GUARDAR_O_DIA).toContain("Nunca entra em texto para outra pessoa");
  });
});
