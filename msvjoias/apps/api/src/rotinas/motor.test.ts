import { beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../types";
import { montarBanco } from "./d1-de-teste";
import {
  ENVIO_REAL_DESLIGADO, abrirExecucao, aprovarEEnviar, buscarPorId,
  executar, montarContexto, retomar, retratoDaConversa, enviarCardDaRotina, type Redator,
} from "./motor";

/**
 * Os casos que o Thiago pediu para exercitar em homologação:
 * aprovação, evento duplicado, conversa que mudou, falha da IA, e retomada
 * sem duplicar.
 *
 * Rodam contra SQLite de verdade, com o schema que a migração cria.
 */

let env: Env;
let banco: ReturnType<typeof montarBanco>;

const CONVERSA = "conversa-ficticia-1";
const quemAprova = { id: "u1", email: "thiago@msvjoias", podeEnviar: true };

function povoar(extra?: { pausada?: boolean; atendente?: boolean; semNumero?: boolean }) {
  banco.exec(`
    INSERT INTO conversations (id, channel, channel_customer_id, customer_name, stage,
                               human_takeover, automation_paused, last_customer_message_at)
    VALUES ('${CONVERSA}', 'whatsapp', ${extra?.semNumero ? "NULL" : "'5592999990000'"},
            'Cliente de Teste', 'interesse',
            ${extra?.atendente ? 1 : 0}, ${extra?.pausada ? 1 : 0}, '2026-12-27T12:00:00.000Z');
    INSERT INTO messages (id, conversation_id, channel, direction, sender_type, body, message_type, created_at)
    VALUES ('m1', '${CONVERSA}', 'whatsapp', 'inbound', 'customer',
            'Oi, quanto custa a aliança de tungstênio?', 'text', '2026-12-27T12:00:00.000Z');
  `);
}

function mensagemNova(id: string, de: "inbound" | "outbound" = "inbound") {
  banco.exec(`
    INSERT INTO messages (id, conversation_id, channel, direction, sender_type, body, message_type, created_at)
    VALUES ('${id}', '${CONVERSA}', 'whatsapp', '${de}', '${de === "inbound" ? "customer" : "agent"}',
            'mensagem nova', 'text', '2026-12-27T13:00:00.000Z');
  `);
}

beforeEach(() => {
  banco = montarBanco();
  env = { DB: banco } as unknown as Env;
});

describe("a trava desta fase", () => {
  it("o envio real esta desligado", () => {
    // se isto cair, alguem ligou envio real: tem de ser decisao, nao descuido
    expect(ENVIO_REAL_DESLIGADO).toBe(true);
  });

  it("nenhum gatilho nasce ligado", async () => {
    const ligados = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM routine_triggers WHERE enabled = 1",
    ).first<{ n: number }>();
    expect(ligados?.n).toBe(0);
  });

  it("ha gatilhos no catalogo para escolher depois", async () => {
    const todos = await env.DB.prepare("SELECT COUNT(*) AS n FROM routine_triggers").first<{ n: number }>();
    expect(todos?.n).toBeGreaterThanOrEqual(8);
  });
});

describe("evento duplicado", () => {
  beforeEach(() => povoar());

  it("o mesmo evento nao vira duas execucoes", async () => {
    const a = await abrirExecucao(env, { trigger: "manual", eventKey: "evt-1", conversationId: CONVERSA });
    const b = await abrirExecucao(env, { trigger: "manual", eventKey: "evt-1", conversationId: CONVERSA });

    expect(a.criada).toBe(true);
    expect(b.criada).toBe(false);
    expect(b.run.id).toBe(a.run.id);

    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM routine_runs").first<{ n: number }>();
    expect(total?.n).toBe(1);
  });

  it("eventos diferentes criam execucoes diferentes", async () => {
    await abrirExecucao(env, { trigger: "manual", eventKey: "evt-1", conversationId: CONVERSA });
    await abrirExecucao(env, { trigger: "manual", eventKey: "evt-2", conversationId: CONVERSA });
    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM routine_runs").first<{ n: number }>();
    expect(total?.n).toBe(2);
  });
});

describe("o worker e o rascunho", () => {
  beforeEach(() => povoar());

  it("executa e deixa a tarefa esperando aprovacao", async () => {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    const depois = await executar(env, run.id);

    expect(depois.status).toBe("aguardando_aprovacao");
    expect(depois.draft).toContain("tungstênio");
    expect(depois.conversation_fingerprint).toBeTruthy();
  });

  it("a IA so recebe as ultimas mensagens, nao a conversa inteira", async () => {
    for (let i = 0; i < 30; i++) mensagemNova(`extra-${i}`);
    const ctx = await montarContexto(env, CONVERSA, 12);
    expect(ctx?.mensagens.length).toBe(12);
  });

  it("chamar o worker de novo na mesma tarefa nao refaz nada", async () => {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    const primeira = await executar(env, run.id);
    const segunda = await executar(env, run.id);

    // o retorno assincrono atualiza a tarefa pelo id; nao dispara de novo
    expect(segunda.attempts).toBe(primeira.attempts);
    expect(segunda.draft).toBe(primeira.draft);
  });
});

describe("quando a IA falha", () => {
  beforeEach(() => povoar());

  const quebrado: Redator = async () => { throw new Error("modelo fora do ar"); };

  it("a tarefa fica em falhou, com o motivo", async () => {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    const depois = await executar(env, run.id, quebrado);

    expect(depois.status).toBe("falhou");
    expect(depois.error).toContain("modelo fora do ar");
  });

  it("retomar usa a MESMA tarefa, sem criar outra", async () => {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    await executar(env, run.id, quebrado);
    const retomada = await retomar(env, run.id);

    expect(retomada.id).toBe(run.id);
    expect(retomada.status).toBe("aguardando_aprovacao");

    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM routine_runs").first<{ n: number }>();
    expect(total?.n).toBe(1);
    expect(retomada.attempts).toBe(2);
  });
});

describe("aprovacao", () => {
  beforeEach(() => povoar());

  async function ateORascunho() {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    return executar(env, run.id);
  }

  it("aprovada, grava a mensagem como simulada e nao chama o gateway", async () => {
    const run = await ateORascunho();
    const r = await aprovarEEnviar(env, run.id, quemAprova);

    expect(r.ok).toBe(true);
    expect(r.run.status).toBe("enviada");
    expect(r.run.simulated).toBe(1);
    expect(r.run.approved_by).toBe("thiago@msvjoias");

    const msg = await env.DB.prepare(
      "SELECT status, sender_type FROM messages WHERE id = ?",
    ).bind(r.run.sent_message_id).first<any>();
    expect(msg.status).toBe("simulado");
    expect(msg.sender_type).toBe("routine");
  });

  it("sem permissao de enviar, bloqueia e diz por que", async () => {
    const run = await ateORascunho();
    const r = await aprovarEEnviar(env, run.id, { id: "u2", email: "visitante", podeEnviar: false });

    expect(r.ok).toBe(false);
    expect(r.run.status).toBe("bloqueada");
    expect(r.run.blocked_reason).toContain("permissão");
  });

  it("aprovar duas vezes nao envia duas vezes", async () => {
    const run = await ateORascunho();
    await aprovarEEnviar(env, run.id, quemAprova);
    const segunda = await aprovarEEnviar(env, run.id, quemAprova);

    expect(segunda.ok).toBe(true);
    const msgs = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM messages WHERE external_message_id = ?",
    ).bind(`rotina:${run.id}`).first<{ n: number }>();
    expect(msgs?.n).toBe(1);
  });
});

describe("a conversa mudou desde o rascunho", () => {
  beforeEach(() => povoar());

  async function ateORascunho() {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    return executar(env, run.id);
  }

  it("cliente escreveu de novo: segura e pede revisao", async () => {
    const run = await ateORascunho();
    mensagemNova("m2");

    const r = await aprovarEEnviar(env, run.id, quemAprova);
    expect(r.ok).toBe(false);
    expect(r.run.status).toBe("bloqueada");
    expect(r.run.blocked_reason).toContain("nova revisão");
    expect(r.run.sent_message_id).toBeNull();
  });

  it("atendente ja respondeu: tambem segura", async () => {
    const run = await ateORascunho();
    mensagemNova("m3", "outbound");

    const r = await aprovarEEnviar(env, run.id, quemAprova);
    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("nova revisão");
  });

  it("nada mudou: o retrato continua igual", async () => {
    const antes = await retratoDaConversa(env, CONVERSA);
    const depois = await retratoDaConversa(env, CONVERSA);
    expect(depois).toBe(antes);
  });
});

describe("regras do atendimento no momento do envio", () => {
  async function ateORascunho() {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    return executar(env, run.id);
  }

  it("automacao pausada: bloqueia", async () => {
    povoar();
    const run = await ateORascunho();
    banco.exec(`UPDATE conversations SET automation_paused = 1 WHERE id = '${CONVERSA}'`);

    const r = await aprovarEEnviar(env, run.id, quemAprova);
    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("pausada");
  });

  it("atendente assumiu: bloqueia", async () => {
    povoar();
    const run = await ateORascunho();
    banco.exec(`UPDATE conversations SET human_takeover = 1 WHERE id = '${CONVERSA}'`);

    const r = await aprovarEEnviar(env, run.id, quemAprova);
    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("assumiu");
  });

  it("conversa sem numero: bloqueia antes de tentar enviar", async () => {
    povoar({ semNumero: true });
    const run = await ateORascunho();

    const r = await aprovarEEnviar(env, run.id, quemAprova);
    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("número de destino");
  });
});

describe("a trilha conta o que aconteceu", () => {
  beforeEach(() => povoar());

  it("cada passo deixa registro, com motivo quando bloqueia", async () => {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "e", conversationId: CONVERSA });
    await executar(env, run.id);
    mensagemNova("m9");
    await aprovarEEnviar(env, run.id, quemAprova);

    const trilha = await env.DB.prepare(
      "SELECT status, reason FROM routine_run_events WHERE run_id = ? ORDER BY created_at",
    ).bind(run.id).all<any>();

    const status = trilha.results.map((e: any) => e.status);
    expect(status).toContain("pendente");
    expect(status).toContain("executando");
    expect(status).toContain("aguardando_aprovacao");
    expect(status).toContain("bloqueada");

    const bloqueio = trilha.results.find((e: any) => e.status === "bloqueada");
    expect(bloqueio.reason).toBeTruthy();
  });
});

/**
 * O card de produto dentro da rotina.
 *
 * O pedido é específico: o mesmo fluxo do painel, nada de segundo formato, e
 * card que não dá para montar não vira link.
 */
describe("card de produto", () => {
  const SKU = "PF010003-01";

  function comProduto(opcoes?: { semFoto?: boolean; semPreco?: boolean; fotoSumida?: boolean }) {
    banco.exec(`
      INSERT INTO catalog_products (id, sku, category_slug, name, description, price_cents)
      VALUES ('prod-1', '${SKU}', 'pingentes', 'Pingente Inox Redondo', 'Foto eternizada em pingente.',
              ${opcoes?.semPreco ? 0 : 13900});
      INSERT INTO catalog_product_sizes (id, product_id, size, stock)
      VALUES ('t1', 'prod-1', 'unico', 4);
    `);
    if (!opcoes?.semFoto) {
      banco.exec(`
        INSERT INTO catalog_product_images (id, product_id, r2_key, content_type, is_primary)
        VALUES ('img-1', 'prod-1', 'catalogo/${SKU}/principal.png', 'image/png', 1);
      `);
    }
    // R2 de mentira: head() responde se a foto existe
    (env as any).MEDIA_BUCKET = {
      head: async () => (opcoes?.fotoSumida ? null : { size: 1234 }),
    };
  }

  async function execucaoComCard() {
    const { run } = await abrirExecucao(env, { trigger: "manual", eventKey: "c1", conversationId: CONVERSA });
    await env.DB.prepare("UPDATE routine_runs SET product_sku = ?, status = 'aguardando_aprovacao' WHERE id = ?")
      .bind(SKU, run.id).run();
    return run.id;
  }

  beforeEach(() => povoar());

  it("enfileira o card no mesmo formato do painel: imagem + imageKey", async () => {
    comProduto();
    const id = await execucaoComCard();
    const r = await enviarCardDaRotina(env, id, "https://api.teste");

    expect(r.ok).toBe(true);
    const item = await env.DB.prepare("SELECT * FROM outbox_messages WHERE product_sku = ?")
      .bind(SKU).first<any>();

    expect(item.message_type).toBe("image");
    expect(JSON.parse(item.payload_json).imageKey).toBe(`catalogo/${SKU}/principal.png`);
    // nem URL congelada, nem link no corpo
    expect(JSON.parse(item.payload_json).mediaUrl).toBeUndefined();
    expect(item.body).toContain("Pingente Inox Redondo");
    expect(item.body).toContain("139,00");
    expect(item.body).toContain("eternizada");
  });

  it("nesta fase o item entra como simulado, e a fila so entrega pending", async () => {
    comProduto();
    const id = await execucaoComCard();
    await enviarCardDaRotina(env, id, "https://api.teste");

    const item = await env.DB.prepare("SELECT status FROM outbox_messages WHERE product_sku = ?")
      .bind(SKU).first<any>();
    expect(item.status).toBe("simulado");
    expect(item.status).not.toBe("pending");
  });

  it("produto sem foto: diz o motivo e NAO manda link", async () => {
    comProduto({ semFoto: true });
    const id = await execucaoComCard();
    const r = await enviarCardDaRotina(env, id, "https://api.teste");

    expect(r.ok).toBe(false);
    expect(r.run.status).toBe("bloqueada");
    expect(r.run.blocked_reason).toContain("não tem foto");

    const nada = await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox_messages").first<{ n: number }>();
    expect(nada?.n).toBe(0);
  });

  it("foto cadastrada mas sumida do armazenamento: bloqueia antes de enfileirar", async () => {
    comProduto({ fotoSumida: true });
    const id = await execucaoComCard();
    const r = await enviarCardDaRotina(env, id, "https://api.teste");

    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("não foi encontrada");
  });

  it("produto sem preco: bloqueia", async () => {
    comProduto({ semPreco: true });
    const id = await execucaoComCard();
    const r = await enviarCardDaRotina(env, id, "https://api.teste");

    expect(r.ok).toBe(false);
    expect(r.run.blocked_reason).toContain("sem preço");
  });

  it("chamar duas vezes nao enfileira dois cards", async () => {
    comProduto();
    const id = await execucaoComCard();
    await enviarCardDaRotina(env, id, "https://api.teste");
    await enviarCardDaRotina(env, id, "https://api.teste");

    const quantos = await env.DB.prepare("SELECT COUNT(*) AS n FROM outbox_messages").first<{ n: number }>();
    expect(quantos?.n).toBe(1);
  });

  it("o preco sai do catalogo na hora, nao congelado na execucao", async () => {
    comProduto();
    const id = await execucaoComCard();
    // reajuste entre o rascunho e o envio
    banco.exec("UPDATE catalog_products SET price_cents = 15900 WHERE sku = '" + SKU + "'");
    await enviarCardDaRotina(env, id, "https://api.teste");

    const item = await env.DB.prepare("SELECT body FROM outbox_messages WHERE product_sku = ?")
      .bind(SKU).first<any>();
    expect(item.body).toContain("159,00");
    expect(item.body).not.toContain("139,00");
  });
});
