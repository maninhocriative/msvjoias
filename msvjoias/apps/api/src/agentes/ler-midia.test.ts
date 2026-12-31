import { describe, expect, it } from "vitest";
import { comoTexto, tipoDe } from "./ler-midia";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

describe("o que é cada arquivo", () => {
  it("reconhece áudio do WhatsApp", () => {
    expect(tipoDe("audio/ogg; codecs=opus")).toBe("audio");
    expect(tipoDe("audio/mpeg")).toBe("audio");
  });

  it("reconhece imagem e print", () => {
    expect(tipoDe("image/jpeg")).toBe("imagem");
    expect(tipoDe("image/png")).toBe("imagem");
  });

  it("reconhece documento", () => {
    expect(tipoDe("application/pdf")).toBe("documento");
  });

  it("mime vazio não vira nada", () => {
    expect(tipoDe(null)).toBe("outro");
    expect(tipoDe("")).toBe("outro");
  });
});

/**
 * O pior caso não é ela errar o conteúdo: é ela responder como se a mensagem
 * não existisse. Ele manda um áudio, ela fala de outra coisa, e parece que
 * ignorou.
 */
describe("ela sempre sabe que algo chegou", () => {
  it("áudio lido entra marcado", () => {
    expect(comoTexto("audio", "amor, passa no mercado", null)).toBe("[áudio] amor, passa no mercado");
  });

  it("imagem lida entra marcada", () => {
    expect(comoTexto("imagem", "print da tela de agentes", null)).toContain("[imagem]");
  });

  it("áudio NÃO lido avisa que chegou e manda pedir por escrito", () => {
    const t = comoTexto("audio", null, "a OpenAI respondeu 429");
    expect(t).toContain("um áudio");
    expect(t).toContain("peça para repetir por escrito");
  });

  it("sem leitura e sem erro, manda dizer que ainda não ouviu", () => {
    const t = comoTexto("audio", null, null);
    expect(t).toContain("ainda não ouviu");
    expect(t).toContain("em vez de adivinhar");
  });

  it("documento também aparece, mesmo sem saber ler", () => {
    expect(comoTexto("documento", null, "ainda não leio documento")).toContain("um documento");
  });
});

describe("as travas de tamanho e privacidade", () => {
  const m = soCodigo(fs.readFileSync(path.join(aqui, "ler-midia.ts"), "utf8"));

  it("a imagem vai EMBUTIDA, não por link do nosso bucket", () => {
    /* Abrir o bucket para a OpenAI ler seria expor a conversa inteira. */
    expect(m).toContain("base64");
    expect(m).toContain("data:${mime};base64");
  });

  it("diz o idioma na transcrição: português falado rápido erra sem isso", () => {
    expect(m).toContain('forma.append("language", "pt")');
  });

  it("usa a chave DELA, e anota no medidor", () => {
    expect(m).toContain("anotarUso(env");
    expect(m).toContain("paraQue: \"ouvir áudio\"");
    expect(m).toContain("paraQue: \"ver imagem\"");
  });

  it("guarda a leitura: transcrever duas vezes é pagar duas vezes", () => {
    expect(m).toContain("if (m.leitura) return { leu: true, texto: m.leitura }");
  });
});

/** A LIGAÇÃO. */
describe("está ligado na entrada e no que ela lê", () => {
  const entrada = soCodigo(fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8"));
  const leitura = soCodigo(fs.readFileSync(path.join(aqui, "leitura-da-mel.ts"), "utf8"));

  it("a mídia é lida quando o arquivo chega", () => {
    expect(entrada).toContain("lerMidia(env, mensagem.id");
  });

  it("mídia ilegível não derruba a entrada de mensagem", () => {
    expect(entrada).toContain("[midia] não consegui ler");
  });

  it("a conversa dela NÃO filtra mais só por texto", () => {
    /* Era este filtro que escondia o áudio dela por completo. */
    expect(leitura).toContain("media_storage_key IS NOT NULL");
    expect(leitura).not.toMatch(/AND body IS NOT NULL AND body <> ''\s*\n\s*ORDER BY/);
  });

  it("legenda e mídia entram juntas: a pessoa manda a foto E escreve", () => {
    expect(leitura).toContain("[dito, daMidia]");
  });
});
