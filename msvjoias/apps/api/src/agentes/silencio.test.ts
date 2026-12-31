import { describe, expect, it } from "vitest";
import { ATE_AMANHA_MIN, PADRAO_MIN, confirmacao, lerPedidoDeSilencio } from "./silencio";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

/**
 * Ele mandou a supervisora parar e ela continuou avisando. Do lado de fora
 * isso é desobediência; por dentro, era comando que não existia. Estes casos
 * usam o jeito como ele escreve de verdade, não comando decorado.
 */
describe("ela entende quando mandam parar", () => {
  it("o jeito como ele falou: não quero mais mensagem", () => {
    const p = lerPedidoDeSilencio("não quero que você me mande mais mensagem");
    expect(p.silenciar).toBe(true);
  });

  it("para de me avisar", () => {
    expect(lerPedidoDeSilencio("para de me avisar").silenciar).toBe(true);
  });

  it("chega de notificação", () => {
    expect(lerPedidoDeSilencio("chega de notificacao").silenciar).toBe(true);
  });

  it("só a palavra silêncio basta", () => {
    expect(lerPedidoDeSilencio("silêncio").silenciar).toBe(true);
  });

  it('"ou amanhã ela me responde" — amanhã vale 12h, não 3', () => {
    const p = lerPedidoDeSilencio("para de me mandar mensagem, só amanhã");
    expect(p.silenciar).toBe(true);
    if (p.silenciar === true) expect(p.minutos).toBe(ATE_AMANHA_MIN);
  });

  it("aceita prazo em horas", () => {
    const p = lerPedidoDeSilencio("para de me avisar por 2 horas");
    if (p.silenciar === true) expect(p.minutos).toBe(120);
    else throw new Error("devia silenciar");
  });

  it("aceita prazo em minutos", () => {
    const p = lerPedidoDeSilencio("nao me avise por 45 minutos");
    if (p.silenciar === true) expect(p.minutos).toBe(45);
    else throw new Error("devia silenciar");
  });

  it("sem prazo, usa o padrão e não fica calada para sempre", () => {
    const p = lerPedidoDeSilencio("para de me mandar mensagem");
    if (p.silenciar === true) expect(p.minutos).toBe(PADRAO_MIN);
    else throw new Error("devia silenciar");
    expect(PADRAO_MIN).toBeLessThanOrEqual(ATE_AMANHA_MIN);
  });

  it("mandar voltar não é entendido como mandar calar", () => {
    /* "pode voltar a me avisar" tem a palavra avisar: sem a ordem certa de
     * leitura, soltar o silêncio ligaria o silêncio de novo. */
    expect(lerPedidoDeSilencio("pode voltar a me avisar").silenciar).toBe("voltar");
  });

  it("pergunta comum não cala ninguém", () => {
    expect(lerPedidoDeSilencio("quem está esperando?").silenciar).toBe(false);
    expect(lerPedidoDeSilencio("vendas de hoje").silenciar).toBe(false);
    expect(lerPedidoDeSilencio("status").silenciar).toBe(false);
    expect(lerPedidoDeSilencio("").silenciar).toBe(false);
  });

  it("a confirmação diz até quando vale e como soltar", () => {
    const t = confirmacao(ATE_AMANHA_MIN, "até amanhã");
    expect(t).toContain("12h");
    expect(t).toContain("pode voltar a avisar");
  });
});

/** A LIGAÇÃO: sem isto a trava existe e não barra nada. */
describe("a ordem de parar está ligada nos dois lados", () => {
  const comandos = soCodigo(fs.readFileSync(path.join(aqui, "comandos.ts"), "utf8"));
  const aviso = soCodigo(fs.readFileSync(path.join(aqui, "aviso.ts"), "utf8"));

  it("ela lê o pedido quando ele escreve", () => {
    expect(comandos).toContain("lerPedidoDeSilencio(texto)");
    expect(comandos).toContain("guardarSilencio(env");
    expect(comandos).toContain("soltarSilencio(env)");
  });

  it("lê a ordem de parar ANTES dos outros comandos", () => {
    /* "para de me mandar status" casaria com o comando de status e ela
     * responderia com um relatório -- o oposto do que ele pediu. */
    const ondeSilencio = comandos.indexOf("lerPedidoDeSilencio");
    const ondeStatus = comandos.indexOf("status|resumo");
    expect(ondeSilencio).toBeGreaterThan(-1);
    expect(ondeStatus).toBeGreaterThan(-1);
    expect(ondeSilencio).toBeLessThan(ondeStatus);
  });

  it("o cron do aviso confere o silêncio antes de avisar", () => {
    expect(aviso).toContain("silencioAtivo(env)");
  });

  it("confere o silêncio ANTES do intervalo e do teto do dia", () => {
    /* A ordem dele vale mais do que qualquer conta nossa. */
    const ondeSilencio = aviso.indexOf("silencioAtivo(env)");
    const ondeIntervalo = aviso.indexOf("intervaloMin(env)");
    expect(ondeSilencio).toBeGreaterThan(-1);
    expect(ondeIntervalo).toBeGreaterThan(-1);
    expect(ondeSilencio).toBeLessThan(ondeIntervalo);
  });

  it("o intervalo sai dos ajustes, com piso de uma hora", () => {
    expect(aviso).toContain("aviso_intervalo_min");
    expect(aviso).toContain("PISO_DO_INTERVALO_MIN");
    expect(aviso).toMatch(/Math\.max\(PISO_DO_INTERVALO_MIN/);
  });
});
