import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

/**
 * A ordem das travas importa mais do que a existência delas. Conferir o teto
 * DEPOIS de chamar a OpenAI não impede gasto nenhum.
 */
describe("as travas antes de pensar, na ordem certa", () => {
  const p = ler("pensar.ts");

  it("desligada nem começa", () => {
    expect(p).toContain("if (!agente.ia_ligada)");
  });

  it("agente de atendimento nunca pensa sozinha", () => {
    expect(p).toContain("podeTerCerebro(agente)");
  });

  it("o teto é conferido ANTES da chamada", () => {
    const ondeTeto = p.indexOf("dentroDoTeto(");
    const ondeChamada = p.indexOf("api.openai.com");
    expect(ondeTeto).toBeGreaterThan(-1);
    expect(ondeChamada).toBeGreaterThan(-1);
    expect(ondeTeto).toBeLessThan(ondeChamada);
  });

  it("a permissão vem antes do teto, e o teto antes da chave", () => {
    expect(p.indexOf("podeTerCerebro")).toBeLessThan(p.indexOf("dentroDoTeto("));
    expect(p.indexOf("dentroDoTeto(")).toBeLessThan(p.indexOf("decifrar("));
  });
});

describe("o medidor não mente", () => {
  const p = ler("pensar.ts");

  it("anota o uso mesmo quando a chamada falha", () => {
    /* Gasto de chamada que morreu no meio continua sendo gasto. */
    const depois = p.slice(p.indexOf("const uso ="));
    const ondeAnota = depois.indexOf("anotarUso(env");
    const ondeDesiste = depois.indexOf("if (!resposta.ok)");
    expect(ondeAnota).toBeGreaterThan(-1);
    expect(ondeAnota).toBeLessThan(ondeDesiste);
  });

  it("falha de rede também vira linha no medidor", () => {
    expect(p).toContain("rede:");
  });
});

describe("os erros dizem o que fazer", () => {
  const p = ler("pensar.ts");

  it("chave recusada manda gerar outra", () => {
    expect(p).toContain("Gere outra e ponha no card dela");
  });

  it("sem crédito diz que é crédito, e não um número", () => {
    expect(p).toContain("Acabou o crédito da OpenAI");
  });

  it("modelo bloqueado diz qual modelo e onde trocar", () => {
    expect(p).toContain("não está liberado nesse projeto");
    expect(p).toContain("Escolha outro no card dela");
  });
});

/** A LIGAÇÃO: sem isto o cérebro existe e nunca é chamado. */
describe("o cérebro está ligado na conversa dela com ele", () => {
  const c = ler("conversa-do-dono.ts");

  it("ela pensa antes de cair nos comandos", () => {
    expect(c).toContain("pensar(env, comCerebro");
    expect(c.indexOf("pensar(env, comCerebro")).toBeLessThan(c.indexOf("responderComando(env, ultima"));
  });

  it("os comandos ficam como rede quando a IA falha", () => {
    /* Agente que emudece quando a IA cai parece quebrada, e aí ninguém
     * confia nela de novo. */
    expect(c).toContain("if (!resposta) resposta = await responderComando(env, ultima.texto!)");
  });

  it("o registro é conferido DEPOIS de a IA escrever", () => {
    expect(c).toContain("conferirRegistro(pensou.texto)");
  });

  it("passou do ponto, ela reescreve em vez de mandar assim mesmo", () => {
    expect(c).toContain("ATENÇÃO: ${dentro.motivo}");
  });

  it("falha que ele resolve chega até ele, em vez de silêncio", () => {
    expect(c).toContain("não consegui pensar agora");
  });
});

describe("a leitura vem montada pelo servidor", () => {
  const l = ler("leitura-da-mel.ts");

  it("diz como está a loja, em vez de deixar ela deduzir", () => {
    expect(l).toContain("Como está a loja agora");
    expect(l).toContain("Não invente urgência que não existe");
  });

  it("leva o humor e o carinho do dia", () => {
    expect(l).toContain("comoFalarHoje(humor, carinho)");
  });

  it("leva o diário e avisa que ele não sai", () => {
    expect(l).toContain("Nunca em texto para outra pessoa");
  });

  it("manda dizer que não sabe, em vez de completar de cabeça", () => {
    expect(l).toContain("não complete de cabeça");
  });
});
