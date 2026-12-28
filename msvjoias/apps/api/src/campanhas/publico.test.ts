import { describe, expect, it } from "vitest";
import { dentroDaJanela, resumirPublico, type Candidato, type Politica } from "./publico";

/**
 * As travas da campanha.
 *
 * A base da loja tem 2.005 contatos parados há mais de 90 dias, importados
 * do sistema antigo. Disparar para eles é como o número é perdido: quem
 * nunca falou com a loja responde "quem é você?" ou denuncia como spam.
 *
 * Cada caso aqui é um jeito conhecido de queimar o número ou irritar quem
 * já é cliente.
 */

const politica: Politica = {
  intervalo_minimo_dias: 30, teto_dia: 60,
  hora_inicio: 9, hora_fim: 20, dias_semana: "1,2,3,4,5,6",
};

/** Um instante em Manaus (UTC-4) virado em Date UTC. */
function emManaus(dia: string, hora: number): Date {
  return new Date(`${dia}T${String(hora + 4).padStart(2, "0")}:00:00.000Z`);
}

describe("janela de horario, no fuso de Manaus", () => {
  // 2026-12-28 é uma segunda-feira
  it("deixa passar dentro do horario comercial", () => {
    expect(dentroDaJanela(politica, emManaus("2026-12-28", 10)).ok).toBe(true);
    expect(dentroDaJanela(politica, emManaus("2026-12-28", 19)).ok).toBe(true);
  });

  it("barra de madrugada", () => {
    // mensagem de loja às 3h faz a pessoa bloquear o número
    const r = dentroDaJanela(politica, emManaus("2026-12-28", 3));
    expect(r.ok).toBe(false);
    expect(r.motivo).toContain("Fora da janela");
  });

  it("barra antes de abrir e depois de fechar", () => {
    expect(dentroDaJanela(politica, emManaus("2026-12-28", 8)).ok).toBe(false);
    expect(dentroDaJanela(politica, emManaus("2026-12-28", 20)).ok).toBe(false);
  });

  it("a conta e no fuso de Manaus, nao no do servidor", () => {
    /* 2026-12-28 23:00 UTC = 19h em Manaus: hora boa.
     * Se a conta fosse em UTC, isto seria barrado como "23h". */
    expect(dentroDaJanela(politica, new Date("2026-12-28T23:00:00.000Z")).ok).toBe(true);

    /* 2026-12-28 12:00 UTC = 8h em Manaus: cedo demais.
     * Em UTC pareceria meio-dia, horário perfeito — e a mensagem sairia
     * antes de a loja abrir. */
    expect(dentroDaJanela(politica, new Date("2026-12-28T12:00:00.000Z")).ok).toBe(false);
  });

  it("respeita o dia da semana", () => {
    // 2026-12-27 é domingo, fora de "1,2,3,4,5,6"
    const r = dentroDaJanela(politica, emManaus("2026-12-27", 10));
    expect(r.ok).toBe(false);
    expect(r.motivo).toContain("não é dia de campanha");
  });

  it("domingo liberado quando a politica permite", () => {
    const comDomingo = { ...politica, dias_semana: "1,2,3,4,5,6,7" };
    expect(dentroDaJanela(comDomingo, emManaus("2026-12-27", 10)).ok).toBe(true);
  });
});

describe("resumo do publico", () => {
  const base: Candidato[] = [
    { customer_id: "1", phone: "5592900000001", nome: "A", ultima_interacao: null, recusa: null },
    { customer_id: "2", phone: "5592900000002", nome: "B", ultima_interacao: null, recusa: "Pediu para não receber campanhas." },
    { customer_id: "3", phone: "5592900000003", nome: "C", ultima_interacao: null, recusa: "Recebeu campanha há pouco; faltam 6 dias." },
    { customer_id: "4", phone: "5592900000004", nome: "D", ultima_interacao: null, recusa: "Recebeu campanha há pouco; faltam 21 dias." },
    { customer_id: "5", phone: "5592900000005", nome: "E", ultima_interacao: null, recusa: null },
  ];

  it("conta quem recebe e quem nao", () => {
    const r = resumirPublico(base);
    expect(r.total).toBe(5);
    expect(r.vao_receber).toBe(2);
    expect(r.recusados).toBe(3);
  });

  it("agrupa motivos que so diferem no numero de dias", () => {
    // senão a tela mostraria 40 motivos distintos que são o mesmo motivo
    const r = resumirPublico(base);
    const frequencia = r.por_motivo.find((m) => m.motivo.includes("X dias"));
    expect(frequencia?.quantos).toBe(2);
  });

  it("ordena do motivo mais comum para o menos", () => {
    const r = resumirPublico(base);
    expect(r.por_motivo[0].quantos).toBeGreaterThanOrEqual(r.por_motivo[1].quantos);
  });

  it("publico vazio nao quebra a conta", () => {
    const r = resumirPublico([]);
    expect(r).toEqual({ total: 0, vao_receber: 0, recusados: 0, por_motivo: [] });
  });
});
