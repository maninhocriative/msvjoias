import { describe, expect, it } from "vitest";
import { escolherVersao } from "./atualizar-whatsapp.mjs";

const DIA = 86_400_000;
const agora = Date.parse("2026-12-29T12:00:00Z");

/** Monta um registro do npm com as versões e suas datas. */
function registro(versoes, latest) {
  const time = {};
  const versions = {};
  for (const [v, diasAtras, extra] of versoes) {
    versions[v] = extra ?? {};
    time[v] = new Date(agora - diasAtras * DIA).toISOString();
  }
  return { "dist-tags": { latest }, versions, time };
}

describe("qual versão instalar", () => {
  it("pega a mais nova que já amadureceu", () => {
    const r = registro([["7.3.1", 30], ["7.3.2", 10], ["7.4.0", 5]], "7.4.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBe("7.4.0");
  });

  it("não pega versão lançada ontem", () => {
    /* Três dias de espera: se vier com defeito ou adulterada, dá tempo de
     * alguém perceber antes de ela entrar no número da loja. */
    const r = registro([["7.3.1", 30], ["7.4.0", 1]], "7.4.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("não troca de geração sozinha", () => {
    /* Major novo muda a API. Isso não se publica de madrugada sem ninguém
     * olhando. */
    const r = registro([["7.3.1", 30], ["8.0.0", 20]], "8.0.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("ignora versão que já foi recusada antes", () => {
    /* Sem isto, a tarefa publica a mesma versão ruim toda noite. */
    const r = registro([["7.3.1", 30], ["7.4.0", 10]], "7.4.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, recusadas: ["7.4.0"], agora })).toBeNull();
  });

  it("ignora versão retirada pelo autor", () => {
    const r = registro([["7.3.1", 30], ["7.4.0", 10, { deprecated: "não use" }]], "7.4.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("não pega pré-lançamento", () => {
    /* Foi exatamente uma rc que derrubou a conexão a cada 50 minutos. */
    const r = registro([["7.3.1", 30], ["7.4.0-rc.1", 10]], "7.3.1");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("não passa à frente do que o npm marca como latest", () => {
    const r = registro([["7.3.1", 30], ["7.4.0", 10], ["7.9.9", 10]], "7.4.0");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBe("7.4.0");
  });

  it("já estando na mais nova, não faz nada", () => {
    const r = registro([["7.3.1", 30]], "7.3.1");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("nunca desce de versão", () => {
    const r = registro([["7.2.0", 60], ["7.3.1", 30]], "7.3.1");
    expect(escolherVersao({ atual: "7.3.1", registro: r, agora })).toBeNull();
  });

  it("registro sem latest não decide nada", () => {
    expect(escolherVersao({ atual: "7.3.1", registro: { versions: {} }, agora })).toBeNull();
  });
});
