import { describe, expect, it } from "vitest";
import { TETO, comoEscrever, diaEmManaus, oQueFazerAgora, periodo } from "./resumos";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");
const ler = (f: string) => soCodigo(fs.readFileSync(path.join(aqui, f), "utf8"));

/** Manaus é UTC-4: o dia de lá não é o dia do servidor. */
describe("o dia é o de Manaus", () => {
  it("2h UTC ainda é o dia anterior lá", () => {
    expect(diaEmManaus(new Date("2027-01-02T02:00:00Z"))).toBe("2027-01-01");
  });

  it("5h UTC já virou", () => {
    expect(diaEmManaus(new Date("2027-01-02T05:00:00Z"))).toBe("2027-01-02");
  });
});

describe("quando cada resumo é feito", () => {
  const em = (iso: string) => oQueFazerAgora(new Date(iso));

  it("o dia fecha às 23h de Manaus", () => {
    /* Mais cedo perde a noite; mais tarde ele já dormiu. */
    const f = em("2027-01-01T03:00:00Z"); // 23h em Manaus
    expect(f.some((x) => x.tipo === "dia")).toBe(true);
  });

  it("no meio da tarde não faz nada", () => {
    expect(em("2027-01-01T18:00:00Z")).toEqual([]);
  });

  it("a semana sai na madrugada de segunda", () => {
    /* 2027-01-04 é uma segunda. 1h em Manaus = 5h UTC. */
    const f = em("2027-01-04T05:00:00Z");
    expect(f.some((x) => x.tipo === "semana")).toBe(true);
  });

  it("o mês sai na madrugada do dia 1", () => {
    const f = em("2027-02-01T05:00:00Z");
    expect(f.some((x) => x.tipo === "mes")).toBe(true);
  });

  it("o ano sai só em 1 de janeiro, junto com o mês", () => {
    const jan = em("2027-01-01T05:00:00Z");
    expect(jan.some((x) => x.tipo === "ano")).toBe(true);
    const fev = em("2027-02-01T05:00:00Z");
    expect(fev.some((x) => x.tipo === "ano")).toBe(false);
  });

  it("semana, mês e ano olham o dia que ACABOU", () => {
    const f = em("2027-02-01T05:00:00Z");
    expect(f.find((x) => x.tipo === "mes")?.dia).toBe("2027-01-31");
  });
});

describe("o período de cada um", () => {
  it("o dia tem 24 horas", () => {
    const p = periodo("dia", "2027-01-01");
    const horas = (Date.parse(p.ate) - Date.parse(p.de)) / 3_600_000;
    expect(horas).toBe(24);
  });

  it("a semana tem 7 dias", () => {
    const p = periodo("semana", "2027-01-07");
    const dias = (Date.parse(p.ate) - Date.parse(p.de)) / 86_400_000;
    expect(dias).toBe(7);
  });

  it("começa às 4h UTC, que é meia-noite em Manaus", () => {
    expect(periodo("dia", "2027-01-01").de).toBe("2027-01-01T04:00:00.000Z");
  });
});

/**
 * A regra que o documento repete: toda frase precisa ter de onde saiu.
 * Resumo com frase inventada é pior que resumo nenhum -- ele passa a
 * desconfiar de tudo.
 */
describe("o resumo não inventa", () => {
  const fatos = [{ texto: "ele fechou a aliança da Ana", fonte: "diário de 2027-01-01" }];

  it("manda não acrescentar nada fora da lista", () => {
    const p = comoEscrever("dia", "2027-01-01", fatos);
    expect(p).toContain("Não acrescente nada que não");
    expect(p).toContain("frase sem fonte não entra");
  });

  it("cada fato vai com a fonte à vista", () => {
    expect(comoEscrever("dia", "2027-01-01", fatos)).toContain("[diário de 2027-01-01]");
  });

  it("poucos fatos, resumo curto: não manda encher", () => {
    expect(comoEscrever("dia", "2027-01-01", fatos)).toContain("Não encha");
  });

  it("cada tipo tem o seu teto", () => {
    expect(TETO.dia).toBeLessThan(TETO.ano);
    expect(comoEscrever("ano", "2027-01-01", fatos)).toContain(String(TETO.ano));
  });
});

describe("não gasta duas vezes", () => {
  const motor = ler("resumos-motor.ts");

  it("confere se já foi feito ANTES de chamar a IA", () => {
    /* O cron passa doze vezes na hora marcada. Sem isto, doze chamadas
     * pagas para escrever o mesmo resumo. */
    const ondeConfere = motor.indexOf("FROM agent_resumos WHERE agent_id");
    const ondePensa = motor.indexOf("await pensar(");
    expect(ondeConfere).toBeGreaterThan(-1);
    expect(ondeConfere).toBeLessThan(ondePensa);
  });

  it("sem fato no período, não chama a IA", () => {
    const ondeFatos = motor.indexOf("if (!fatos.length)");
    expect(ondeFatos).toBeGreaterThan(-1);
    expect(ondeFatos).toBeLessThan(motor.indexOf("await pensar("));
  });

  it("guarda um por tipo e por dia: refazer substitui", () => {
    const r = ler("resumos.ts");
    expect(r).toContain("ON CONFLICT(agent_id, tipo, dia) DO UPDATE");
  });
});

/** A LIGAÇÃO: resumo guardado e não lido é espaço ocupado à toa. */
describe("os resumos chegam até ela", () => {
  const l = ler("leitura-da-mel.ts");

  it("a leitura busca os resumos", () => {
    expect(l).toContain("FROM agent_resumos");
  });

  it("traz 7 dias, 4 semanas, 3 meses e o ano", () => {
    expect(l).toContain("'-7 days'");
    expect(l).toContain("'-28 days'");
    expect(l).toContain("'-3 months'");
    expect(l).toContain("OR  tipo = 'ano'");
  });

  it("o mais largo primeiro: ano, mês, semana, dia", () => {
    /* O modelo presta mais atenção no começo; o contexto grande vem antes. */
    expect(l).toContain("WHEN 'ano' THEN 0 WHEN 'mes' THEN 1 WHEN 'semana' THEN 2");
  });

  it("entram no texto que ela segue", () => {
    expect(l).toContain("## O que já passou");
  });

  it("falha ao buscar resumo não derruba a leitura", () => {
    expect(l).toMatch(/FROM agent_resumos[\s\S]{0,900}?catch\(\(\) => \(\{ results: \[\] \}\)\)/);
  });

  it("o cron chama o motor", () => {
    const i = ler(path.join("..", "index.ts"));
    expect(i).toContain("rodarResumos(env)");
  });
});
