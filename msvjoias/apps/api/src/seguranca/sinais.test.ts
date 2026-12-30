import { describe, expect, it } from "vitest";
import {
  mesmoAssunto, precisaDesligar, sinaisDosEnvios, sinalDeReconexao, type Envio,
} from "./sinais";

/**
 * As regras que decidem desligar o número da loja.
 *
 * O primeiro caso é o que de fato aconteceu em 29/12/2026 e custou a conta.
 * Se este teste parar de passar, a proteção que faltava naquele dia saiu do
 * código.
 */
const AGORA = new Date("2026-12-30T22:00:00.000Z"); // 18h em Manaus

/** Um envio automático em determinada hora de Manaus. */
function envio(horaManaus: number, texto: string, para = "5592999990001"): Envio {
  const utc = (horaManaus + 4 + 24) % 24;
  return { em: new Date(`2026-12-30T${String(utc).padStart(2, "0")}:00:00.000Z`), para, texto, automatica: true };
}

describe("o que aconteceu em 29/12, agora reconhecido", () => {
  it("dez avisos quase idênticos madrugada adentro desligam o número", () => {
    /* Era exatamente isto: "Precisa de você agora: Thiago escreveu e
     * ninguém respondeu há Xh", de hora em hora, das 21h às 8h. */
    const envios = [21, 23, 0, 1, 2, 3, 4, 5, 7, 8].map((h) =>
      envio(h, `Precisa de você agora: ninguém respondeu há ${h}h`, "5592984078295"));

    const sinais = sinaisDosEnvios(envios, AGORA);
    expect(precisaDesligar(sinais)).toBe(true);

    const tipos = sinais.map((s) => s.sinal);
    expect(tipos).toContain("repeticao");
    expect(tipos).toContain("fora_de_hora");
  });

  it("reconectar dezesseis vezes por hora desliga, mesmo sem mandar nada", () => {
    /* A conta foi restringida sem o número quase mandar mensagem: o que
     * pesou foi conectar e cair o dia inteiro. */
    const s = sinalDeReconexao(16);
    expect(s).not.toBeNull();
    expect(s!.gravidade).toBe("alto");
    expect(precisaDesligar([s!])).toBe(true);
  });
});

describe("o que NÃO pode desligar o número", () => {
  it("dia de trabalho normal não dispara nada", () => {
    const envios = [9, 11, 14, 17].map((h, i) => envio(h, `Oi, tudo bem? ${i}`, `55929999900${i}`));
    expect(sinaisDosEnvios(envios, AGORA)).toEqual([]);
  });

  it("mensagem escrita por uma pessoa não conta", () => {
    /* Atendente respondendo rápido no balcão não é robô — e travar isso
     * seria pior que o problema. */
    const mao: Envio[] = Array.from({ length: 20 }, (_, i) => ({
      em: new Date(AGORA.getTime() - i * 1000),
      para: "5592999990001",
      texto: "resposta do atendente",
      automatica: false,
    }));
    expect(sinaisDosEnvios(mao, AGORA)).toEqual([]);
  });

  it("a mesma mensagem para pessoas diferentes é campanha, não repetição", () => {
    const envios = [9, 10, 11].map((h, i) => envio(h, "Chegaram peças novas!", `55929999900${i}`));
    expect(sinaisDosEnvios(envios, AGORA).map((s) => s.sinal)).not.toContain("repeticao");
  });

  it("duas iguais para o mesmo contato ainda passam; três não", () => {
    const duas = [9, 11].map((h) => envio(h, "Oi! Viu as novidades?"));
    expect(sinaisDosEnvios(duas, AGORA).map((s) => s.sinal)).not.toContain("repeticao");

    const tres = [9, 11, 14].map((h) => envio(h, "Oi! Viu as novidades?"));
    expect(sinaisDosEnvios(tres, AGORA).map((s) => s.sinal)).toContain("repeticao");
  });
});

describe("rajada", () => {
  it("seis mensagens em dez minutos é rajada", () => {
    const envios: Envio[] = Array.from({ length: 6 }, (_, i) => ({
      em: new Date(AGORA.getTime() - i * 60_000),
      para: `55929999900${i}`,
      texto: `mensagem ${i}`,
      automatica: true,
    }));
    const sinais = sinaisDosEnvios(envios, AGORA);
    expect(sinais.map((s) => s.sinal)).toContain("rajada");
    expect(precisaDesligar(sinais)).toBe(true);
  });

  it("as mesmas seis espalhadas pelo dia não são rajada", () => {
    const envios = [9, 10, 11, 13, 15, 17].map((h, i) => envio(h, `mensagem ${i}`, `55929999900${i}`));
    expect(sinaisDosEnvios(envios, AGORA).map((s) => s.sinal)).not.toContain("rajada");
  });
});

describe("o mesmo assunto, escrito de outro jeito", () => {
  it("ignora o número que muda sozinho", () => {
    /* "há 3h" e "há 4h" são o MESMO aviso: foi assim que dez repetições
     * passaram por novidade. */
    expect(mesmoAssunto("ninguém respondeu há 3h", "ninguém respondeu há 4h")).toBe(true);
  });

  it("ignora acento e caixa", () => {
    expect(mesmoAssunto("Está esperando", "esta esperando")).toBe(true);
  });

  it("não acha que tudo é igual", () => {
    expect(mesmoAssunto("cliente esperando", "venda fechada")).toBe(false);
  });
});

describe("o que só anota, sem desligar", () => {
  it("passar do teto diário anota mas não desliga sozinho", () => {
    /* Volume alto num dia movimentado pode ser legítimo. Sozinho não prova
     * nada; somado ao resto, conta. */
    const envios: Envio[] = Array.from({ length: 90 }, (_, i) => ({
      em: new Date(AGORA.getTime() - i * 10 * 60_000),
      para: `5592${String(i).padStart(9, "0")}`,
      texto: `mensagem diferente ${i}`,
      automatica: true,
    }));
    const sinais = sinaisDosEnvios(envios, AGORA).filter((s) => s.sinal === "teto_diario");
    expect(sinais).toHaveLength(1);
    expect(sinais[0]!.gravidade).toBe("baixo");
    expect(precisaDesligar(sinais)).toBe(false);
  });

  it("reconexão dentro do normal não aponta nada", () => {
    expect(sinalDeReconexao(3)).toBeNull();
    expect(sinalDeReconexao(12)).toBeNull();
  });
});

describe("o relato para quem vai olhar depois", () => {
  it("devolve TODOS os sinais, não só o primeiro", () => {
    /* Quem investiga precisa saber tudo o que estava acontecendo, e não só
     * o que disparou o desligamento. */
    const envios = [2, 3, 4].map((h) => envio(h, "mesma coisa de sempre"));
    const sinais = sinaisDosEnvios(envios, AGORA);
    expect(sinais.length).toBeGreaterThanOrEqual(2);
  });

  it("cada sinal diz o número do que viu", () => {
    const s = sinalDeReconexao(16)!;
    expect(s.quantidade).toBe(16);
    expect(s.detalhe).toContain("16");
  });
});
