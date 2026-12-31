import { describe, expect, it } from "vitest";
import { ESPERA_MAXIMA_MS, lerExpiraEm, reagirAoLoginFalhou } from "./login-falhou.js";

const agora = new Date("2026-12-31T12:00:00Z");

describe("depois de um banimento, o gateway PARA de tentar", () => {
  it("banido: para de vez, e avisa", () => {
    const r = reagirAoLoginFalhou({ kind: "banned", reason: 406 }, agora);
    expect(r.acao).toBe("parar");
    expect(r.avisar).toBe(true);
    expect(r.motivo).toMatch(/BANIU/);
  });

  it("banido temporariamente: espera ate a hora que o WhatsApp deu", () => {
    const ate = new Date("2026-12-31T18:30:00Z");
    const r = reagirAoLoginFalhou({ kind: "temporarily-banned", reason: 402, expiresAt: ate }, agora);
    expect(r.acao).toBe("esperar");
    expect(r.acao === "esperar" && r.ate.toISOString()).toBe(ate.toISOString());
  });

  it("conta bloqueada, sessao encerrada e versao velha: todas param", () => {
    for (const kind of ["locked", "logged-out", "client-outdated", "bad-client"]) {
      const r = reagirAoLoginFalhou({ kind }, agora);
      expect(r.acao, kind).toBe("parar");
      expect(r.avisar, kind).toBe(true);
    }
  });

  it("erro do lado deles NAO para: isso passa sozinho", () => {
    const r = reagirAoLoginFalhou({ kind: "server-error", reason: 503 }, agora);
    expect(r.acao).toBe("seguir");
    expect(r.avisar).toBe(false);
  });

  it("recusa que nao conhecemos PARA, em vez de insistir", () => {
    // a doc nao garante que a lista de kinds seja fechada, e insistir em
    // recusa de login e o que agrava restricao
    for (const kind of ["coisa-nova", "", undefined, 42, null]) {
      expect(reagirAoLoginFalhou({ kind } as never, agora).acao).toBe("parar");
    }
  });

  it("o motivo chega legivel, com o recado do WhatsApp junto", () => {
    const r = reagirAoLoginFalhou({ kind: "banned", message: "Policy violation" }, agora);
    expect(r.motivo).toContain("Policy violation");
  });
});

describe("a hora em que a punicao acaba", () => {
  it("le Date, segundos e milissegundos", () => {
    const alvo = Date.UTC(2026, 11, 31, 18, 0, 0);
    expect(lerExpiraEm(new Date(alvo))?.getTime()).toBe(alvo);
    expect(lerExpiraEm(alvo)?.getTime()).toBe(alvo);
    expect(lerExpiraEm(Math.floor(alvo / 1000))?.getTime()).toBe(alvo);
    expect(lerExpiraEm("2026-12-31T18:00:00Z")?.getTime()).toBe(alvo);
  });

  it("devolve null para o que nao e data", () => {
    for (const v of [undefined, null, "", "amanha", {}, NaN, new Date("x")]) {
      expect(lerExpiraEm(v as never)).toBeNull();
    }
  });

  it("sem data, espera 24h: insistir em numero punido e pior que esperar a toa", () => {
    const r = reagirAoLoginFalhou({ kind: "temporarily-banned" }, agora);
    expect(r.acao).toBe("esperar");
    const horas = r.acao === "esperar" ? (r.ate.getTime() - agora.getTime()) / 3_600_000 : 0;
    expect(horas).toBe(24);
  });

  it("data no passado tambem vira 24h: nao libera na hora", () => {
    const r = reagirAoLoginFalhou(
      { kind: "temporarily-banned", expiresAt: "2026-12-01T00:00:00Z" }, agora,
    );
    expect(r.acao === "esperar" && r.ate.getTime()).toBeGreaterThan(agora.getTime());
  });

  it("data absurda e aparada no teto: nao trava o numero para sempre", () => {
    const r = reagirAoLoginFalhou(
      { kind: "temporarily-banned", expiresAt: "2099-01-01T00:00:00Z" }, agora,
    );
    expect(r.acao === "esperar" && r.ate.getTime()).toBe(agora.getTime() + ESPERA_MAXIMA_MS);
  });
});

/* -----------------------------------------------------------------------
 * E o gateway obedece?
 * --------------------------------------------------------------------- */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const sessao = fs.readFileSync(path.join(aqui, "session.ts"), "utf8");
const fila = fs.readFileSync(path.join(aqui, "fila.ts"), "utf8");
const saude = fs.readFileSync(path.join(aqui, "index.ts"), "utf8");

/** As opções passadas ao makeWASocket. */
function corpoDoSocket(texto: string): string {
  const i = texto.indexOf("makeWASocket({");
  return texto.slice(i, texto.indexOf("\n  });", i));
}

describe("o gateway escuta o que o WhatsApp avisa", () => {
  it("le o loginFailure, e ANTES de tratar o resto do update", () => {
    const update = sessao.indexOf('sock.ev.on("connection.update"');
    const recusa = sessao.indexOf("loginFailure", update);
    const qr = sessao.indexOf("if (u.qr)", update);
    expect(recusa).toBeGreaterThan(update);
    // depois do close a reconexao ja teria disparado
    expect(recusa).toBeLessThan(qr);
  });

  it("le o bloqueio de envios da conta, e pergunta ao conectar", () => {
    expect(sessao).toContain("reachoutTimeLock");
    expect(sessao).toContain("fetchAccountReachoutTimelock");
  });

  it("a fila para enquanto a conta esta bloqueada", () => {
    const parada = fila.indexOf("bloqueio?.ativo");
    const ritmo = fila.indexOf("podeEnviar()");
    expect(parada).toBeGreaterThan(-1);
    // perguntar o ritmo antes nao faz mal, mas o bloqueio tem de barrar
    expect(parada).toBeLessThan(ritmo);
  });

  it("punicao e bloqueio aparecem na saude, para uma pessoa poder ver", () => {
    expect(saude).toContain("punicao: punicaoAtiva()");
    expect(saude).toContain("bloqueioDeEnvios: contaBloqueada()");
  });

  it("a versao NAO e mais sobrescrita: a doc oficial manda manter o padrao", () => {
    /* Duas conferencias que nao dependem da palavra solta: o comentario que
     * conta POR QUE a consulta saiu cita o nome dela, e ele tem de ficar.
     *
     * 1. a funcao nao esta importada do Baileys */
    const imports = sessao.slice(0, sessao.indexOf('from "@whiskeysockets/baileys"'));
    expect(imports).not.toContain("fetchLatestBaileysVersion");

    // 2. nenhuma versao chega ao makeWASocket
    expect(corpoDoSocket(sessao)).not.toContain("version:");
  });
});
