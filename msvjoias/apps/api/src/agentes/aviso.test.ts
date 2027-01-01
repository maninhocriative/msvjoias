import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * As travas do aviso automático, escritas depois de ele derrubar um número.
 *
 * Em 29/12/2026 a Mel mandou DEZ avisos quase idênticos entre 21h e 8h, um
 * por hora, madrugada adentro, sobre o mesmo assunto. A Meta restringiu a
 * conta. Havia só a trava de uma por hora — e "uma por hora" sem mais nada
 * é vinte e quatro por dia.
 *
 * Cada caso aqui é uma das travas que faltaram. Se um cair, a regra que ele
 * guarda saiu do código.
 */
const fonte = readFileSync(new URL("./aviso.ts", import.meta.url), "utf8");

describe("travas do aviso automático", () => {
  it("não avisa de madrugada", () => {
    /* Mensagem automática às 3h é o retrato do que o WhatsApp procura. */
    expect(fonte).toContain("function dentroDoHorario");
    expect(fonte).toMatch(/HORA_INICIO = \d+/);
    expect(fonte).toMatch(/HORA_FIM = \d+/);

    const inicio = Number(fonte.match(/HORA_INICIO = (\d+)/)![1]);
    const fim = Number(fonte.match(/HORA_FIM = (\d+)/)![1]);
    expect(inicio).toBeGreaterThanOrEqual(7);
    expect(fim).toBeLessThanOrEqual(22);
  });

  it("o horário é conferido ANTES de qualquer outra coisa", () => {
    /* Conferir depois de montar o aviso gastaria consulta à toa e, pior,
     * deixaria o caminho pronto para alguém mover a trava sem querer. */
    const fn = fonte.slice(fonte.indexOf("export async function avisarODonoSePreciso"));
    expect(fn.indexOf("dentroDoHorario")).toBeLessThan(fn.indexOf("donoDoAgente"));
  });

  it("tem teto por dia, não só por hora", () => {
    expect(fonte).toMatch(/MAXIMO_POR_DIA = \d+/);
    const teto = Number(fonte.match(/MAXIMO_POR_DIA = (\d+)/)![1]);
    expect(teto).toBeLessThanOrEqual(8);
  });

  it("o teto é contado no banco, não em memória", () => {
    /* Dois ciclos do cron podem correr juntos; a conta só está certa se a
     * prova vier do banco. */
    const trecho = fonte.slice(fonte.indexOf("MAXIMO_POR_DIA") , fonte.indexOf("const achados"));
    expect(trecho).toContain("SELECT COUNT(*)");
  });

  it("não repete o mesmo aviso", () => {
    expect(fonte).toContain("function semDiferenca");
    expect(fonte).toContain("não repito");
  });

  it("a comparação ignora os números do texto", () => {
    /* "esperando há 3h" e "esperando há 4h" são o MESMO assunto: o tempo
     * muda sozinho a cada hora e faria toda repetição parecer novidade.
     * Foi exatamente assim que os dez avisos passaram. */
    const fn = fonte.slice(fonte.indexOf("function semDiferenca"), fonte.indexOf("export async function avisarODonoSePreciso"));
    expect(fn).toMatch(/replace\(\/\\d\+\/g/);
  });

  it("continua com a trava de uma por hora", () => {
    expect(fonte).toMatch(/SILENCIO_MS = 60 \* 60 \* 1000/);
  });

  it("o aviso entra na fila comum, nunca sai direto", () => {
    /* Agora pela PORTA ÚNICA, que é onde moram o horário, o teto e a
     * rajada. Antes cada caminho tinha as travas que o autor lembrou de
     * pôr, e foi por um desses buracos que saíram dez avisos de madrugada. */
    expect(fonte).toContain("enfileirar(env, {");
    expect(fonte).toContain(`origem: "aviso"`);
    expect(fonte).not.toContain("INSERT INTO outbox_messages");
  });
});
