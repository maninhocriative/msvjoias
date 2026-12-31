import { describe, expect, it } from "vitest";
import { fichaComoTexto } from "./ficha-db";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

describe("a ficha virada texto", () => {
  const linha = {
    id: "m1", tipo: "Pedido dela", fato: "quer 20% de desconto",
    quem_disse: "a própria pessoa", desde: "2026-12-20",
  };

  it("mostra o fato, quem disse e desde quando", () => {
    const t = fichaComoTexto([linha], []);
    expect(t).toContain("quer 20% de desconto");
    expect(t).toContain("a própria pessoa");
    expect(t).toContain("2026-12-20");
  });

  it("sempre fecha com o aviso de que pedido não é promessa", () => {
    expect(fichaComoTexto([linha], [])).toContain("não é promessa");
  });

  it("ficha vazia manda perguntar, em vez de deixar a IA preencher", () => {
    const t = fichaComoTexto([], [{ id: "p1", o_que: "provar a aliança", depende_de: "depende do cliente", desde: "2026-12-28" }]);
    expect(t).toContain("Não invente histórico");
  });

  it("sem nada, não ocupa espaço no que a agente lê", () => {
    expect(fichaComoTexto([], [])).toBe("");
  });

  it("pendência mostra de quem depende e o prazo", () => {
    const t = fichaComoTexto([], [{ id: "p1", o_que: "orçar o pingente", depende_de: "depende da loja", prazo: "2027-01-05", desde: "2026-12-30" }]);
    expect(t).toContain("orçar o pingente");
    expect(t).toContain("depende da loja");
    expect(t).toContain("2027-01-05");
  });
});

/** A LIGAÇÃO: uma trava fora do caminho não barra nada. */
describe("a ficha está ligada no que a agente lê", () => {
  const conector = soCodigo(
    fs.readFileSync(path.join(aqui, "..", "routes", "agente-conector.ts"), "utf8"),
  );

  it("o conector busca a ficha e as pendências", () => {
    expect(conector).toContain("fichaDe(env, customerId)");
    expect(conector).toContain("pendenciasDe(env");
  });

  it("a ficha entra no texto que a agente segue", () => {
    expect(conector).toContain("fichaComoTexto(ficha, pendencias)");
  });

  it("quem NÃO atende cliente não recebe ficha de cliente nenhum", () => {
    /* A Mel enxerga a loja inteira; ficha de cliente é da Luna. Misturar as
     * duas faz a supervisora falar de cliente que não é assunto dela. */
    expect(conector).toMatch(/agente\.atende_cliente \? fichaDe\(env, customerId\) : Promise\.resolve\(\[\]\)/);
  });
});
