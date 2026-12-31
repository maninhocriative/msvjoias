import { beforeEach, describe, expect, it, vi } from "vitest";
import { D1DeTeste } from "../rotinas/d1-de-teste";
import { vigiarONumero } from "./vigia";
import type { Env } from "../types";

/**
 * O vigia inteiro, contra SQLite de verdade.
 *
 * O primeiro caso é o que custou a conta em 29/12/2026. Os outros são o
 * avesso: situações normais que NÃO podem derrubar o número, porque um
 * vigia que desliga à toa é pior que vigia nenhum — alguém o desativa na
 * primeira semana.
 */
let banco: D1DeTeste;
let env: Env;
let desligou: number;

/** 18h em Manaus. */
const AGORA = new Date("2026-12-30T22:00:00.000Z");

const desconectar = async () => { desligou += 1; };

function montar() {
  const d = new D1DeTeste();
  d.exec(`
    CREATE TABLE outbox_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT, channel TEXT,
      to_channel_customer_id TEXT, message_type TEXT, body TEXT,
      status TEXT, last_error TEXT, attempts INTEGER,
      scheduled_for TEXT, created_at TEXT, updated_at TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY, conversation_id TEXT, channel TEXT, direction TEXT,
      sender_type TEXT, body TEXT, created_at TEXT
    );
    CREATE TABLE whatsapp_connection_log (
      id TEXT PRIMARY KEY, estado TEXT, codigo INTEGER, decisao TEXT,
      seguidas INTEGER, telefone TEXT, instancia TEXT, detalhe TEXT,
      created_at TEXT
    );
    CREATE TABLE numero_vigia (
      id TEXT PRIMARY KEY, sinal TEXT, gravidade TEXT, detalhe TEXT,
      quantidade INTEGER, desligou INTEGER, created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  return d;
}

/** Põe uma mensagem na fila, em determinada hora de Manaus. */
function naFila(horaManaus: number, texto: string, para = "5592999990001", id: string = crypto.randomUUID()) {
  const utc = String((horaManaus + 4) % 24).padStart(2, "0");
  const dia = horaManaus + 4 >= 24 ? "31" : "30";
  banco.exec(`INSERT INTO outbox_messages (id, conversation_id, to_channel_customer_id, body, status, created_at)
              VALUES ('${id}', 'conv-1', '${para}', '${texto.replace(/'/g, "''")}', 'pending',
                      '2026-12-${dia}T${utc}:00:00.000Z')`);
}

const contar = (sql: string) => (banco.db.prepare(sql).get() as any);

beforeEach(() => {
  banco = montar();
  env = { DB: banco } as unknown as Env;
  desligou = 0;
});

describe("o caso que custou a conta", () => {
  it("avisos repetidos madrugada adentro desligam o número", async () => {
    for (const h of [21, 23, 1, 3, 5, 7]) {
      naFila(h, `Precisa de voce agora: ninguem respondeu ha ${h}h`, "5592984078295");
    }

    const r = await vigiarONumero(env, desconectar, AGORA);

    expect(r.desligou).toBe(true);
    expect(desligou).toBe(1);
    expect(r.sinais.map((s) => s.sinal)).toContain("fora_de_hora");
  });

  it("trava a fila ANTES de desligar", async () => {
    /* Desconectar sem travar deixa a fila cheia: o número volta, a fila
     * esvazia de uma vez, e aí sim vira a rajada que evitávamos. */
    for (const h of [1, 2, 3]) naFila(h, "mesma coisa de sempre");

    await vigiarONumero(env, desconectar, AGORA);

    expect(contar("SELECT COUNT(*) n FROM outbox_messages WHERE status='pending'").n).toBe(0);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages WHERE status='failed'").n).toBe(3);
  });

  it("reconexão demais é vista mesmo com o número já fora", async () => {
    for (let i = 0; i < 16; i++) {
      banco.exec(`INSERT INTO whatsapp_connection_log (id, estado, created_at)
                  VALUES ('q${i}', 'desconectado', '2026-12-30 21:${String(i).padStart(2, "0")}:00')`);
    }

    const r = await vigiarONumero(env, desconectar, AGORA);
    /* Quem está em loop passa a maior parte do tempo desconectado: parar de
     * olhar aí seria ficar cego justamente no caso que mais importa. Não há
     * o que desligar, mas o sinal fica registrado. */
    expect(r.sinais.map((s) => s.sinal)).toContain("reconexao");
    expect(r.desligou).toBe(false);
  });

  it("deixa rastro do que viu e do que fez", async () => {
    /* Sem registro, "o WhatsApp caiu sozinho" é indistinguível de "o
     * sistema se protegeu". */
    for (const h of [1, 2, 3]) naFila(h, "repetida");

    await vigiarONumero(env, desconectar, AGORA);

    const anotado = contar("SELECT COUNT(*) n, MAX(desligou) d FROM numero_vigia");
    expect(anotado.n).toBeGreaterThan(0);
    expect(anotado.d).toBe(1);
  });
});

describe("o que NÃO pode desligar o número", () => {
  it("dia de trabalho normal não desliga nada", async () => {
    [9, 11, 14, 17].forEach((h, i) => naFila(h, `Oi, tudo bem ${i}`, `55929999900${i}`));

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(false);
    expect(desligou).toBe(0);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages WHERE status='pending'").n).toBe(4);
  });

  it("atendente respondendo rápido não é robô", async () => {
    /* A mensagem escrita por uma pessoa fica gravada com sender_type
     * 'human'; o vigia tira essas da conta. */
    for (let i = 0; i < 10; i++) {
      const id = `m${i}`;
      naFila(17, `resposta na mao ${i}`, "5592999990001", id);
      banco.exec(`INSERT INTO messages (id, conversation_id, direction, sender_type, body, created_at)
                  VALUES ('msg-${id}', 'conv-1', 'outbound', 'human', 'resposta na mao ${i}', '2026-12-30T21:00:00Z')`);
    }

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(false);
  });

  it("fila vazia não gera sinal nenhum", async () => {
    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.sinais).toEqual([]);
    expect(contar("SELECT COUNT(*) n FROM numero_vigia").n).toBe(0);
  });

  it("sinal leve anota mas não desliga", async () => {
    for (let i = 0; i < 85; i++) {
      naFila(9 + (i % 8), `mensagem diferente numero ${i}`, `5592${String(i).padStart(9, "0")}`);
    }

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(false);
    expect(desligou).toBe(0);
    expect(contar("SELECT COUNT(*) n FROM numero_vigia").n).toBeGreaterThan(0);
  });
});

describe("quando o desligamento falha", () => {
  it("a fila continua travada mesmo se o gateway não responder", async () => {
    /* O gateway pode estar fora do ar. A fila travada é o que impede o
     * estrago quando ele voltar. */
    for (const h of [1, 2, 3]) naFila(h, "repetida");

    const r = await vigiarONumero(env, async () => { throw new Error("gateway fora"); }, AGORA);

    expect(r.desligou).toBe(true);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages WHERE status='pending'").n).toBe(0);
  });
});

describe("o vigia não pode virar o problema", () => {
  /* Assim que entrou no ar, ele desligou o número a cada cinco minutos:
   * continuava enxergando as últimas 24h, e o estrago que o fez agir seguia
   * dentro da janela. Um número desconectando sozinho de cinco em cinco
   * minutos é, ele mesmo, padrão de robô. */

  it("não desliga o que já está desligado", async () => {
    banco.exec(`INSERT INTO whatsapp_connection_log (id, estado, created_at)
                VALUES ('c1', 'desconectado', '2026-12-30 21:00:00')`);
    for (const h of [1, 2, 3]) naFila(h, "repetida");

    const r = await vigiarONumero(env, desconectar, AGORA);

    expect(r.desligou).toBe(false);
    expect(desligou).toBe(0);
  });

  it("com o número conectado, continua agindo", async () => {
    banco.exec(`INSERT INTO whatsapp_connection_log (id, estado, created_at)
                VALUES ('c1', 'conectado', '2026-12-30 21:00:00')`);
    for (const h of [1, 2, 3]) naFila(h, "repetida");

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(true);
  });

  it("não repete a decisão sobre um episódio já tratado", async () => {
    /* O que já fez o vigia agir uma vez não deve fazê-lo agir de novo. */
    banco.exec(`INSERT INTO whatsapp_connection_log (id, estado, created_at)
                VALUES ('c1', 'conectado', '2026-12-30 21:00:00')`);
    banco.exec(`INSERT INTO numero_vigia (id, sinal, gravidade, detalhe, quantidade, desligou, created_at)
                VALUES ('v1', 'repeticao', 'alto', 'antigo', 3, 1, '2026-12-30 20:00:00')`);

    /* Estes são anteriores ao desligamento: já foram levados em conta. */
    for (const h of [1, 2, 3]) naFila(h, "repetida");

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(false);
  });

  it("mas age sobre o que aconteceu DEPOIS do último desligamento", async () => {
    banco.exec(`INSERT INTO whatsapp_connection_log (id, estado, created_at)
                VALUES ('c1', 'conectado', '2026-12-30 21:00:00')`);
    banco.exec(`INSERT INTO numero_vigia (id, sinal, gravidade, detalhe, quantidade, desligou, created_at)
                VALUES ('v1', 'repeticao', 'alto', 'antigo', 3, 1, '2026-12-30 10:00:00')`);

    /* 13h, 14h e 15h em Manaus = depois das 10h do desligamento. */
    for (const h of [13, 14, 15]) naFila(h, "nova repeticao");

    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(true);
  });

  it("sem histórico de conexão nenhum, segue analisando", async () => {
    /* Sistema recém-instalado não pode nascer cego. */
    for (const h of [1, 2, 3]) naFila(h, "repetida");
    const r = await vigiarONumero(env, desconectar, AGORA);
    expect(r.desligou).toBe(true);
  });
});
