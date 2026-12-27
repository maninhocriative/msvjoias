import { jsonResponse } from "../http/cors";
import { supabaseGet, supabasePost } from "../services/supabase-rest";
import type { Env } from "../types";

type ResourceConfig = {
  title: string;
  path: string;
};

const resources: Record<string, ResourceConfig> = {
  customers: {
    title: "Clientes",
    path: "/rest/v1/customers?select=id,name,whatsapp,total_orders,total_purchases,wallet_balance,created_at,updated_at&order=updated_at.desc.nullslast&limit=120"
  },
  catalog: {
    title: "Catalogo",
    path: "/rest/v1/products?select=id,name,sku,category,color,price,active,agent_line,image_url,created_at&order=created_at.desc&limit=160"
  },
  orders: {
    title: "Pedidos",
    path: "/rest/v1/orders?select=id,customer_name,customer_phone,selected_name,selected_sku,total_price,status,payment_method,delivery_method,created_at&order=created_at.desc&limit=120"
  },
  sales: {
    title: "Vendas",
    path: "/rest/v1/orders?select=id,customer_name,customer_phone,customer_cpf,selected_name,selected_sku,total_price,cashback_amount,status,paid_at,created_at,assigned_to,meta_event_status&status=in.(completed,done,paid,finalized,vendido,payment_confirmed)&order=created_at.desc&limit=500"
  },
  automations: {
    title: "Automacoes",
    path: "/rest/v1/ai_agent_config?select=id,name,is_active,followup_enabled,followup_interval_minutes,followup_max_attempts,updated_at&order=updated_at.desc&limit=80"
  },
  agents: {
    title: "Agentes IA",
    path: "/rest/v1/ai_agent_config?select=id,name,model,is_active,max_products_per_message,include_price,include_stock,send_video_priority,updated_at&order=name.asc&limit=80"
  },
  campaigns: {
    title: "Campanhas",
    path: "/rest/v1/campaign_sends?select=id,campaign_id,phone,status,error,created_at&order=created_at.desc&limit=160"
  },
  settings: {
    title: "Configuracoes",
    path: "/rest/v1/ai_agent_config?select=id,name,is_active,model,followup_enabled,followup_interval_minutes,updated_at&order=name.asc&limit=80"
  },
  users: {
    title: "Usuarios",
    path: "/rest/v1/profiles?select=id,full_name,phone,instagram,role,approved,created_at&order=created_at.desc&limit=120"
  }
};

export async function handleResource(env: Env, resourceName: string): Promise<Response> {
  const resource = resources[resourceName];
  if (!resource) return jsonResponse({ error: "Resource not found" }, { status: 404 });

  if (resourceName === "catalog") {
    return handleCatalogResource(env, resource);
  }
  if (resourceName === "orders") return handleOrdersResource(env, resource);

  const rows = await supabaseGet<Array<Record<string, unknown>>>(env, resource.path, []);
  return jsonResponse({ title: resource.title, rows });
}

async function handleOrdersResource(env: Env, resource: ResourceConfig): Promise<Response> {
  const [orders, conversations] = await Promise.all([
    supabaseGet<Array<Record<string, unknown>>>(env, "/rest/v1/orders?select=id,customer_name,customer_phone,customer_cpf,selected_name,selected_sku,total_price,status,source,paid_at,created_at,conversation_id&order=created_at.desc&limit=500", []),
    supabaseGet<Array<Record<string, unknown>>>(env, "/rest/v1/conversations?select=id,contact_name,contact_number,platform,last_message,lead_status,last_message_at,created_at&order=last_message_at.desc.nullslast&limit=1000", [])
  ]);
  const ordersByCustomer = new Set(orders.map((row) => identifier(row.customer_phone)).filter(Boolean));
  const conversationByCustomer = new Map(conversations.map((row) => [identifier(row.contact_number), row]));
  const orderRows = orders.map((order) => { const conversation=conversationByCustomer.get(identifier(order.customer_phone)); return { ...order, engagement_status: saleStatus(order.status), engagement_reason: engagementReason(order.status, conversation), conversation_status: conversation?.lead_status ?? null, last_conversation_message: conversation?.last_message ?? null, last_conversation_at: conversation?.last_message_at ?? null }; });
  const conversationRows = conversations.filter((row) => { const key=identifier(row.contact_number); return key && !ordersByCustomer.has(key); }).map((conversation) => ({ id:`conversation:${conversation.id}`, customer_name:conversation.contact_name || "Cliente", customer_phone:conversation.contact_number, selected_name:null, selected_sku:null, total_price:0, status:"conversation_only", created_at:conversation.created_at, conversation_id:conversation.id, engagement_status:conversationStatus(conversation), engagement_reason:conversationReason(conversation), conversation_status:conversation.lead_status, last_conversation_message:conversation.last_message, last_conversation_at:conversation.last_message_at }));
  const combinedRows: Array<Record<string, unknown>> = [...orderRows, ...conversationRows];
  return jsonResponse({ title: resource.title, rows: combinedRows.sort((a,b)=>Date.parse(String(b.last_conversation_at || b.created_at || 0))-Date.parse(String(a.last_conversation_at || a.created_at || 0))) });
}

const paidStatuses = ["completed","done","paid","finalized","vendido","payment_confirmed"];
function saleStatus(status: unknown) { return paidStatuses.includes(String(status).toLowerCase()) ? "purchased" : "interested"; }
function conversationStatus(row: Record<string, unknown>) { const status=String(row.lead_status || "").toLowerCase(); const text=String(row.last_message || "").toLowerCase(); if(/sem_interesse|perdido|recusou|closed|finalizado/.test(status) || /não quero|nao quero|sem interesse|desisti/.test(text)) return "no_interest"; if(/interesse|produto|pedido|pagamento|selecion/.test(status) || /quero|valor|preço|preco|comprar|tem esse/.test(text)) return "interested"; return "undetermined"; }
function engagementReason(status: unknown, conversation?: Record<string, unknown>) { return saleStatus(status)==="purchased" ? "Pagamento ou venda confirmada" : conversation ? conversationReason(conversation) : "Pedido criado, aguardando confirmação"; }
function conversationReason(row: Record<string, unknown>) { const result=conversationStatus(row); return result==="no_interest" ? "Conversa encerrada sem compra" : result==="interested" ? "Interesse identificado na conversa" : "Ainda sem intenção comercial clara"; }
function identifier(value: unknown) { return String(value || "").replace(/^ig:/i,"").replace(/\\D/g,""); }

export async function handleCreateProduct(env: Env, request: Request): Promise<Response> {
  const payload = (await request.json()) as {
    name?: string;
    sku?: string | null;
    category?: string | null;
    color?: string | null;
    price?: number | string | null;
    image_url?: string | null;
    stock?: number | string | null;
    active?: boolean | null;
    agent_line?: string | null;
  };

  const name = String(payload.name ?? "").trim();
  if (!name) return jsonResponse({ error: "Product name is required" }, { status: 400 });
  const price = parseMoney(payload.price);
  const imageUrl = cleanString(payload.image_url);

  const productRows = await supabasePost<Array<Record<string, unknown>>>(
    env,
    "/rest/v1/products",
    {
      name,
      sku: cleanString(payload.sku),
      category: cleanString(payload.category),
      color: cleanString(payload.color),
      price,
      image_url: imageUrl,
      images: imageUrl ? [imageUrl] : null,
      active: payload.active ?? true,
      agent_line: cleanString(payload.agent_line)
    },
    []
  );
  const product = productRows[0];

  const stock = Math.max(0, Math.trunc(Number(payload.stock ?? 0)));
  if (product?.id && stock > 0) {
    await supabasePost<Array<Record<string, unknown>>>(
      env,
      "/rest/v1/product_variants",
      {
        product_id: product.id,
        size: "padrao",
        stock
      },
      []
    );
  }

  return jsonResponse({ product }, { status: 201 });
}

async function handleCatalogResource(env: Env, resource: ResourceConfig): Promise<Response> {
  const [products, variants] = await Promise.all([
    supabaseGet<Array<Record<string, unknown>>>(
      env,
      "/rest/v1/products?select=id,name,sku,category,color,price,active,agent_line,image_url,images,min_stock_alert,created_at&order=created_at.desc&limit=1000",
      []
    ),
    supabaseGet<Array<{ product_id: string; stock: number | null }>>(
      env,
      "/rest/v1/product_variants?select=product_id,stock&limit=2000",
      []
    )
  ]);

  const stockByProduct = variants.reduce<Record<string, number>>((acc, variant) => {
    acc[variant.product_id] = (acc[variant.product_id] ?? 0) + Number(variant.stock ?? 0);
    return acc;
  }, {});

  const rows = products.map((product) => {
    const stockTotal = stockByProduct[String(product.id)] ?? 0;
    const minStockAlert = Number(product.min_stock_alert ?? 5);
    const imageUrl = firstImage(product);
    return {
      ...product,
      image_url: imageUrl,
      stock_total: stockTotal,
      has_image: Boolean(imageUrl),
      low_stock: stockTotal > 0 && stockTotal <= minStockAlert,
      out_of_stock: stockTotal <= 0
    };
  });

  return jsonResponse({ title: resource.title, rows });
}

function firstImage(product: Record<string, unknown>): string | null {
  if (typeof product.image_url === "string" && product.image_url) return product.image_url;
  if (Array.isArray(product.images)) {
    const image = product.images.find((item) => typeof item === "string" && item);
    return typeof image === "string" ? image : null;
  }
  return null;
}

function cleanString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parseMoney(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value.replace(/[^0-9,.-]/g, "").replace(/\.(?=.*\.)/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}
