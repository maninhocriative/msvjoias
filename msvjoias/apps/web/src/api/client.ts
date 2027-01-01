import { supabase } from "../auth/supabase";
import { ErroDeEnvio } from "./uid";
import { registrarErro } from "../ds/erros";

export const API_URL = import.meta.env.VITE_API_URL ?? "https://msvjoias-api.thiagotaz2005.workers.dev";

export type DashboardMetrics = {
  salesTodayCents: number;
  openConversations: number;
  waitingHuman: number;
  aiActive: number;
  paymentPending: number;
  orderPending: number;
  followupActive: number;
  handoffRate: number;
};

export type Conversation = {
  id: string;
  customer_ref: string | null;
  channel: string;
  channel_customer_id: string | null;
  customer_name: string | null;
  customer_avatar_url: string | null;
  current_agent: string | null;
  stage: string | null;
  status: string | null;
  human_takeover: number | null;
  human_required: number | null;
  automation_paused: number | null;
  assigned_queue: string | null;
  handoff_priority: string | null;
  assigned_user_id?: string | null;
  handoff_summary: string | null;
  last_message_text: string | null;
  last_message_at: string | null;
  last_customer_message_at?: string | null;
  /** Presenca que o WhatsApp informou; so existe de quem permite ver. */
  presence_status?: string | null;
  presence_at?: string | null;
  next_followup_at: string | null;
  created_at: string;
  updated_at: string;
  unread_count?: number;
  interest_detected_at?: string | null;
  human_assigned_at?: string | null;
  waiting_for_seller_seconds?: number | null;
  waiting_for_seller_active?: boolean;
  tags?: string[];
};

export type Message = {
  id: string;
  conversation_id: string;
  channel: string;
  direction: "inbound" | "outbound" | string;
  sender_type: string;
  sender_id: string | null;
  agent_name: string | null;
  body: string | null;
  message_type: string;
  media_url: string | null;
  media_mime_type: string | null;
  media_storage_key: string | null;
  /** medidas do anexo: reservam o espaco antes de a imagem carregar */
  media_width?: number | null;
  media_height?: number | null;
  media_seconds?: number | null;
  status: string | null;
  created_at: string;
};

export type MessagePage = {
  messages: Message[];
  hasMore: boolean;
};

export type ResourceName =
  | "customers"
  | "catalog"
  | "orders"
  | "sales"
  | "automations"
  | "agents"
  | "campaigns"
  | "settings"
  | "users";

export type ResourceResponse = {
  title: string;
  rows: Array<Record<string, unknown>>;
};

export type ManagedUser = {
  id: string;
  full_name: string | null;
  phone: string | null;
  instagram: string | null;
  created_at: string;
  /** Foto, cargo e telefone vivem no D1; a conta em si fica no Supabase. */
  avatar: string | null;
  avatar_key: string | null;
  cargo: string | null;
  telefone: string | null;
  access: {
    role: string;
    permissions: Record<string, boolean>;
    approved: boolean;
    active: boolean;
  } | null;
};

export async function fetchManagedUsers(): Promise<{ users: ManagedUser[]; permissionKeys: string[] }> {
  const response = await apiFetch(`${API_URL}/users`);
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao carregar usuários"));
  return response.json();
}

export async function createManagedUser(payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_URL}/users`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao criar usuário"));
}

/** Foto, cargo e telefone — separado do controle de acesso de propósito. */
export async function updateUserProfile(userId: string, payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_URL}/users/${encodeURIComponent(userId)}/perfil`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao salvar o perfil"));
  return response.json();
}

export async function updateManagedUser(userId: string, payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_URL}/users/${encodeURIComponent(userId)}/access`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao atualizar usuário"));
}

export async function fetchDashboard(): Promise<DashboardMetrics> {
  const response = await apiFetch(`${API_URL}/dashboard`);
  if (!response.ok) throw new Error("Failed to load dashboard");
  return response.json();
}

export async function fetchConversations(): Promise<Conversation[]> {
  const response = await apiFetch(`${API_URL}/conversations`);
  if (!response.ok) throw new Error("Failed to load conversations");
  const data = (await response.json()) as { conversations: Conversation[] };
  return data.conversations;
}

export async function fetchMessagePage(conversationId: string, options: { before?: string | null; limit?: number } = {}): Promise<MessagePage> {
  const params = new URLSearchParams();
  if (options.before) params.set("before", options.before);
  if (options.limit) params.set("limit", String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await apiFetch(`${API_URL}/conversations/${encodeURIComponent(conversationId)}/messages${query}`);
  if (!response.ok) throw new Error("Failed to load messages");
  const data = (await response.json()) as { messages: Message[]; has_more?: boolean };
  return { messages: data.messages, hasMore: Boolean(data.has_more) };
}

export async function fetchMessages(conversationId: string): Promise<Message[]> {
  const page = await fetchMessagePage(conversationId);
  return page.messages;
}

export async function sendConversationMessage(input: {
  conversation: Conversation;
  message: string;
  messageType?: string;
  mediaUrl?: string | null;
  /** Criado pela tela antes do envio. Ver src/api/uid.ts. */
  uid?: string;
}): Promise<{ message?: { id: string; external_message_id: string; status: string; created_at: string }; repetido?: boolean }> {
  const response = await apiFetch(`${API_URL}/conversations/${encodeURIComponent(input.conversation.id)}/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      phone: input.conversation.channel_customer_id,
      platform: input.conversation.channel,
      message: input.message,
      message_type: input.messageType ?? "text",
      media_url: input.mediaUrl ?? null,
      ...(input.uid ? { uid: input.uid } : {})
    })
  });
  if (!response.ok) {
    /* 424 nao e "falhou": e "nao deu para confirmar".
     *
     * Precisa chegar na tela como coisa diferente, porque a resposta a cada
     * um e oposta -- falha se reenvia, incerto se CONFERE antes. Tratar os
     * dois igual e o que fazia o cliente receber a mensagem duas vezes. */
    const corpo = await response.clone().json().catch(() => null) as { code?: string; error?: string } | null;
    throw new ErroDeEnvio(
      corpo?.error ?? await readApiError(response, "Falha ao enviar mensagem"),
      corpo?.code,
    );
  }
  return response.json();
}

export async function updateConversationState(
  conversationId: string,
  action: "take_over" | "return_to_ai" | "close" | "mark_read"
): Promise<void> {
  const response = await apiFetch(`${API_URL}/conversations/${encodeURIComponent(conversationId)}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action })
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao atualizar a conversa"));
}

export async function updateConversationTags(conversation: Conversation, tags: string[]): Promise<EfeitoEtiquetas> {
  const response = await apiFetch(`${API_URL}/conversations/${encodeURIComponent(conversation.id)}/tags`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tags, conversation })
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao salvar etiquetas"));
  // o backend devolve o efeito real no cliente, para a tela poder dizer a
  // verdade ("etapa do cliente agora e Interesse") em vez de "salvo"
  return (await response.json()) as EfeitoEtiquetas;
}

export type EfeitoEtiquetas = { tags: string[]; customerId: string | null; stage: string | null };

export type LeadLabel = {
  id: string;
  slug: string;
  name: string;
  color: string;
  kind: "etapa" | "livre";
  sort_order: number;
  system: number;
};

export async function fetchLeadLabels(): Promise<LeadLabel[]> {
  const response = await apiFetch(`${API_URL}/lead-labels`);
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao carregar etiquetas"));
  return ((await response.json()) as { labels: LeadLabel[] }).labels ?? [];
}

export async function createLeadLabel(name: string, kind: "etapa" | "livre" = "livre"): Promise<LeadLabel> {
  const response = await apiFetch(`${API_URL}/lead-labels`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, kind })
  });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao criar etiqueta"));
  return ((await response.json()) as { label: LeadLabel }).label;
}

export async function deleteLeadLabel(id: string): Promise<void> {
  const response = await apiFetch(`${API_URL}/lead-labels/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao apagar etiqueta"));
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  return payload?.error || fallback;
}

export async function uploadMedia(input: { conversationId: string; file: File | Blob; fileName: string; kind: string }) {
  const form = new FormData();
  form.set("conversation_id", input.conversationId);
  form.set("kind", input.kind);
  form.set("file", input.file, input.fileName);
  const response = await apiFetch(`${API_URL}/media/upload`, {
    method: "POST",
    body: form
  });
  if (!response.ok) throw new Error("Failed to upload media");
  return response.json() as Promise<{ url: string; contentType: string; key: string; name: string; size: number }>;
}

export async function fetchResource(resource: ResourceName): Promise<ResourceResponse> {
  const response = await apiFetch(`${API_URL}/resources/${resource}`);
  if (!response.ok) throw new Error("Failed to load resource");
  return response.json() as Promise<ResourceResponse>;
}

export async function createProduct(input: {
  name: string;
  sku?: string;
  category?: string;
  color?: string;
  price?: string;
  image_url?: string;
  stock?: string;
  agent_line?: string;
}): Promise<void> {
  const response = await apiFetch(`${API_URL}/resources/catalog`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) throw new Error("Failed to create product");
}

/**
 * Pega um token valido, renovando quando esta perto de vencer.
 *
 * Sem isto, o token expira (1h) e TODA tela passa a mostrar "Unauthorized",
 * com o usuario ainda aparecendo logado na barra lateral — que foi exatamente
 * o que aconteceu em producao.
 */
async function tokenValido(forcarRenovacao = false): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const sessao = data.session;
  if (!sessao) return null;

  const expiraEm = (sessao.expires_at ?? 0) * 1000;
  const faltaPouco = expiraEm - Date.now() < 60_000; // menos de 1 minuto

  if (forcarRenovacao || faltaPouco) {
    const { data: nova, error } = await supabase.auth.refreshSession();
    if (error || !nova.session) return null;
    return nova.session.access_token;
  }
  return sessao.access_token;
}

/**
 * Este 401 e da camada de autenticacao, ou de uma regra de negocio?
 *
 * A camada de autenticacao responde {"error":"Unauthorized"}. Qualquer
 * outra coisa e recusa de alguma rota, e recusa de rota nao derruba a
 * sessao de ninguem.
 */
async function ehSessaoMorta(r: Response): Promise<boolean> {
  try {
    /* Le uma COPIA: o corpo so da para ler uma vez, e quem chamou ainda
     * vai querer ler o dele. */
    const corpo = await r.clone().json().catch(() => null);
    const erro = String((corpo as any)?.error ?? "");
    if (!erro) return true;
    return /unauthorized|token|sess/i.test(erro);
  } catch {
    return true;
  }
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = await tokenValido();
  if (token) headers.set("authorization", `Bearer ${token}`);

  let response = await fetch(input, { ...init, headers });

  // 401 pode ser token vencido entre a checagem e a chamada: renova e tenta UMA vez
  if (response.status === 401) {
    const renovado = await tokenValido(true);
    if (renovado) {
      headers.set("authorization", `Bearer ${renovado}`);
      response = await fetch(input, { ...init, headers });
    }
    /* Sessao morta: sai limpo, em vez de deixar ele preso numa tela de erro.
     *
     * MAS so quando o 401 vem da camada de autenticacao. Uma rota que
     * responde 401 para dizer "esse valor esta errado" jogaria ele para
     * fora do sistema por um erro de digitacao -- foi o que aconteceu com
     * a senha da gaveta em 01/01: ele digitou, o servidor recusou com 401,
     * e a tela deslogou.
     *
     * Recusa de negocio usa 422 ou 429. Aqui, na duvida, EU NAO DESLOGO:
     * ficar preso numa tela de erro e chato; perder a sessao no meio do
     * trabalho e pior. */
    if (response.status === 401 && await ehSessaoMorta(response)) {
      await supabase.auth.signOut().catch(() => {});
      window.location.reload();
    }
  }

  return response;
}

/**
 * Versao tipada: recebe o caminho (sem host), devolve o JSON ja parseado
 * e transforma erro de API em Error com a mensagem do servidor.
 */
export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await apiFetch(`${API_URL}${path}`, { ...init, headers });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string; erros?: Record<string, string> } | null;
    const erro = new Error(payload?.error || `Falha na requisição (HTTP ${response.status})`);
    if (payload?.erros) (erro as Error & { erros?: Record<string, string> }).erros = payload.erros;
    /* O que NÃO entra no diagnóstico, porque não é defeito:
     *
     * 401 — sessão vencida; o apiFetch já renova sozinho.
     *
     * 503 de card não preenchido — é o estado normal de uma integração que
     * ainda não foi configurada. Registrar isso como erro encheu a tela de
     * diagnóstico de falso positivo: o card do Render apareceu 6 vezes como
     * "erro" só por estar esperando a chave. Quando tudo é erro, nada é
     * erro, e o problema de verdade se perde no meio.
     *
     * Erro de rede e os demais status continuam sendo registrados. */
    const aindaNaoConfigurado =
      response.status === 503 && /não configurad|nao configurad|em falta|Preencha/i.test(erro.message);

    if (response.status !== 401 && !aindaNaoConfigurado) {
      void registrarErro({ mensagem: erro.message, rota: path, httpStatus: response.status });
    }
    throw erro;
  }
  return response.json() as Promise<T>;
}

export async function createSale(input: Record<string, unknown>) {
  const response = await apiFetch(`${API_URL}/sales`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  if (!response.ok) throw new Error(await readApiError(response, "Falha ao registrar venda"));
  return response.json() as Promise<{ sale: Record<string, unknown>; cashback: number }>;
}

/**
 * Produtos do catálogo, do D1 — a fonte da verdade.
 *
 * O chat lia `/resources/catalog`, que aponta para a tabela `products` do
 * Supabase. Produto cadastrado na tela nova de Catálogo não aparecia aqui.
 */
export async function fetchCatalogProducts(termo = "") {
  const q = new URLSearchParams({ situacao: "ativo", limit: "200" });
  if (termo) q.set("q", termo);
  const r = await apiJson<{ produtos: Array<Record<string, unknown>> }>(`/catalog/products?${q.toString()}`);
  return (r.produtos ?? []).map((p) => ({
    ...p,
    // a tela usa `price` em reais e `image_url` pronta para o <img>
    price: Number(p.price_cents ?? 0) / 100,
    image_url: p.image_key ? `${API_URL}/media/${encodeURIComponent(String(p.image_key))}` : null,
    category: p.category_slug ?? null,
    active: Number(p.active ?? 0) === 1,
  }));
}
