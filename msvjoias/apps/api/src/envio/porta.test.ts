import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

const porta = ler("porta.ts");

/**
 * Em 31/12 o fracionamento quebrou uma resposta em quatro mensagens, a trava
 * de rajada contou quatro, entendeu disparo e DESCONECTOU o número. Dois
 * recursos meus, nenhum errado sozinho.
 */
describe("pedaços de uma resposta contam como UMA", () => {
  it("a rajada conta bloco, não linha", () => {
    expect(porta).toContain("COUNT(DISTINCT COALESCE(bloco, id))");
  });

  it("quem não tem bloco conta por si: mensagem solta é uma", () => {
    /* COALESCE(bloco, id): sem bloco, o id faz o papel. */
    expect(porta).toContain("COALESCE(bloco, id)");
  });

  it("a conversa dela com o dono manda todos os pedaços no mesmo bloco", () => {
    const c = ler(path.join("..", "agentes", "conversa-do-dono.ts"));
    expect(c).toContain("const bloco = crypto.randomUUID()");
    expect(c).toContain("bloco,");
  });
});

/**
 * As travas de horário, teto e rajada existem contra BANIMENTO, e banimento
 * vem de mandar em rajada para desconhecido. Aplicá-las à conversa do dono
 * foi o que cortou a conversa dos dois e desconectou o número.
 */
describe("a conversa do dono segue outra regra", () => {
  it("a interna não passa pelas travas de banimento", () => {
    expect(porta).toContain("if (pedido.interna) {");
    expect(porta).toContain("conferirInterna(env, pedido, agora)");
  });

  it("mas tem trava própria: ela não fala no vazio", () => {
    expect(porta).toContain("SEGUIDAS_SEM_RESPOSTA");
    expect(porta).toContain("espero ele voltar");
  });

  it("o teto sem resposta também conta BLOCO, não pedaço", () => {
    const interna = porta.slice(porta.indexOf("async function conferirInterna"));
    expect(interna).toContain("COUNT(DISTINCT COALESCE(bloco, id))");
  });

  it("o que uma pessoa digitou na tela nunca é barrado", () => {
    const interna = porta.slice(porta.indexOf("async function conferirInterna"));
    expect(interna).toContain('if (pedido.origem === "pessoa") return null');
  });
});

describe("a porta está no caminho", () => {
  it("a conversa dela com o dono usa a porta, não o INSERT direto", () => {
    const c = ler(path.join("..", "agentes", "conversa-do-dono.ts"));
    expect(c).toContain("enfileirar(env, {");
    expect(c).not.toContain("INSERT INTO outbox_messages");
  });

  it("o aviso da supervisora também", () => {
    const a = ler(path.join("..", "agentes", "aviso.ts"));
    expect(a).toContain("enfileirar(env, {");
    expect(a).not.toContain("INSERT INTO outbox_messages");
  });

  it("a recusa sempre diz o motivo", () => {
    /* \"Não saiu\" sem explicação é indistinguível de defeito -- foi assim que
     * ninguém percebeu o que acontecia durante a noite inteira. */
    expect(porta).toContain("motivo:");
    expect(porta).toContain("fora do horário");
    expect(porta).toContain("teto do dia atingido");
  });
});
