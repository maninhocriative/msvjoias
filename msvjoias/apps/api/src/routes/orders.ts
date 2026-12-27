import type { Env } from "../types";
import { jsonResponse } from "../http/cors";

/**
 * Pedidos.
 *
 * O que separa pedido de venda: a venda ja aconteceu, o pedido esta em curso.
 * Entre pedir e receber ha prévia, pagamento e produção — e e justamente aí
 * que o cliente some. Por isso a etapa e o tempo nela sao o centro desta tela.
 */

export type Etapa = {
  slug: string;
  name: string;
  color: string;
  sort_order: number;
  is_final: number;
  alerta_dias: number | null;
};

const agora = () => new Date().toISOString();

function diasDesde(iso: string | null): number {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

/** "há 3 dias" / "hoje" — o relatório é lido por gente, não por máquina. */
function tempoNaEtapa(iso: string | null): string {
  const dias = diasDesde(iso);
  if (dias === 0) return "hoje";
  if (dias === 1) return "ontem";
  return `há ${dias} dias`;
}

export async function handleOrderStages(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT slug, name, color, sort_order, is_final, alerta_dias FROM order_stages ORDER BY sort_order",
  ).all<Etapa>();
  return jsonResponse({ etapas: results ?? [] });
}

/**
 * GET /orders — lista com a etapa, o tempo parado e o aviso de atraso.
 *
 * O "atrasado" nao e prazo de entrega: e tempo parado na MESMA etapa alem do
 * que aquela etapa aguenta. Um pedido tres dias em "pagamento pendente" pede
 * uma cobranca; tres dias em "produção" e normal.
 */
export async function handleOrders(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const busca = (url.searchParams.get("q") ?? "").trim();
  const etapa = url.searchParams.get("etapa");
  const limite = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 20)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (busca) {
    const digitos = busca.replace(/\D/g, "");
    where.push("(LOWER(o.customer_name) LIKE ? OR o.customer_phone LIKE ? OR LOWER(o.code) LIKE ? OR LOWER(o.product_name) LIKE ?)");
    const alvo = `%${busca.toLowerCase()}%`;
    params.push(alvo, `%${digitos || busca}%`, alvo, alvo);
  }
  if (etapa) { where.push("o.stage = ?"); params.push(etapa); }

  const [linhas, contagem, porEtapa, etapas] = await Promise.all([
    env.DB.prepare(
      `SELECT o.* FROM orders o WHERE ${where.join(" AND ")}
        ORDER BY o.stage_at ASC LIMIT ? OFFSET ?`,
    ).bind(...(params as any[]), limite, offset).all<any>(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM orders o WHERE ${where.join(" AND ")}`)
      .bind(...(params as any[])).first<{ total: number }>(),
    env.DB.prepare(
      `SELECT stage, COUNT(*) AS qtd, COALESCE(SUM(total_cents), 0) AS valor
         FROM orders GROUP BY stage`,
    ).all<any>(),
    env.DB.prepare("SELECT slug, name, color, sort_order, is_final, alerta_dias FROM order_stages ORDER BY sort_order").all<Etapa>(),
  ]);

  const mapaEtapas = new Map((etapas.results ?? []).map((e) => [e.slug, e]));

  const pedidos = (linhas.results ?? []).map((p: any) => {
    const info = mapaEtapas.get(p.stage);
    const dias = diasDesde(p.stage_at);
    return {
      ...p,
      etapa_nome: info?.name ?? p.stage,
      etapa_cor: info?.color ?? "#64748b",
      etapa_ordem: info?.sort_order ?? 0,
      etapa_final: Boolean(info?.is_final),
      dias_na_etapa: dias,
      tempo_na_etapa: tempoNaEtapa(p.stage_at),
      // atrasado = parado nesta etapa alem do limite dela
      atrasado: Boolean(info?.alerta_dias && dias >= info.alerta_dias && !info.is_final),
      falta_pagar_cents: Math.max(0, Number(p.total_cents || 0) - Number(p.paid_cents || 0)),
    };
  });

  const total = contagem?.total ?? 0;
  return jsonResponse({
    pedidos,
    etapas: etapas.results ?? [],
    resumo: {
      por_etapa: (porEtapa.results ?? []).map((l: any) => ({
        etapa: l.stage,
        nome: mapaEtapas.get(l.stage)?.name ?? l.stage,
        cor: mapaEtapas.get(l.stage)?.color ?? "#64748b",
        quantidade: Number(l.qtd),
        valor_cents: Number(l.valor),
      })),
      atrasados: pedidos.filter((p) => p.atrasado).length,
    },
    paginacao: {
      limite, offset, total,
      pagina: Math.floor(offset / limite) + 1,
      paginas: Math.max(1, Math.ceil(total / limite)),
    },
  });
}

export async function handleOrderDetail(env: Env, id: string): Promise<Response> {
  const pedido = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<any>();
  if (!pedido) return jsonResponse({ error: "Pedido não encontrado." }, { status: 404 });

  const [historico, etapas] = await Promise.all([
    env.DB.prepare(
      "SELECT id, from_stage, to_stage, note, changed_by, created_at FROM order_stage_history WHERE order_id = ? ORDER BY created_at DESC",
    ).bind(id).all<any>(),
    env.DB.prepare("SELECT slug, name, color, sort_order, is_final, alerta_dias FROM order_stages ORDER BY sort_order").all<Etapa>(),
  ]);

  return jsonResponse({
    pedido: {
      ...pedido,
      dias_na_etapa: diasDesde(pedido.stage_at),
      tempo_na_etapa: tempoNaEtapa(pedido.stage_at),
      falta_pagar_cents: Math.max(0, Number(pedido.total_cents || 0) - Number(pedido.paid_cents || 0)),
    },
    historico: historico.results ?? [],
    etapas: etapas.results ?? [],
  });
}

/** Código curto e legível ao telefone: P-4K2M9. */
async function proximoCodigo(env: Env): Promise<string> {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem I, O, 0 e 1: confundem
  for (let tentativa = 0; tentativa < 8; tentativa += 1) {
    let sufixo = "";
    const bytes = crypto.getRandomValues(new Uint8Array(5));
    for (const b of bytes) sufixo += letras[b % letras.length];
    const codigo = `P-${sufixo}`;
    const existe = await env.DB.prepare("SELECT 1 FROM orders WHERE code = ?").bind(codigo).first();
    if (!existe) return codigo;
  }
  return `P-${Date.now().toString(36).toUpperCase()}`;
}

export async function handleCreateOrder(env: Env, request: Request, autor: string): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, any>;

  const clienteNome = String(corpo.clienteNome ?? "").trim();
  const produtoNome = String(corpo.produtoNome ?? "").trim();
  if (!clienteNome) return jsonResponse({ error: "Informe o nome do cliente." }, { status: 400 });
  if (!produtoNome) return jsonResponse({ error: "Informe o produto." }, { status: 400 });

  const totalCents = Math.round(Number(corpo.valorCents ?? 0));
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    return jsonResponse({ error: "Valor inválido." }, { status: 400 });
  }
  const pagoCents = Math.max(0, Math.round(Number(corpo.pagoCents ?? 0)));
  if (pagoCents > totalCents) {
    return jsonResponse({ error: "O valor pago não pode passar do total do pedido." }, { status: 400 });
  }

  const etapa = String(corpo.etapa ?? "orcamento");
  const existeEtapa = await env.DB.prepare("SELECT slug FROM order_stages WHERE slug = ?").bind(etapa).first();
  if (!existeEtapa) return jsonResponse({ error: `Etapa "${etapa}" não existe.` }, { status: 400 });

  const id = crypto.randomUUID();
  const codigo = await proximoCodigo(env);
  const t = agora();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO orders (id, code, customer_id, customer_name, customer_phone, product_id, product_sku,
                           product_name, quantity, size, engraving, total_cents, paid_cents, payment_method,
                           stage, stage_at, due_at, channel, origin, conversation_id, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, codigo, corpo.clienteId || null, clienteNome, corpo.clienteTelefone || null,
      corpo.produtoId || null, corpo.produtoSku || null, produtoNome,
      Math.max(1, Number(corpo.quantidade ?? 1)), corpo.tamanho || null, corpo.gravacao || null,
      totalCents, pagoCents, corpo.formaPagamento || null,
      etapa, t, corpo.prazo || null,
      corpo.canal || "whatsapp", corpo.origem || "desconhecida", corpo.conversaId || null,
      corpo.observacao || null, autor, t, t,
    ),
    env.DB.prepare(
      "INSERT INTO order_stage_history (id, order_id, from_stage, to_stage, note, changed_by, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), id, etapa, "Pedido criado", autor, t),
  ]);

  return jsonResponse({ ok: true, id, code: codigo }, { status: 201 });
}

/**
 * PATCH /orders/:id — muda etapa, pagamento ou dados.
 *
 * Mudar de etapa grava no historico e zera o relogio. Sem isso, "parado ha
 * 3 dias" contaria desde a criacao do pedido, nao desde a etapa atual — e o
 * aviso de atraso apontaria para o pedido errado.
 */
export async function handleUpdateOrder(env: Env, id: string, request: Request, autor: string): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, any>;
  const pedido = await env.DB.prepare("SELECT id, stage, total_cents, paid_cents FROM orders WHERE id = ?")
    .bind(id).first<{ id: string; stage: string; total_cents: number; paid_cents: number }>();
  if (!pedido) return jsonResponse({ error: "Pedido não encontrado." }, { status: 404 });

  const campos: string[] = [];
  const params: unknown[] = [];
  const t = agora();
  const comandos: any[] = [];

  if (corpo.etapa !== undefined && corpo.etapa !== pedido.stage) {
    const novaEtapa = String(corpo.etapa);
    const existe = await env.DB.prepare("SELECT slug FROM order_stages WHERE slug = ?").bind(novaEtapa).first();
    if (!existe) return jsonResponse({ error: `Etapa "${novaEtapa}" não existe.` }, { status: 400 });

    campos.push("stage = ?", "stage_at = ?");
    params.push(novaEtapa, t);
    comandos.push(
      env.DB.prepare(
        "INSERT INTO order_stage_history (id, order_id, from_stage, to_stage, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), id, pedido.stage, novaEtapa, corpo.observacaoEtapa || null, autor, t),
    );
  }

  const TEXTOS: Record<string, string> = {
    clienteNome: "customer_name", clienteTelefone: "customer_phone",
    produtoNome: "product_name", produtoSku: "product_sku",
    tamanho: "size", gravacao: "engraving", formaPagamento: "payment_method",
    prazo: "due_at", observacao: "notes",
  };
  for (const [chave, coluna] of Object.entries(TEXTOS)) {
    if (corpo[chave] === undefined) continue;
    campos.push(`${coluna} = ?`);
    params.push(String(corpo[chave] ?? "").trim() || null);
  }

  const total = corpo.valorCents !== undefined ? Math.round(Number(corpo.valorCents)) : pedido.total_cents;
  const pago = corpo.pagoCents !== undefined ? Math.round(Number(corpo.pagoCents)) : pedido.paid_cents;
  if (corpo.valorCents !== undefined || corpo.pagoCents !== undefined) {
    if (!Number.isFinite(total) || total < 0) return jsonResponse({ error: "Valor inválido." }, { status: 400 });
    if (!Number.isFinite(pago) || pago < 0) return jsonResponse({ error: "Valor pago inválido." }, { status: 400 });
    if (pago > total) return jsonResponse({ error: "O valor pago não pode passar do total do pedido." }, { status: 400 });
    if (corpo.valorCents !== undefined) { campos.push("total_cents = ?"); params.push(total); }
    if (corpo.pagoCents !== undefined) { campos.push("paid_cents = ?"); params.push(pago); }
  }
  if (corpo.quantidade !== undefined) {
    campos.push("quantity = ?");
    params.push(Math.max(1, Number(corpo.quantidade)));
  }

  if (!campos.length) return jsonResponse({ error: "Nada para atualizar." }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(t, id);
  comandos.unshift(env.DB.prepare(`UPDATE orders SET ${campos.join(", ")} WHERE id = ?`).bind(...(params as any[])));
  await env.DB.batch(comandos);

  return jsonResponse({ ok: true });
}

export async function handleDeleteOrder(env: Env, id: string): Promise<Response> {
  const r = await env.DB.prepare("DELETE FROM orders WHERE id = ?").bind(id).run();
  if (!r.meta.changes) return jsonResponse({ error: "Pedido não encontrado." }, { status: 404 });
  return jsonResponse({ ok: true });
}
