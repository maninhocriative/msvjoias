import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const sender = soCodigo(fs.readFileSync(path.join(aqui, "sender.ts"), "utf8"));
const sessao = soCodigo(fs.readFileSync(path.join(aqui, "session.ts"), "utf8"));

/**
 * O "digitando" nunca aparecia, e era uma trava minha anulando a outra: a
 * sessão abre com `markOnlineOnConnect: false`, para não roubar as
 * notificações do celular dele -- e conexão marcada como indisponível NÃO
 * transmite presença.
 */
describe("o digitando volta a aparecer", () => {
  it("fica disponível ANTES de dizer que está digitando", () => {
    const ondeDisponivel = sender.indexOf('sendPresenceUpdate("available"');
    const ondeDigitando = sender.indexOf('"recording" : "composing"');
    expect(ondeDisponivel).toBeGreaterThan(-1);
    expect(ondeDisponivel).toBeLessThan(ondeDigitando);
  });

  it("a sessão continua sem roubar as notificações do celular", () => {
    /* A correção não pode desfazer o motivo da trava original. */
    expect(sessao).toContain("markOnlineOnConnect: false");
  });

  it("sai do ar depois de mandar", () => {
    /* Senão fica disponível para sempre, e aí as notificações do aparelho
     * dele param de chegar -- o problema que a trava evitava. */
    expect(sender).toContain('sendPresenceUpdate("unavailable"');
    expect(sender).toContain("void sairDoAr(sock, jid)");
  });

  it("texto e mídia, os dois", () => {
    expect((sender.match(/void sairDoAr\(sock, jid\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("áudio mostra 'gravando', não 'digitando'", () => {
    expect(sender).toContain('gravando ? "recording" : "composing"');
  });

  it("falha de presença nunca impede o envio", () => {
    const bloco = sender.slice(sender.indexOf("presenceSubscribe"));
    expect(bloco.slice(0, 600)).toContain("catch");
  });
});
