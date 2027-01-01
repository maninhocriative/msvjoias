import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { handleDecidirAprovacao } from "./aprovacoes";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const rota = soCodigo(fs.readFileSync(path.join(aqui, "aprovacoes.ts"), "utf8"));
const index = soCodigo(fs.readFileSync(path.join(aqui, "..", "index.ts"), "utf8"));

function bancoCom(linha: any) {
  const feitos: any[] = [];
  const env: any = {
    DB: {
      prepare: (sql: string) => ({
        bind: (...args: any[]) => ({
          async first() { return linha; },
          async run() { feitos.push({ sql, args }); return { meta: { changes: 1 } }; },
        }),
      }),
    },
  };
  return { env, feitos };
}

const pedido = (decisao: string) =>
  new Request("https://x/aprovacoes/a1", { method: "POST", body: JSON.stringify({ decisao }) });

describe("decidir uma prévia pela tela", () => {
  it("recusa decisão que não é sim nem não", async () => {
    const { env } = bancoCom(null);
    const r = await handleDecidirAprovacao(env, "a1", pedido("talvez"));
    expect(r.status).toBe(400);
  });

  it("prévia que não existe dá 404", async () => {
    const { env } = bancoCom(null);
    const r = await handleDecidirAprovacao(env, "a1", pedido("confirmar"));
    expect(r.status).toBe(404);
  });

  /* Decidir duas vezes é o caminho para executar duas vezes — que neste
   * sistema significa mandar a mesma mensagem duas vezes. */
  it("o que já foi decidido não se decide de novo", async () => {
    const { env } = bancoCom({ id: "a1", situacao: "confirmada", created_at: new Date().toISOString() });
    const r = await handleDecidirAprovacao(env, "a1", pedido("confirmar"));
    expect(r.status).toBe(409);
  });

  /* A prévia foi escrita com o que era verdade há uma hora. Executar o
   * texto de antes com os dados de agora é o engano que a validade evita. */
  it("não confirma prévia vencida", async () => {
    const velha = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const { env } = bancoCom({ id: "a1", situacao: "esperando", created_at: velha });
    const r = await handleDecidirAprovacao(env, "a1", pedido("confirmar"));
    expect(r.status).toBe(409);
    expect(JSON.stringify(await r.json())).toContain("venceu");
  });

  it("mas RECUSAR uma vencida pode: é só tirar da frente", async () => {
    const velha = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const { env } = bancoCom({ id: "a1", situacao: "esperando", created_at: velha });
    const r = await handleDecidirAprovacao(env, "a1", pedido("recusar"));
    expect(r.status).toBe(200);
  });

  it("confirma a que está em dia", async () => {
    const { env, feitos } = bancoCom({ id: "a1", situacao: "esperando", created_at: new Date().toISOString() });
    const r = await handleDecidirAprovacao(env, "a1", pedido("confirmar"));
    expect(r.status).toBe(200);
    expect(feitos.some((f) => /UPDATE agent_acoes/.test(f.sql))).toBe(true);
  });

  /* A corrida: dois cliques ao mesmo tempo. O WHERE garante que só o
   * primeiro muda a linha. */
  it("o UPDATE só pega quem ainda está esperando", () => {
    expect(rota).toContain("WHERE id = ? AND situacao = 'esperando'");
  });
});

describe("a tela decide, mas NÃO executa", () => {
  /* Executar daqui criaria um segundo caminho de execução — que é a origem
   * exata do problema que eu passei o dia consertando no envio. */
  it("confirmar não marca como feita", () => {
    expect(rota).toContain('"confirmada"');
    expect(rota).not.toMatch(/situacao = 'feita'/);
  });

  it("as rotas estão ligadas", () => {
    expect(index).toContain('url.pathname === "/aprovacoes"');
    expect(index).toContain("handleDecidirAprovacao(env");
  });
});
