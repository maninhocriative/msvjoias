/**
 * Vendas.
 *
 * O que esta rota resolve que a antiga nao resolvia:
 *  - CPF deixa de ser obrigatorio (no balcao, exigir CPF trava a venda)
 *  - a venda grava ONDE fechou (presencial) e DE ONDE veio (trafego),
 *    que sao coisas diferentes — e o caso mais comum da loja e justamente
 *    "fechou presencial, mas veio do anuncio"
 *  - ao informar o telefone, o sistema acha o cliente e a conversa sozinho,
 *    entao a atribuicao nao depende do vendedor lembrar de vincular
 */
import { jsonResponse } from "../http/cors";
import { supabaseGet } from "../services/supabase-rest";
import { normalizarTelefone } from "./customers";
import type { AuthPrincipal } from "../middleware/auth";
import type { Env } from "../types";
import { chaveTelefone } from "../whatsapp/telefone.js";

const agora = () => new Date().toISOString();

const CANAIS = ["presencial", "whatsapp", "delivery", "outro"] as const;
const ORIGENS = ["trafego", "organico", "indicacao", "recorrente", "desconhecida"] as const;

/** GET /sales — lista com filtros e os numeros que interessam. */
export async function handleSales(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const canal = url.searchParams.get("canal");
  const origem = url.searchParams.get("origem");
  const busca = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const desde = url.searchParams.get("desde");
  const limite = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? 60)));

  const where: string[] = ["s.status != 'cancelada'"];
  const params: unknown[] = [];
  if (canal) { where.push("s.channel = ?"); params.push(canal); }
  if (origem) { where.push("s.origin = ?"); params.push(origem); }
  if (desde) { where.push("s.sold_at >= ?"); params.push(desde); }
  if (busca) {
    where.push("(LOWER(s.customer_name) LIKE ? OR s.customer_phone LIKE ? OR LOWER(s.product_name) LIKE ?)");
    params.push(`%${busca}%`, `%${busca.replace(/\D/g, "")}%`, `%${busca}%`);
  }

  const [linhas, resumo, porOrigem] = await Promise.all([
    env.DB.prepare(
      `SELECT s.*, c.name AS cliente_cadastro
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
        WHERE ${where.join(" AND ")}
        ORDER BY s.sold_at DESC LIMIT ?`,
    ).bind(...(params as any[]), limite).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(total_cents), 0) AS faturamento,
              SUM(CASE WHEN channel = 'presencial' THEN 1 ELSE 0 END) AS presenciais,
              SUM(CASE WHEN origin = 'trafego' THEN 1 ELSE 0 END) AS do_trafego,
              COALESCE(SUM(CASE WHEN origin = 'trafego' THEN total_cents ELSE 0 END), 0) AS faturamento_trafego
         FROM sales WHERE status != 'cancelada'`,
    ).first<any>(),
    env.DB.prepare(
      `SELECT origin, COUNT(*) AS n, COALESCE(SUM(total_cents), 0) AS valor
         FROM sales WHERE status != 'cancelada' GROUP BY origin ORDER BY valor DESC`,
    ).all(),
  ]);

  return jsonResponse({
    vendas: linhas.results ?? [],
    resumo: {
      total: resumo?.total ?? 0,
      faturamentoCents: resumo?.faturamento ?? 0,
      presenciais: resumo?.presenciais ?? 0,
      doTrafego: resumo?.do_trafego ?? 0,
      faturamentoTrafegoCents: resumo?.faturamento_trafego ?? 0,
    },
    porOrigem: porOrigem.results ?? [],
  });
}

/**
 * POST /sales — registra a venda.
 *
 * Só nome, produto e valor sao obrigatorios. Telefone e opcional, mas quando
 * vem, o sistema casa com o cadastro e com a conversa — e e isso que preserva
 * a atribuicao sem depender da memoria de quem registra.
 */
export async function handleCreateSaleV2(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const nome = String(corpo?.clienteNome ?? "").trim();
  const produto = String(corpo?.produtoNome ?? "").trim();
  const valorCents = Math.round(Number(corpo?.valorCents ?? 0));
  const quantidade = Math.max(1, Math.round(Number(corpo?.quantidade ?? 1)));

  const erros: Record<string, string> = {};
  if (!nome) erros.clienteNome = "Informe o nome do cliente";
  if (!produto) erros.produtoNome = "Informe o produto";
  if (!Number.isFinite(valorCents) || valorCents <= 0) erros.valorCents = "Informe um valor maior que zero";
  if (Object.keys(erros).length) return jsonResponse({ error: "Dados inválidos", erros }, { status: 422 });

  const canal = CANAIS.includes(corpo?.canal) ? corpo.canal : "presencial";
  const origem = ORIGENS.includes(corpo?.origem) ? corpo.origem : "desconhecida";
  const telefone = normalizarTelefone(corpo?.clienteTelefone);

  // casa com o cadastro e com a conversa, quando houver telefone
  let customerId: string | null = null;
  let conversationId: string | null = corpo?.conversationId ?? null;
  let conversationSource: string | null = conversationId ? "informada" : null;

  if (telefone) {
    const cliente = await env.DB.prepare("SELECT id FROM customers WHERE phone_key = ?").bind(chaveTelefone(telefone)).first<any>();
    if (cliente) {
      customerId = cliente.id;
      await env.DB.prepare("UPDATE customers SET last_interaction_at = ?, updated_at = ? WHERE id = ?")
        .bind(agora(), agora(), cliente.id).run();
    } else {
      // venda de quem ainda nao estava na base: cadastra junto, sem travar o caixa
      customerId = crypto.randomUUID();
      const ddd = telefone.startsWith("55") ? telefone.slice(2, 4) : null;
      await env.DB.prepare(
        `INSERT INTO customers (id, phone, name, country_code, area_code, source,
                                first_seen_at, last_interaction_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'venda', ?, ?, ?, ?)`,
      ).bind(customerId, telefone, nome, telefone.startsWith("55") ? "55" : null, ddd,
             agora(), agora(), agora(), agora()).run();
    }

    if (!conversationId) {
      const conversa = await env.DB.prepare(
        "SELECT id FROM conversations WHERE phone_key = ? ORDER BY last_message_at DESC LIMIT 1",
      ).bind(chaveTelefone(telefone)).first<any>();
      if (conversa) { conversationId = conversa.id; conversationSource = "d1"; }
    }
  }

  const id = crypto.randomUUID();
  const total = valorCents * quantidade - Math.max(0, Math.round(Number(corpo?.descontoCents ?? 0)));

  await env.DB.prepare(
    `INSERT INTO sales
       (id, customer_id, customer_name, customer_phone, customer_document,
        product_id, product_sku, product_name, quantity, unit_price_cents, total_cents, discount_cents,
        channel, origin, conversation_id, conversation_source, payment_method, status, notes,
        sold_by, sold_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmada', ?, ?, ?, ?, ?)`,
  ).bind(
    id, customerId, nome, telefone,
    String(corpo?.clienteDocumento ?? "").replace(/\D/g, "") || null,
    corpo?.produtoId ?? null, corpo?.produtoSku ?? null, produto,
    quantidade, valorCents, Math.max(0, total), Math.max(0, Math.round(Number(corpo?.descontoCents ?? 0))),
    canal, origem, conversationId, conversationSource,
    String(corpo?.pagamento ?? "") || null,
    String(corpo?.observacao ?? "") || null,
    principal.id, String(corpo?.dataVenda ?? agora()), agora(), agora(),
  ).run();

  // conversao para a Meta: so faz sentido quando a origem e trafego
  let meta = { status: "nao_aplicavel" as string, eventId: null as string | null };
  if (origem === "trafego") {
    meta = await enviarConversao(env, { id, total: Math.max(0, total), produto, telefone, canal });
    await env.DB.prepare("UPDATE sales SET meta_event_status = ?, meta_event_id = ?, meta_event_at = ? WHERE id = ?")
      .bind(meta.status, meta.eventId, agora(), id).run();
  }

  return jsonResponse({
    venda: await env.DB.prepare("SELECT * FROM sales WHERE id = ?").bind(id).first(),
    clienteVinculado: Boolean(customerId),
    conversaVinculada: Boolean(conversationId),
    conversao: meta,
  }, { status: 201 });
}

/**
 * GET /sales/contexto?telefone= — o que o caixa precisa saber antes de registrar.
 * Devolve o cliente, a ultima conversa e a origem sugerida.
 */
export async function handleSaleContext(env: Env, request: Request): Promise<Response> {
  const telefone = normalizarTelefone(new URL(request.url).searchParams.get("telefone"));
  if (!telefone) return jsonResponse({ error: "Telefone inválido" }, { status: 400 });

  const [cliente, conversaD1] = await Promise.all([
    env.DB.prepare("SELECT id, name, phone, source, last_interaction_at FROM customers WHERE phone_key = ?").bind(chaveTelefone(telefone)).first<any>(),
    env.DB.prepare(
      "SELECT id, channel, last_message_text, last_message_at FROM conversations WHERE phone_key = ? ORDER BY last_message_at DESC LIMIT 1",
    ).bind(chaveTelefone(telefone)).first<any>(),
  ]);

  let conversaLegado: any = null;
  if (!conversaD1 && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const linhas = await supabaseGet<any[]>(
      env,
      `/rest/v1/conversations?select=id,contact_name,last_message,last_message_at,platform&contact_number=eq.${telefone}&order=last_message_at.desc&limit=1`,
      [],
    );
    if (linhas?.length) {
      conversaLegado = {
        id: `legacy:chat:${linhas[0].id}`,
        channel: linhas[0].platform ?? "whatsapp",
        last_message_text: linhas[0].last_message,
        last_message_at: linhas[0].last_message_at,
      };
    }
  }

  const conversa = conversaD1 ?? conversaLegado;
  const comprasAnteriores = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM sales WHERE customer_phone = ? AND status != 'cancelada'")
    .bind(telefone).first<any>();

  // sugere a origem com base no que o sistema sabe, mas quem decide e o vendedor
  const origemSugerida =
    (comprasAnteriores?.n ?? 0) > 0 ? "recorrente" :
    conversa ? "trafego" :
    "desconhecida";

  return jsonResponse({
    telefoneNormalizado: telefone,
    cliente: cliente ?? null,
    conversa,
    comprasAnteriores: comprasAnteriores?.n ?? 0,
    origemSugerida,
    explicacao: conversa
      ? "Este cliente já conversou com a loja. Se veio de anúncio, marque a origem como Tráfego para o anúncio receber o crédito."
      : "Nenhuma conversa encontrada para este número.",
  });
}

async function enviarConversao(
  env: Env,
  venda: { id: string; total: number; produto: string; telefone: string | null; canal: string },
) {
  const token = env.META_CONVERSIONS_ACCESS_TOKEN || env.META_ACCESS_TOKEN;
  if (!env.META_DATASET_ID || !token) return { status: "sem_configuracao", eventId: null };

  const eventId = `purchase_${venda.id}`;
  const corpo = {
    data: [{
      event_name: "Purchase",
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      // venda fechada na loja e "physical_store"; pelo chat, "business_messaging"
      action_source: venda.canal === "presencial" ? "physical_store" : "business_messaging",
      user_data: venda.telefone ? { ph: [await sha256(venda.telefone)] } : {},
      custom_data: { currency: "BRL", value: venda.total / 100, content_name: venda.produto },
    }],
  };

  try {
    const versao = env.META_GRAPH_API_VERSION || "v21.0";
    const r = await fetch(
      `https://graph.facebook.com/${versao}/${env.META_DATASET_ID}/events?access_token=${encodeURIComponent(token)}`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) },
    );
    return { status: r.ok ? "enviado" : "falhou", eventId };
  } catch {
    return { status: "falhou", eventId };
  }
}

async function sha256(valor: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(valor.replace(/\D/g, "")));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
