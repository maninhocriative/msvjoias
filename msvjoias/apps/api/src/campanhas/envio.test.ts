import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { D1DeTeste } from "../rotinas/d1-de-teste";
import { rodarCampanhas } from "./envio";
import type { Env } from "../types";

/**
 * O disparo de campanha, contra SQLite de verdade.
 *
 * Cada caso aqui é um jeito conhecido de queimar o número da loja: mandar
 * duas vezes para a mesma pessoa, passar do teto, disparar de madrugada, ou
 * reenviar o que ficou pela metade quando o processo morreu.
 */
let banco: D1DeTeste;
let env: Env;

/** Uma segunda-feira, 10h em Manaus — dentro da janela. */
const DENTRO_DA_JANELA = new Date("2026-12-28T14:00:00.000Z");
let agoraDoTeste = DENTRO_DA_JANELA;

function montar() {
  const d = new D1DeTeste();
  d.exec(`
    CREATE TABLE campaigns (
      id TEXT PRIMARY KEY, nome TEXT NOT NULL, status TEXT NOT NULL,
      mensagem TEXT, teto_por_dia INTEGER DEFAULT 30,
      total_enviado INTEGER NOT NULL DEFAULT 0, updated_at TEXT
    );
    CREATE TABLE campaign_targets (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, customer_id TEXT,
      phone TEXT NOT NULL, nome TEXT, status TEXT NOT NULL DEFAULT 'previsto',
      motivo TEXT, outbox_id TEXT, sent_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT
    );
    CREATE TABLE campaign_policy (
      id INTEGER PRIMARY KEY, intervalo_minimo_dias INTEGER, teto_dia INTEGER,
      hora_inicio INTEGER, hora_fim INTEGER, dias_semana TEXT, updated_at TEXT
    );
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY, channel TEXT, channel_conversation_id TEXT,
      channel_customer_id TEXT, customer_name TEXT, status TEXT,
      interna INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT,
      phone_key TEXT
    );
    /* O gatilho da produção vem junto de propósito: sem ele o teste passaria
     * com uma chave que o código preenche na mão, e a produção depende do
     * banco preencher. Dois comportamentos diferentes para a mesma coisa é um
     * que vai ficar errado. */
    CREATE TRIGGER conversas_chave_ins AFTER INSERT ON conversations
    WHEN NEW.channel_customer_id IS NOT NULL
    BEGIN
      UPDATE conversations SET phone_key = CASE
        WHEN NEW.channel_customer_id LIKE '55%' AND LENGTH(NEW.channel_customer_id) = 13
             AND substr(NEW.channel_customer_id, 5, 1) = '9'
        THEN substr(NEW.channel_customer_id, 1, 4) || substr(NEW.channel_customer_id, 6)
        ELSE NEW.channel_customer_id END
      WHERE id = NEW.id;
    END;
    CREATE TABLE outbox_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, channel TEXT,
      to_channel_customer_id TEXT, message_type TEXT, body TEXT,
      status TEXT, attempts INTEGER, scheduled_for TEXT,
      created_at TEXT, updated_at TEXT
    );
    CREATE TABLE marketing_contacts (
      id TEXT PRIMARY KEY, phone TEXT, campaign_id TEXT, sent_at TEXT
    );

    INSERT INTO campaign_policy VALUES (1, 30, 60, 9, 20, '1,2,3,4,5,6', '2026-12-28');
    INSERT INTO campaigns (id, nome, status, mensagem, updated_at)
      VALUES ('c1', 'Volta de fim de ano', 'aprovada', 'Oi! Chegaram pecas novas.', '2026-12-28');
  `);
  return d;
}

function alvo(id: string, phone: string, status = "previsto") {
  banco.exec(`INSERT INTO campaign_targets (id, campaign_id, phone, nome, status, created_at)
              VALUES ('${id}', 'c1', '${phone}', 'Cliente', '${status}', '2026-12-28T10:00:00Z')`);
}

const contar = (sql: string) => banco.db.prepare(sql).get() as any;

beforeEach(() => {
  banco = montar();
  env = { DB: banco } as unknown as Env;
  agoraDoTeste = DENTRO_DA_JANELA;
  vi.setSystemTime(DENTRO_DA_JANELA);
});

afterAll(() => vi.useRealTimers());

describe("disparo de campanha", () => {
  it("manda um alvo e registra tudo numa vez só", async () => {
    alvo("t1", "5592999990001");
    const r = await rodarCampanhas(env, agoraDoTeste);

    expect(r).toMatchObject({ enviou: true, para: "5592999990001" });
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(1);
    expect(contar("SELECT status FROM campaign_targets WHERE id='t1'").status).toBe("enviado");
    expect(contar("SELECT total_enviado t FROM campaigns WHERE id='c1'").t).toBe(1);
    /* O registro do contato é o que impede a próxima campanha de escrever
     * de novo para quem acabou de receber. */
    expect(contar("SELECT COUNT(*) n FROM marketing_contacts").n).toBe(1);
  });

  it("um por ciclo: não despeja a lista de uma vez", async () => {
    /* Mandar tudo e deixar a fila do gateway segurar funcionaria — até o
     * dia em que a fila falhar, e aí é disparo em massa num número só. */
    alvo("t1", "5592999990001");
    alvo("t2", "5592999990002");
    alvo("t3", "5592999990003");

    await rodarCampanhas(env, agoraDoTeste);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(1);
  });

  it("duas rodadas ao mesmo tempo não pegam o mesmo alvo", async () => {
    alvo("t1", "5592999990001");
    alvo("t2", "5592999990002");

    await Promise.all([rodarCampanhas(env, agoraDoTeste), rodarCampanhas(env, agoraDoTeste)]);

    const porAlvo = banco.db.prepare(
      "SELECT to_channel_customer_id AS phone, COUNT(*) n FROM outbox_messages GROUP BY to_channel_customer_id",
    ).all() as any[];
    for (const linha of porAlvo) expect(linha.n).toBe(1);
  });

  it("não manda de madrugada", async () => {
    alvo("t1", "5592999990001");
    agoraDoTeste = new Date("2026-12-28T07:00:00.000Z"); // 3h em Manaus

    const r = await rodarCampanhas(env, agoraDoTeste);
    expect(r.enviou).toBe(false);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(0);
  });

  it("para ao bater o teto do dia", async () => {
    banco.exec("UPDATE campaign_policy SET teto_dia = 1 WHERE id = 1");
    alvo("t1", "5592999990001");
    alvo("t2", "5592999990002");

    await rodarCampanhas(env, agoraDoTeste);
    const segunda = await rodarCampanhas(env, agoraDoTeste);

    expect(segunda.enviou).toBe(false);
    expect((segunda as any).motivo).toContain("teto do dia");
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(1);
  });

  it("campanha não aprovada não sai", async () => {
    /* Criar e aprovar são dois gestos: quem cria está escrevendo, quem
     * aprova está decidindo mandar para gente de verdade. */
    banco.exec("UPDATE campaigns SET status = 'rascunho' WHERE id = 'c1'");
    alvo("t1", "5592999990001");

    expect((await rodarCampanhas(env, agoraDoTeste)).enviou).toBe(false);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(0);
  });

  it("alvo deixado em 'enviando' não é reenviado sozinho", async () => {
    /* O processo morreu no meio do envio anterior. Na dúvida, não repete:
     * mandar duas vezes é o que faz a pessoa bloquear o número. */
    alvo("t1", "5592999990001", "enviando");

    const r = await rodarCampanhas(env, agoraDoTeste);
    expect(r.enviou).toBe(false);
    expect(contar("SELECT COUNT(*) n FROM outbox_messages").n).toBe(0);
  });

  it("campanha sem mensagem falha o alvo em vez de mandar vazio", async () => {
    banco.exec("UPDATE campaigns SET mensagem = NULL WHERE id = 'c1'");
    alvo("t1", "5592999990001");

    const r = await rodarCampanhas(env, agoraDoTeste);
    expect(r.enviou).toBe(false);
    expect(contar("SELECT status FROM campaign_targets WHERE id='t1'").status).toBe("falhou");
  });

  it("reaproveita a conversa que já existe, em vez de criar outra", async () => {
    banco.exec(`INSERT INTO conversations (id, channel, channel_customer_id, status, interna)
                VALUES ('conv-ja-existe', 'whatsapp', '5592999990001', 'open', 0)`);
    alvo("t1", "5592999990001");

    await rodarCampanhas(env, agoraDoTeste);
    expect(contar("SELECT COUNT(*) n FROM conversations").n).toBe(1);
    expect(contar("SELECT conversation_id c FROM outbox_messages").c).toBe("conv-ja-existe");
  });

  it("a campanha encerra sozinha quando a lista acaba", async () => {
    /* Sem isso ela fica 'aprovada' para sempre e ninguém sabe se terminou
     * ou travou. */
    alvo("t1", "5592999990001");
    await rodarCampanhas(env, agoraDoTeste);

    expect(contar("SELECT status FROM campaigns WHERE id='c1'").status).toBe("concluida");
  });
});
