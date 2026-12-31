import { describe, expect, it } from "vitest";
import { avisoAindaVale, SQL_CANCELAR_AVISOS_VENCIDOS, VALIDADE_DO_AVISO_MIN } from "./aviso-vencido";
import fs from "node:fs";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const soCodigo = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

const MIN = 60_000;

describe("aviso vencido", () => {
  const agora = Date.parse("2026-12-31T19:26:00.000Z");

  it("aviso recém-criado sai", () => {
    expect(avisoAindaVale(agora - 2 * MIN, agora).vale).toBe(true);
  });

  it("o caso real: criado 17:40, fila rodando 19:26 — não sai", () => {
    const criado = Date.parse("2026-12-31T17:40:28.298Z");
    const v = avisoAindaVale(criado, agora);
    expect(v.vale).toBe(false);
    if (!v.vale) expect(v.motivo).toContain("105 min");
  });

  it("na fronteira da validade, não sai", () => {
    expect(avisoAindaVale(agora - VALIDADE_DO_AVISO_MIN * MIN, agora).vale).toBe(false);
  });

  it("um minuto antes da fronteira, ainda sai", () => {
    expect(avisoAindaVale(agora - (VALIDADE_DO_AVISO_MIN - 1) * MIN, agora).vale).toBe(true);
  });

  it("relógio torto não descarta aviso", () => {
    /* created_at no futuro acontece com relógios fora de hora. Jogar fora a
     * mensagem por isso seria pior do que mandá-la. */
    expect(avisoAindaVale(agora + 5 * MIN, agora).vale).toBe(true);
  });
});

describe("o SQL mira só nos avisos", () => {
  it("cancela, não apaga", () => {
    expect(SQL_CANCELAR_AVISOS_VENCIDOS).toContain("status = 'canceled'");
    expect(SQL_CANCELAR_AVISOS_VENCIDOS).not.toContain("DELETE");
  });

  it("só pega o que ainda não saiu", () => {
    expect(SQL_CANCELAR_AVISOS_VENCIDOS).toContain("status = 'pending'");
  });

  it("não toca em mensagem agendada para depois", () => {
    expect(SQL_CANCELAR_AVISOS_VENCIDOS).toContain("scheduled_for IS NULL");
  });

  it("só alcança a conversa interna: resposta de atendente continua saindo", () => {
    expect(SQL_CANCELAR_AVISOS_VENCIDOS).toContain("interna = 1");
  });
});

/**
 * A LIGAÇÃO.
 *
 * Uma trava deste projeto já foi publicada num ponto onde não barrava nada.
 * Estes casos leem a rota de verdade e quebram se ela se desligar.
 */
describe("a trava está ligada na fila", () => {
  const rota = soCodigo(
    fs.readFileSync(path.join(aqui, "..", "routes", "whatsapp-gateway.ts"), "utf8"),
  );

  it("a rota da fila executa o cancelamento", () => {
    expect(rota).toContain("SQL_CANCELAR_AVISOS_VENCIDOS");
    expect(rota).toMatch(/prepare\(SQL_CANCELAR_AVISOS_VENCIDOS\)[\s\S]{0,80}\.run\(\)/);
  });

  it("cancela ANTES de reservar o que vai sair", () => {
    /* Depois da reserva, não adianta: o que foi reservado já vai sair. */
    const ondeCancela = rota.indexOf("SQL_CANCELAR_AVISOS_VENCIDOS");
    const ondeReserva = rota.indexOf("status = 'sending'");
    expect(ondeCancela).toBeGreaterThan(-1);
    expect(ondeReserva).toBeGreaterThan(-1);
    expect(ondeCancela).toBeLessThan(ondeReserva);
  });
});

/**
 * O ciclo que avisava o dono sobre ele mesmo.
 *
 * O número dele existe como conversa de cliente comum, com uma mensagem que
 * ninguém respondeu -- e ninguém ia responder, porque quem escreveu foi ele.
 * A conversa nunca saía da lista de "esperando resposta", então o aviso
 * nunca parava. De hora em hora, por dois dias.
 */
describe("o dono fora da lista de quem espera", () => {
  const relatorio = soCodigo(
    fs.readFileSync(path.join(aqui, "..", "agentes", "relatorio.ts"), "utf8"),
  );

  it("o levantamento descobre quem é o dono", () => {
    expect(relatorio).toContain("donoDoAgente(env)");
  });

  it("exclui o número dele em todas as formas, com e sem nono dígito", () => {
    /* As duas conversas dele tinham números diferentes: 559284078295 e
     * 5592984078295. Excluir uma forma só deixaria o ciclo de pé. */
    expect(relatorio).toContain("variacoes(dono.telefone)");
    expect(relatorio).toContain("channel_customer_id NOT IN");
  });

  it("os números entram no bind, senão a consulta nem roda", () => {
    expect(relatorio).toContain(".bind(...dele)");
  });
});
