import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { fetchLegacyMessages } from "./conversations";
import { comandoDeEnfileirar, conferir } from "../envio/porta";

/**
 * Rotas do conector: o que o ChatGPT pergunta ao CRM.
 *
 * Nao sao as rotas da tela. A tela pede dados e monta a resposta; o agente
 * precisa da resposta PRONTA, porque quem le e uma pessoa pelo celular, no
 * meio do dia. Entao cada rota devolve numeros ja comparados, tempo de espera
 * ja calculado e um resumo em texto, em vez de linhas cruas.
 *
 * Fuso de Manaus (UTC-4) em tudo: "hoje" aqui e o dia da loja, nao UTC.
 * Sem isso, das 20h a meia-noite o relatorio do dia viria vazio.
 */

const FUSO_MANAUS_MIN = -4 * 60;

/** Comeco do dia de Manaus, em ISO UTC — o formato gravado no banco. */
function inicioDoDiaManaus(diasAtras = 0): string {
  const agora = new Date();
  const emManaus = new Date(agora.getTime() + FUSO_MANAUS_MIN * 60_000);
  emManaus.setUTCHours(0, 0, 0, 0);
  emManaus.setUTCDate(emManaus.getUTCDate() - diasAtras);
  return new Date(emManaus.getTime() - FUSO_MANAUS_MIN * 60_000).toISOString();
}

/** "2h14" / "9min" — tempo que uma pessoa le sem converter nada. */
function duracaoLegivel(desde: string | null): string {
  if (!desde) return "—";
  const minutos = Math.max(0, Math.floor((Date.now() - new Date(desde).getTime()) / 60_000));
  if (minutos < 60) return `${minutos}min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `${horas}h${String(minutos % 60).padStart(2, "0")}`;
  return `${Math.floor(horas / 24)}d`;
}

function reais(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * GET /conector/painel — o resumo do dia.
 *
 * Responde de uma vez: quantas mensagens chegaram, quantas foram respondidas,
 * quem esta esperando, quanto se vendeu. E compara com ontem, porque numero
 * solto nao diz se o dia esta bom.
 */
export async function handlePainel(env: Env): Promise<Response> {
  const hoje = inicioDoDiaManaus(0);
  const ontem = inicioDoDiaManaus(1);

  const [mensagens, conversas, vendas, ontemVendas] = await Promise.all([
    env.DB.prepare(
      `SELECT
         SUM(CASE WHEN direction = 'inbound'  AND created_at >= ? THEN 1 ELSE 0 END) AS recebidas_hoje,
         SUM(CASE WHEN direction = 'outbound' AND created_at >= ? THEN 1 ELSE 0 END) AS enviadas_hoje,
         SUM(CASE WHEN direction = 'inbound'  AND created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS recebidas_ontem
       FROM messages`,
    ).bind(hoje, hoje, ontem, hoje).first<any>(),

    env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN unread_count > 0 THEN 1 ELSE 0 END) AS nao_lidas,
         SUM(CASE WHEN human_required = 1 THEN 1 ELSE 0 END) AS pedindo_humano,
         SUM(CASE WHEN assigned_user_id IS NOT NULL AND status <> 'closed' THEN 1 ELSE 0 END) AS em_atendimento,
         SUM(CASE WHEN last_customer_message_at >= ? THEN 1 ELSE 0 END) AS ativas_hoje
       FROM conversations
      WHERE interna = 0`,
    ).bind(hoje).first<any>(),

    env.DB.prepare(
      `SELECT COUNT(*) AS qtd, COALESCE(SUM(total_cents), 0) AS total
         FROM sales WHERE status <> 'cancelada' AND sold_at >= ?`,
    ).bind(hoje).first<any>(),

    env.DB.prepare(
      `SELECT COUNT(*) AS qtd, COALESCE(SUM(total_cents), 0) AS total
         FROM sales WHERE status <> 'cancelada' AND sold_at >= ? AND sold_at < ?`,
    ).bind(ontem, hoje).first<any>(),
  ]);

  const recebidasHoje = Number(mensagens?.recebidas_hoje ?? 0);
  const recebidasOntem = Number(mensagens?.recebidas_ontem ?? 0);
  const esperando = Number(conversas?.nao_lidas ?? 0);
  const pedindoHumano = Number(conversas?.pedindo_humano ?? 0);
  const vendasHoje = Number(vendas?.qtd ?? 0);
  const faturado = Number(vendas?.total ?? 0);

  const partes = [
    `${recebidasHoje} ${recebidasHoje === 1 ? "mensagem recebida" : "mensagens recebidas"} hoje`,
    `${Number(mensagens?.enviadas_hoje ?? 0)} respondida${Number(mensagens?.enviadas_hoje ?? 0) === 1 ? "" : "s"}`,
    esperando ? `${esperando} conversa${esperando === 1 ? "" : "s"} esperando resposta` : "nenhuma conversa esperando",
    pedindoHumano ? `${pedindoHumano} pedindo atendente` : null,
    vendasHoje ? `${vendasHoje} venda${vendasHoje === 1 ? "" : "s"} somando ${reais(faturado)}` : "nenhuma venda registrada hoje",
  ].filter(Boolean);

  return jsonResponse({
    resumo: partes.join(" · "),
    // O que mais importa primeiro: quem esta esperando e o que precisa de gente.
    precisa_de_atencao: esperando > 0 || pedindoHumano > 0,
    mensagens: {
      recebidas_hoje: recebidasHoje,
      enviadas_hoje: Number(mensagens?.enviadas_hoje ?? 0),
      recebidas_ontem: recebidasOntem,
      variacao_vs_ontem: recebidasOntem ? Math.round(((recebidasHoje - recebidasOntem) / recebidasOntem) * 100) : null,
    },
    conversas: {
      esperando_resposta: esperando,
      pedindo_atendente: pedindoHumano,
      em_atendimento: Number(conversas?.em_atendimento ?? 0),
      ativas_hoje: Number(conversas?.ativas_hoje ?? 0),
      total: Number(conversas?.total ?? 0),
    },
    vendas: {
      hoje: vendasHoje,
      faturado_hoje: reais(faturado),
      faturado_hoje_cents: faturado,
      ontem: Number(ontemVendas?.qtd ?? 0),
      faturado_ontem: reais(Number(ontemVendas?.total ?? 0)),
    },
  });
}

/**
 * GET /conector/espera — quem esta esperando, e ha quanto tempo.
 *
 * Ordenado pelo mais antigo: o cliente parado ha duas horas vem antes do que
 * chegou agora. Quem le precisa saber por onde comecar, nao a lista inteira.
 */
export async function handleEspera(env: Env, request: Request): Promise<Response> {
  const limite = Math.min(50, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 20)));
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.customer_name, c.channel_customer_id, c.channel, c.unread_count,
            c.human_required, c.last_customer_message_at, c.last_message_text,
            c.assigned_user_id, c.stage
       FROM conversations c
      WHERE (c.unread_count > 0 OR c.human_required = 1)
        AND COALESCE(c.status, '') <> 'closed'
      /* A conversa com o dono não é atendimento: contá-la faria o dono do
       * sistema aparecer como cliente esperando nas próprias métricas. */
        AND c.interna = 0
      ORDER BY c.last_customer_message_at ASC
      LIMIT ?`,
  ).bind(limite).all<any>();

  const linhas = (results ?? []).map((c: any) => ({
    conversa_id: c.id,
    cliente: c.customer_name || c.channel_customer_id || "Sem nome",
    telefone: c.channel_customer_id,
    canal: c.channel,
    esperando_ha: duracaoLegivel(c.last_customer_message_at),
    esperando_minutos: c.last_customer_message_at
      ? Math.floor((Date.now() - new Date(c.last_customer_message_at).getTime()) / 60_000)
      : null,
    mensagens_nao_lidas: Number(c.unread_count ?? 0),
    pediu_atendente: Boolean(c.human_required),
    ja_tem_atendente: Boolean(c.assigned_user_id),
    etapa: c.stage,
    ultima_mensagem: c.last_message_text,
  }));

  const maisAntiga = linhas[0];
  return jsonResponse({
    resumo: linhas.length
      ? `${linhas.length} conversa${linhas.length === 1 ? "" : "s"} esperando. A mais antiga é ${maisAntiga.cliente}, parada há ${maisAntiga.esperando_ha}.`
      : "Nenhuma conversa esperando resposta.",
    total: linhas.length,
    conversas: linhas,
  });
}

/**
 * GET /conector/atendimentos — quem esta atendendo quem.
 *
 * O e-mail do atendente vem do Supabase, que nao da para juntar numa query do
 * D1. Devolvemos o id e o tempo; quem quiser o nome cruza em Usuarios.
 */
export async function handleAtendimentos(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.customer_name, c.channel_customer_id, c.assigned_user_id,
            c.human_assigned_at, c.automation_paused, c.current_agent, c.last_message_at
       FROM conversations c
      WHERE c.assigned_user_id IS NOT NULL
        AND COALESCE(c.status, '') <> 'closed'
        AND c.interna = 0
      ORDER BY c.human_assigned_at DESC
      LIMIT 50`,
  ).all<any>();

  const linhas = (results ?? []).map((c: any) => ({
    conversa_id: c.id,
    cliente: c.customer_name || c.channel_customer_id || "Sem nome",
    atendente_id: c.assigned_user_id,
    atendendo_ha: duracaoLegivel(c.human_assigned_at),
    ia_pausada: Boolean(c.automation_paused),
    agente: c.current_agent,
    ultima_mensagem_em: c.last_message_at,
  }));

  const porAtendente = new Map<string, number>();
  for (const l of linhas) porAtendente.set(l.atendente_id, (porAtendente.get(l.atendente_id) ?? 0) + 1);

  return jsonResponse({
    resumo: linhas.length
      ? `${linhas.length} conversa${linhas.length === 1 ? "" : "s"} em atendimento, com ${porAtendente.size} atendente${porAtendente.size === 1 ? "" : "s"}.`
      : "Ninguém está com conversa assumida no momento.",
    total: linhas.length,
    por_atendente: [...porAtendente.entries()].map(([id, qtd]) => ({ atendente_id: id, conversas: qtd })),
    atendimentos: linhas,
  });
}

/** GET /conector/vendas — vendas do periodo, com quem vendeu e como pagou. */
export async function handleVendasConector(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const dias = Math.min(90, Math.max(0, Number(url.searchParams.get("dias") ?? 0)));
  const desde = inicioDoDiaManaus(dias);

  const [linhas, totais] = await Promise.all([
    env.DB.prepare(
      `SELECT id, customer_name, customer_phone, product_name, product_sku, quantity,
              total_cents, payment_method, channel, origin, status, sold_by, sold_at
         FROM sales
        WHERE sold_at >= ? AND status <> 'cancelada'
        ORDER BY sold_at DESC LIMIT 100`,
    ).bind(desde).all<any>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS qtd, COALESCE(SUM(total_cents), 0) AS total,
              COALESCE(AVG(total_cents), 0) AS ticket
         FROM sales WHERE sold_at >= ? AND status <> 'cancelada'`,
    ).bind(desde).first<any>(),
  ]);

  const qtd = Number(totais?.qtd ?? 0);
  const periodo = dias === 0 ? "hoje" : `nos últimos ${dias + 1} dias`;

  return jsonResponse({
    resumo: qtd
      ? `${qtd} venda${qtd === 1 ? "" : "s"} ${periodo}, somando ${reais(Number(totais?.total ?? 0))}. Ticket médio ${reais(Number(totais?.ticket ?? 0))}.`
      : `Nenhuma venda registrada ${periodo}.`,
    periodo,
    total_vendas: qtd,
    faturamento: reais(Number(totais?.total ?? 0)),
    ticket_medio: reais(Number(totais?.ticket ?? 0)),
    vendas: (linhas.results ?? []).map((v: any) => ({
      id: v.id,
      cliente: v.customer_name,
      telefone: v.customer_phone,
      produto: v.product_name,
      sku: v.product_sku,
      quantidade: v.quantity,
      valor: reais(v.total_cents),
      pagamento: v.payment_method,
      canal: v.channel,
      origem: v.origin,
      vendedor: v.sold_by,
      quando: v.sold_at,
    })),
  });
}

/** GET /conector/conversas/:id/mensagens — ler a conversa. */
export async function handleLerConversa(env: Env, id: string, request: Request): Promise<Response> {
  const limite = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 30)));

  const conversa = await env.DB.prepare(
    "SELECT id, customer_name, channel_customer_id, channel, stage, assigned_user_id, automation_paused, unread_count FROM conversations WHERE id = ?",
  ).bind(id).first<any>();
  if (!conversa) return jsonResponse({ error: "Conversa não encontrada." }, { status: 404 });

  const { results } = await env.DB.prepare(
    `SELECT id, direction, body, message_type, status, created_at, agent_name, sender_type
       FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?`,
  ).bind(id, limite).all<any>();

  let mensagens = (results ?? []).reverse().map((m: any) => ({
    de: m.direction === "inbound" ? "cliente" : m.sender_type === "agent" ? "ia" : "atendente",
    texto: m.body || `[${m.message_type}]`,
    quando: m.created_at,
  }));

  // Boa parte do historico ainda esta na base antiga. Sem isto o conector
  // responderia "nenhuma mensagem" para conversas que a tela mostra cheias —
  // pior que nao responder, porque parece um fato.
  if (!mensagens.length && id.startsWith("legacy:")) {
    const fonte = id.startsWith("legacy:aline:") ? "aline" : "chat";
    const semPrefixo = id.replace(/^legacy:(chat|aline):/, "");
    const antigas = await fetchLegacyMessages(env, semPrefixo, fonte, { before: null, limit: limite });
    mensagens = antigas.map((m: any) => ({
      de: m.direction === "inbound" ? "cliente" : m.sender_type === "agent" ? "ia" : "atendente",
      texto: m.body || `[${m.message_type}]`,
      quando: m.created_at,
    }));
  }

  return jsonResponse({
    conversa: {
      id: conversa.id,
      cliente: conversa.customer_name || conversa.channel_customer_id,
      telefone: conversa.channel_customer_id,
      canal: conversa.channel,
      etapa: conversa.stage,
      ia_pausada: Boolean(conversa.automation_paused),
      tem_atendente: Boolean(conversa.assigned_user_id),
      nao_lidas: Number(conversa.unread_count ?? 0),
    },
    mensagens,
  });
}

/**
 * GET /conector/clientes-pendentes — cadastro incompleto.
 *
 * "Pendente" e o que impede a proxima acao: sem nome nao da para tratar pelo
 * nome; sem endereco nao da para entregar. Por isso cada linha diz o que falta.
 */
export async function handleClientesPendentes(env: Env, request: Request): Promise<Response> {
  const limite = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 30)));
  const { results } = await env.DB.prepare(
    `SELECT id, name, phone, email, document, address_street, address_city, stage, last_interaction_at,
            (SELECT COUNT(*) FROM sales s WHERE s.customer_id = customers.id AND s.status <> 'cancelada') AS compras
       FROM customers
      WHERE name IS NULL OR name = '' OR address_street IS NULL OR address_street = ''
      ORDER BY COALESCE(last_interaction_at, created_at) DESC
      LIMIT ?`,
  ).bind(limite).all<any>();

  const linhas = (results ?? []).map((c: any) => {
    const falta: string[] = [];
    if (!c.name) falta.push("nome");
    if (!c.email) falta.push("e-mail");
    if (!c.address_street) falta.push("endereço");
    if (!c.document) falta.push("CPF");
    return {
      cliente_id: c.id,
      nome: c.name || "Sem nome",
      telefone: c.phone,
      falta,
      ja_comprou: Number(c.compras ?? 0) > 0,
      etapa: c.stage,
      ultimo_contato: c.last_interaction_at,
    };
  });

  // quem ja comprou e esta incompleto e o caso mais caro: a venda aconteceu
  // e os dados nao foram pegos
  const comCompra = linhas.filter((l) => l.ja_comprou).length;

  return jsonResponse({
    resumo: linhas.length
      ? `${linhas.length} cliente${linhas.length === 1 ? "" : "s"} com cadastro incompleto${comCompra ? `, sendo ${comCompra} que já compraram` : ""}.`
      : "Nenhum cadastro pendente.",
    total: linhas.length,
    ja_compraram: comCompra,
    clientes: linhas,
  });
}

/**
 * POST /conector/conversas/:id/mensagens — enviar mensagem pelo chat.
 *
 * Exige escopo crm.write. A mensagem entra na outbox, nao sai direto: e a
 * outbox que respeita o intervalo entre envios. Um agente disparando sem fila
 * e o jeito mais rapido de derrubar o numero.
 */
export async function handleEnviarPeloConector(
  env: Env,
  id: string,
  request: Request,
  autor: string,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as { texto?: string };
  const texto = String(corpo.texto ?? "").trim();
  if (!texto) return jsonResponse({ error: "Informe o texto da mensagem." }, { status: 400 });
  if (texto.length > 4000) return jsonResponse({ error: "Mensagem longa demais (máximo 4000 caracteres)." }, { status: 400 });

  const conversa = await env.DB.prepare(
    "SELECT id, channel, channel_customer_id, channel_account_id FROM conversations WHERE id = ?",
  ).bind(id).first<any>();
  if (!conversa) return jsonResponse({ error: "Conversa não encontrada." }, { status: 404 });

  const agora = new Date().toISOString();
  const mensagemId = crypto.randomUUID();

  /* Pela PORTA, com origem "comando".
   *
   * É ELE mandando, pelo ChatGPT: não leva as travas de horário e teto,
   * porque recusar a mensagem que ele acabou de pedir às 22h seria
   * estragar o atendimento para resolver um problema que ele não tem.
   *
   * Mas CONTA na rajada: a consulta só dispensa "pessoa". Então, se ele
   * mandar muita coisa de uma vez, quem recua são as automações — que é
   * a ordem certa de ceder.
   *
   * Recusada, nada é gravado: mensagem registrada e não enviada é a
   * pior das duas: ele acha que falou e a pessoa nunca recebeu. */
  const pedido = {
    conversaId: id,
    telefone: conversa.channel_customer_id,
    canal: conversa.channel,
    contaDoCanal: conversa.channel_account_id ?? null,
    texto,
    origem: "comando" as const,
    outboxId: mensagemId,
  };

  const recusa = await conferir(env, pedido);
  if (recusa) {
    return jsonResponse({ error: `Não enfileirei: ${recusa}.` }, { status: 429 });
  }

  await env.DB.batch([
    comandoDeEnfileirar(env, pedido).comando,
    env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, channel, direction, sender_type, sender_id,
                             body, message_type, status, created_at, updated_at)
       VALUES (?, ?, ?, 'outbound', 'conector', ?, ?, 'text', 'sending', ?, ?)`,
    ).bind(crypto.randomUUID(), id, conversa.channel, autor, texto, agora, agora),
    env.DB.prepare("UPDATE conversations SET last_message_text = ?, last_message_at = ?, updated_at = ? WHERE id = ?")
      .bind(texto, agora, agora, id),
  ]);

  return jsonResponse({
    ok: true,
    resumo: "Mensagem colocada na fila de envio. Sai respeitando o intervalo entre mensagens.",
    mensagem_id: mensagemId,
  }, { status: 202 });
}
