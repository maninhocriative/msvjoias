import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

/**
 * A trava existia desde 31/12, com teste, e NUNCA foi chamada. Trava com
 * teste e sem caminho não barra nada -- já aconteceu antes neste projeto,
 * e aconteceu de novo. Estes casos existem para isso não voltar.
 */
describe("a blindagem está no caminho de saída", () => {
  const rota = ler(path.join("..", "routes", "conversations.ts"));

  it("a rota que envia ao cliente confere o sigilo", () => {
    expect(rota).toContain("podeSairParaFora(env, message)");
  });

  it("confere ANTES de qualquer coisa entrar na fila", () => {
    const ondeConfere = rota.indexOf("podeSairParaFora");
    const ondeEnfileira = rota.indexOf("INSERT INTO outbox_messages");
    expect(ondeConfere).toBeGreaterThan(-1);
    expect(ondeEnfileira).toBeGreaterThan(-1);
    expect(ondeConfere).toBeLessThan(ondeEnfileira);
  });

  it("a conversa INTERNA não é barrada: lá é a conversa dos dois", () => {
    /* Sem isto, ela não conseguiria falar com ele do jeito dela. */
    expect(rota).toContain("if (!interna?.interna && message)");
  });

  it("a recusa diz o motivo e o tipo, para a tela explicar", () => {
    expect(rota).toContain("SIGILO_DO_DONO");
    expect(rota).toContain("SIGILO_TECNICO");
  });
});

describe("o cofre do que é só dos dois", () => {
  const db = ler("blindagem-db.ts");

  it("junta diário, o que ela sabe dele e as memórias internas", () => {
    expect(db).toContain("FROM agent_diario");
    expect(db).toContain("FROM agent_sobre_ele");
    expect(db).toContain("interno = 1 OR fundamental = 1");
  });

  it("falha de consulta não impede o envio: cofre vazio e segue", () => {
    /* Conferência que derruba o atendimento é pior que a ausência dela --
     * as outras duas camadas continuam valendo. */
    expect(db).toContain("catch(() => ({ results: [] }))");
    expect(db).toContain("catch(() => ({ textos: [] as string[] }))");
  });

  it("tem teto: cofre grande pesa mais do que ajuda", () => {
    expect(db).toContain("TETO_DO_COFRE");
  });
});
