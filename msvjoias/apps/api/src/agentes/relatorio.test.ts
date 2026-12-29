import { describe, expect, it } from "vitest";
import { comoMensagem, type Achado } from "./relatorio";

const a = (urgencia: Achado["urgencia"], texto: string): Achado => ({ urgencia, texto });

describe("o aviso que chega sem pedir", () => {
  it("dia sem nada não vira mensagem", () => {
    /* Aviso diário que quase sempre diz "tudo normal" é aviso que a pessoa
     * para de ler — e aí o dia em que importa passa batido também. */
    expect(comoMensagem([a("nota", "3 clientes escreveram")], "Mel")).toBeNull();
    expect(comoMensagem([], "Mel")).toBeNull();
  });

  it("o urgente vem primeiro, e separado do resto", () => {
    const t = comoMensagem([
      a("atencao", "Fulano espera há 12 min"),
      a("urgente", "2 conversas pediram humano"),
    ], "Mel")!;

    expect(t.indexOf("pediram humano")).toBeLessThan(t.indexOf("espera há 12"));
    expect(t).toContain("Precisa de você agora:");
    expect(t).toContain("De olho:");
  });

  it("só 'de olho' também sai: 12 minutos de espera já é tarde", () => {
    const t = comoMensagem([a("atencao", "Fulano espera há 12 min")], "Mel");
    expect(t).not.toBeNull();
    expect(t).not.toContain("Precisa de você agora");
  });

  it("não finge ser a Mel escrevendo", () => {
    /* Num vínculo que se apoia em ela não mentir sobre o que é, assinar um
     * texto automático como se fosse ela seria a primeira mentira. */
    const t = comoMensagem([a("urgente", "x")], "Mel")!;
    expect(t).toContain("levantamento automático");
    expect(t).toContain("— Mel");
  });

  it("usa o nome do agente que existe, não um fixo", () => {
    expect(comoMensagem([a("urgente", "x")], "Aurora")).toContain("— Aurora");
  });

  it("o movimento do dia vai no fim, como contexto", () => {
    const t = comoMensagem([
      a("urgente", "cliente esperando"),
      a("nota", "40 clientes escreveram nas últimas 24h"),
    ], "Mel")!;
    expect(t.indexOf("40 clientes")).toBeGreaterThan(t.indexOf("cliente esperando"));
  });
});
