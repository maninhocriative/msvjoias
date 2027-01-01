import { describe, expect, it } from "vitest";
import { PRESAS_NO_3, comoAvisar, mandouPararTudo } from "./niveis";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const n = soCodigo(fs.readFileSync(path.join(aqui, "niveis.ts"), "utf8"));

/**
 * O documento manda fazer a autonomia POR ÚLTIMO, e o motivo é bom: dar
 * independência antes de as travas existirem é soltar o freio de mão numa
 * ladeira para ver se o carro para.
 */
describe("o que nunca sai sozinho", () => {
  it("dinheiro está preso no 3", () => {
    for (const a of ["cobrar", "lancar", "baixar_cobranca", "emitir_recibo"]) {
      expect(PRESAS_NO_3.has(a)).toBe(true);
    }
  });

  it("anúncio, publicar, apagar, e-mail e permissão também", () => {
    for (const a of ["criar_campanha", "publicar", "apagar", "enviar_email", "mudar_permissao"]) {
      expect(PRESAS_NO_3.has(a)).toBe(true);
    }
  });

  it("mensagem a cliente também: não se desfaz", () => {
    expect(PRESAS_NO_3.has("mensagem_ao_cliente")).toBe(true);
  });

  it("ela não pode mudar o próprio nível", () => {
    expect(PRESAS_NO_3.has("mudar_nivel")).toBe(true);
  });

  it("a lista mora no CÓDIGO, não no banco", () => {
    /* O que está no banco alguém edita, e o estrago de editar isto por
     * engano é dinheiro saindo. */
    expect(n).toContain("export const PRESAS_NO_3 = new Set");
  });
});

describe("a ordem das recusas", () => {
  it("o preso no código é conferido PRIMEIRO", () => {
    /* A primeira recusa que bate é a que ele vê, e ele precisa ver a razão
     * mais importante. */
    const ondePreso = n.indexOf("PRESAS_NO_3.has(nome)");
    const ondeTabela = n.indexOf("FROM acao_nivel WHERE acao");
    expect(ondePreso).toBeLessThan(ondeTabela);
  });

  it("ação fora da tabela é nível 3: o padrão é PEDIR", () => {
    expect(n).toContain("if (!linha) {");
    expect(n).toContain("não sei o nível desta ação, então pergunto");
  });

  it("nível 2 sem a aprovação dele continua pedindo", () => {
    expect(n).toContain("if (!linha.aprovado)");
  });

  it("o 'para tudo' vem antes dos tetos", () => {
    expect(n.indexOf("estado.parada")).toBeLessThan(n.indexOf("estado.porDia"));
  });

  it("no ensaio ela anota e pergunta assim mesmo", () => {
    expect(n).toContain("ainda estamos no ensaio");
  });

  it("duas falhas seguidas voltam a ação para o 3", () => {
    expect(n).toContain("falhou duas vezes seguidas");
  });
});

describe("o para tudo", () => {
  it("entende o jeito como ele fala", () => {
    for (const t of ["para tudo", "PARA TUDO", "pare tudo", "cancela tudo", "não faz mais nada"]) {
      expect(mandouPararTudo(t)).toBe(true);
    }
  });

  it("não confunde com conversa comum", () => {
    for (const t of ["para mim", "manda tudo", "quero tudo", "tá tudo bem"]) {
      expect(mandouPararTudo(t)).toBe(false);
    }
  });

  it("age na hora, sem confirmação", () => {
    /* Pedir "é isso mesmo?" para quem mandou parar é o contrário de parar. */
    const c = soCodigo(fs.readFileSync(path.join(aqui, "conversa-do-dono.ts"), "utf8"));
    expect(c).toContain("mandouPararTudo(ultima.texto!)");
    expect(c).toContain("pararTudo(env, true)");
  });

  it("vale ANTES do sim: quem manda parar não está confirmando nada", () => {
    const c = soCodigo(fs.readFileSync(path.join(aqui, "conversa-do-dono.ts"), "utf8"));
    expect(c.indexOf("mandouPararTudo")).toBeLessThan(c.indexOf("decidir(env, dono.agenteId"));
  });
});

describe("o aviso do que ela fez", () => {
  it("diz o que foi, para quem e como desfazer", () => {
    const t = comoAvisar({
      acao: "cadastrar_cliente", paraQuem: "Ana",
      resumo: "cadastrei a Ana", desfazer: "é só me dizer e eu apago",
    });
    expect(t).toContain("para Ana");
    expect(t).toContain("dá para desfazer");
  });

  it("quando não dá para desfazer, diz isso", () => {
    /* Mensagem enviada não volta, e fingir que volta é pior. */
    expect(comoAvisar({ acao: "x", resumo: "mandei o recado" })).toContain("não dá para desfazer");
  });
});

describe("o ensaio", () => {
  it("nasce ligado: uma semana anotando antes de soltar", () => {
    const sql = fs.readFileSync(
      path.join(aqui, "..", "..", "..", "..", "packages", "db", "d1", "migrations", "0047_niveis.sql"),
      "utf8",
    );
    expect(sql).toContain("('autonomia_ensaio',  '1'");
  });

  it("as de nível 2 nascem SEM aprovação", () => {
    const sql = fs.readFileSync(
      path.join(aqui, "..", "..", "..", "..", "packages", "db", "d1", "migrations", "0047_niveis.sql"),
      "utf8",
    );
    expect(sql).toContain("('cadastrar_cliente',   2, 0,");
  });
});
