import { describe, expect, it } from "vitest";
import {
  chaveTelefone, dddValido, lerGuardado, lerTelefone,
  mascaraTelefone, normalizarTelefone, paisDoTelefone,
} from "./telefone";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

/**
 * A regra veio da documentação do chat que roda em produção e não quebra:
 * _entrada/chat-maninho/docs/03-banco.md e 05-armadilhas.md.
 */
describe("a chave: uma pessoa, uma linha", () => {
  it("o caso real que criou duas conversas do dono", () => {
    /* 559284078295 (sem o nono) e 5592984078295 (com) são a mesma pessoa.
     * Tratar como duas foi o que fez a supervisora avisar o dono sobre ele
     * mesmo, de hora em hora, por dois dias. */
    expect(chaveTelefone("5592984078295")).toBe(chaveTelefone("559284078295"));
  });

  it("a chave é a forma SEM o nono dígito", () => {
    expect(chaveTelefone("5592984078295")).toBe("559284078295");
    expect(chaveTelefone("559284078295")).toBe("559284078295");
  });

  it("fixo brasileiro não perde dígito nenhum", () => {
    /* 8 dígitos começando com 3: não tem nono para tirar. */
    expect(chaveTelefone("559232334455")).toBe("559232334455");
  });

  it("fora do Brasil, compara o número inteiro", () => {
    /* Senão dois países colidiriam pelo final do número. */
    expect(chaveTelefone("12125551234")).toBe("12125551234");
    expect(chaveTelefone("351912345678")).toBe("351912345678");
  });

  it("aceita máscara e devolve a mesma chave", () => {
    expect(chaveTelefone("+55 (92) 98407-8295")).toBe("559284078295");
  });

  it("lixo não vira chave", () => {
    expect(chaveTelefone("")).toBe("");
    expect(chaveTelefone("123")).toBe("");
    expect(chaveTelefone(null)).toBe("");
  });
});

/**
 * A ARMADILHA 5 da documentação, palavra por palavra:
 * "essa regra some de um arquivo e reaparece em outro: já foi encontrada DUAS
 * VEZES em lugares diferentes, meses depois de corrigida."
 */
describe("a regra proibida: '10 ou 11 dígitos? ponha 55'", () => {
  it("número dos Estados Unidos guardado NÃO vira brasileiro", () => {
    /* +1 e mais 10 = 11 dígitos. A regra proibida faria disto 5512125551234. */
    expect(lerGuardado("12125551234")).toBe("12125551234");
    expect(lerTelefone("12125551234")).toBe("12125551234");
    expect(chaveTelefone("12125551234")).not.toMatch(/^55/);
  });

  it("com '+' nada é inventado em cima", () => {
    expect(normalizarTelefone("+1 212 555 1234")).toBe("12125551234");
  });

  it("digitado sem país usa o país escolhido na tela, não o chute", () => {
    expect(normalizarTelefone("92 98407-8295", "55")).toBe("5592984078295");
    expect(normalizarTelefone("212 555 1234", "1")).toBe("12125551234");
  });

  it("não reescreve a regra: o arquivo não tem o atalho de tamanho", () => {
    /* A documentação diz para usar uma função só e nunca escrever a regra de
     * novo à mão. Este caso quebra se alguém trouxer o atalho de volta. */
    const fonte = fs.readFileSync(path.join(aqui, "telefone.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
    expect(fonte).not.toMatch(/length\s*===?\s*1[01]\s*\)?\s*.{0,40}["'`]55/);
  });
});

describe("ler guardado nunca normaliza de novo", () => {
  it("devolve o que está lá, só limpo", () => {
    expect(lerGuardado("5592984078295")).toBe("5592984078295");
    expect(lerGuardado(" 55 92 98407-8295 ")).toBe("5592984078295");
  });

  it("recusa o que não tem tamanho de telefone", () => {
    expect(lerGuardado("1234567")).toBe("");
    expect(lerGuardado("1234567890123456")).toBe("");
  });
});

describe("país e máscara", () => {
  it("reconhece o país pelo DDI mais longo primeiro", () => {
    /* "1" casaria antes de "351" sem a ordenação. */
    expect(paisDoTelefone("351912345678")?.iso).toBe("PT");
    expect(paisDoTelefone("12125551234")?.iso).toBe("US");
    expect(paisDoTelefone("5592984078295")?.iso).toBe("BR");
  });

  it("mostra bonito na tela sem mudar o que está guardado", () => {
    expect(mascaraTelefone("5592984078295")).toBe("+55 (92) 98407-8295");
    expect(mascaraTelefone("12125551234")).toBe("+1 (212) 555-1234");
  });

  it("DDD inventado não passa", () => {
    expect(dddValido("5592984078295")).toBe(true);
    expect(dddValido("5500984078295")).toBe(false);
  });
});
