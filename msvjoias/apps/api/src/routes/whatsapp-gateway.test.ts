import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * A rota por onde TODA mensagem recebida entra.
 *
 * Ela processa um lote. Um campo faltando numa mensagem não pode derrubar o
 * lote inteiro — era o que acontecia: `externalId` ausente estourava com
 * erro de tipo do banco, e aí nenhuma das mensagens daquele lote entrava.
 */
const fonte = readFileSync(new URL("./whatsapp-gateway.ts", import.meta.url), "utf8");
const handler = fonte.slice(
  fonte.indexOf("export async function handleEntrada"),
  fonte.indexOf("export async function handleRecibos"),
);

describe("entrada de mensagem", () => {
  it("mensagem sem identificador é pulada, não derruba o lote", () => {
    expect(handler).toContain("if (!m.externalId)");
    /* `continue`, não `return`: as outras mensagens do lote seguem. */
    const trecho = handler.slice(handler.indexOf("if (!m.externalId)"), handler.indexOf("if (!m.externalId)") + 220);
    expect(trecho).toContain("continue");
    expect(trecho).not.toContain("return");
  });

  it("os campos opcionais do payload chegam ao banco como null, nunca undefined", () => {
    /* O D1 recusa `undefined` com erro de tipo, e o erro não diz qual campo
     * era: vira uma rota que cai sem explicar. Os campos marcados com `?`
     * no tipo Entrada são os que podem faltar. */
    const tipo = fonte.slice(fonte.indexOf("type Entrada = {"), fonte.indexOf("};", fonte.indexOf("type Entrada = {")));
    const opcionais = [...tipo.matchAll(/^\s*(\w+)\?:/gm)].map((m) => m[1]);

    expect(opcionais.length).toBeGreaterThan(0);

    const bind = handler.slice(handler.indexOf("INSERT OR IGNORE INTO messages"));
    const corpo = bind.slice(bind.indexOf(").bind("), bind.indexOf(").run()"));

    for (const campo of opcionais) {
      if (!corpo.includes(`m.${campo}`)) continue;
      const i = corpo.indexOf(`m.${campo}`);
      expect(corpo.slice(i, i + campo.length + 14)).toMatch(/\?\?|\|\|/);
    }
  });

  it("o identificador é garantido antes do bind, não dentro dele", () => {
    /* Ele não leva `?? null`: sem identificador a mensagem não pode entrar,
     * porque é ele que impede o lote repetido de duplicar. A guarda vem
     * antes e pula a mensagem. */
    const guarda = handler.indexOf("if (!m.externalId)");
    const insert = handler.indexOf("INSERT OR IGNORE INTO messages");
    expect(guarda).toBeGreaterThan(0);
    expect(guarda).toBeLessThan(insert);
  });

  it("o telefone é conferido antes de virar conversa", () => {
    expect(handler).toContain("telefoneValido(telefone)");
  });

  it("o aviso de tempo real não desfaz a gravação", () => {
    /* Perder o aviso atrasa a tela; perder a mensagem, não tem volta. */
    const aviso = handler.slice(handler.indexOf("for (const aviso of avisos)"));
    expect(aviso).toContain("try {");
    expect(aviso).toContain("catch");
  });

  it("grava com INSERT OR IGNORE: lote repetido não duplica", () => {
    /* A entrega do gateway tem retentativa, então lote repetido é rotina. */
    expect(handler).toContain("INSERT OR IGNORE INTO messages");
  });
});
