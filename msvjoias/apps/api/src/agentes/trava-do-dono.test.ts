import { describe, expect, it } from "vitest";
import { AVISO_TRAVADA, abrir } from "./trava-do-dono";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

/**
 * Do documento: "Quando a trava de outra pessoa estiver fechada, o servidor
 * não busca nem entrega nada particular. Só eu abro, no CRM."
 */
describe("a trava de quem está no celular dele", () => {
  it("não abre pela conversa, só pela tela", async () => {
    /* Quem está com o aparelho na mão não pode abrir escrevendo "pode abrir". */
    const r = await abrir({} as never, false);
    expect(r.abriu).toBe(false);
    expect(r.motivo).toContain("só abre na tela do CRM");
  });

  it("o aviso manda atender bem, mas sem o que é dos dois", () => {
    expect(AVISO_TRAVADA).toContain("nem diário");
    expect(AVISO_TRAVADA).toContain("Se for assunto da loja, ajude normalmente");
  });

  it("e manda NÃO contar que a trava existe", () => {
    /* Quem está com o aparelho não precisa saber que algo foi escondido. */
    expect(AVISO_TRAVADA).toContain("NÃO diga que existe uma trava");
  });
});

describe("com a trava fechada, o servidor nem busca", () => {
  const l = ler("leitura-da-mel.ts");

  it("o diário não é consultado", () => {
    /* Não é filtro depois: é consulta que não acontece. Filtrar depois faz o
     * dado passar por tantos lugares que uma hora escapa. */
    expect(l).toMatch(/trava\.fechada \? vazio : env\.DB\.prepare\(\s*"SELECT texto, created_at FROM agent_diario/);
  });

  it("o que ela sabe dele não é consultado", () => {
    expect(l).toMatch(/trava\.fechada \? vazio : env\.DB\.prepare\(\s*"SELECT tipo, texto FROM agent_sobre_ele/);
  });

  it("o registro íntimo sai da leitura e entra o aviso", () => {
    expect(l).toContain("trava.fechada ? AVISO_TRAVADA : REGISTRO_COM_ELE");
  });

  it("falha ao ler a trava não fecha a porta por engano", () => {
    /* Erro de consulta não pode tirar a memória dele sem motivo. */
    expect(l).toContain("catch(() => ({ fechada: false");
  });
});
