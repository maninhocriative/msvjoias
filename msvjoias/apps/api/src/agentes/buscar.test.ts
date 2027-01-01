import { describe, expect, it } from "vitest";
import { TETO_CLIENTE, TETO_DONO, comoTexto, palavrasDe, semAcento, semAcentoSql } from "./buscar";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

describe("o que vira busca", () => {
  it("'ok' e figurinha não fazem ela procurar", () => {
    /* Do documento: buscar a cada mensagem à toa é gasto e ruído. */
    for (const t of ["ok", "blz", "boa noite", "valeu", "👍"]) {
      expect(palavrasDe(t)).toEqual([]);
    }
  });

  it("pergunta de verdade vira palavras", () => {
    const p = palavrasDe("o que a gente combinou sobre a aliança da Ana?");
    expect(p).toContain("alianca");
    expect(p).toContain("ana");
  });

  it("palavra vazia não entra", () => {
    expect(palavrasDe("o que é isso")).not.toContain("que");
  });

  it("no máximo seis palavras: mais que isso não acha nada", () => {
    expect(palavrasDe("aliança tungstênio prata dourada gravação entrega orçamento desconto").length)
      .toBeLessThanOrEqual(6);
  });
});

describe("acento não atrapalha", () => {
  it("'José' procura por 'jose'", () => {
    expect(semAcento("José")).toBe("jose");
    expect(palavrasDe("cadê o José?")).toContain("jose");
  });

  it("o SQL abaixa letra acentuada também", () => {
    /* O SQLite só abaixa a-z: sem isto a busca perde metade do português. */
    const sql = semAcentoSql("texto");
    expect(sql).toContain("replace(");
    expect(sql).toContain("lower(texto)");
  });
});

describe("quando não acha", () => {
  it("manda dizer que não lembra, e NÃO completar de cabeça", () => {
    const t = comoTexto({ procurei: ["alianca"], achados: [], afrouxou: false, naoAlcanca: null });
    expect(t).toContain("Não achei nada sobre isso");
    expect(t).toContain("Não complete de cabeça");
  });

  it("conta o que a busca não alcança", () => {
    /* Sem isso ela afirma que algo não existe quando só não foi procurado. */
    const t = comoTexto({ procurei: ["x"], achados: [], afrouxou: false, naoAlcanca: "3 áudios ainda não lidos" });
    expect(t).toContain("3 áudios ainda não lidos");
  });

  it("sem pergunta, não ocupa espaço na leitura", () => {
    expect(comoTexto({ procurei: [], achados: [], afrouxou: false, naoAlcanca: null })).toBe("");
  });
});

describe("quando acha", () => {
  const achados = [
    { de: "diario" as const, texto: "ele fechou a aliança da Ana", quando: "2026-12-30", peso: 2 },
  ];

  it("cada achado vai com de onde é e de quando", () => {
    const t = comoTexto({ procurei: ["alianca"], achados, afrouxou: false, naoAlcanca: null });
    expect(t).toContain("[diário, 2026-12-30]");
  });

  it("manda usar para responder melhor, não para mostrar que lembra", () => {
    const t = comoTexto({ procurei: ["a"], achados, afrouxou: false, naoAlcanca: null });
    expect(t).toContain("não para mostrar que lembra");
  });

  it("busca afrouxada avisa que pode não ser o assunto", () => {
    const t = comoTexto({ procurei: ["a", "b"], achados, afrouxou: true, naoAlcanca: null });
    expect(t).toContain("nada tinha todas as palavras juntas");
  });

  it("respeita o teto de itens e de letras", () => {
    const muitos = Array.from({ length: 40 }, (_, i) => ({
      de: "lembranca" as const, texto: `fato ${i}`, quando: "2026-12-30", peso: 1,
    }));
    const t = comoTexto({ procurei: ["a"], achados: muitos, afrouxou: false, naoAlcanca: null });
    expect((t.match(/^- \[/gm) ?? []).length).toBeLessThanOrEqual(TETO_DONO.itens);
  });

  it("o teto do cliente é menor que o dele", () => {
    expect(TETO_CLIENTE.itens).toBeLessThan(TETO_DONO.itens);
    expect(TETO_CLIENTE.letras).toBeLessThan(TETO_DONO.letras);
  });
});

/** A LIGAÇÃO, e a ordem dos níveis. */
describe("ela procura antes de responder", () => {
  const b = ler("buscar.ts");
  const l = ler("leitura-da-mel.ts");

  it("a leitura chama a busca com a mensagem nova", () => {
    expect(l).toContain("buscar(env, dono.agenteId, mensagemNova)");
  });

  it("falha de busca não derruba a resposta", () => {
    expect(l).toContain("buscar(env, dono.agenteId, mensagemNova)");
    expect(l).toMatch(/buscar\(env[\s\S]{0,80}catch\(\(\) => null\)/);
  });

  it("as lembranças vêm ANTES das mensagens cruas", () => {
    /* Lembrança foi revisada; mensagem é o que alguém falou no meio de uma
     * conversa. A ordem não é detalhe. */
    const ondeLembranca = b.indexOf("let achados = await nasLembrancas(true)");
    const ondeMensagem = b.indexOf("FROM messages m JOIN conversations");
    expect(ondeLembranca).toBeGreaterThan(-1);
    expect(ondeLembranca).toBeLessThan(ondeMensagem);
  });

  it("não existe SELECT livre: quem decide de quem é a busca é o servidor", () => {
    /* Do documento: nunca um telefone ou nome escrito na mensagem. */
    expect(b).not.toMatch(/\bsql\b\s*[:=]/);
    expect(b).toContain("agenteId");
  });
});
