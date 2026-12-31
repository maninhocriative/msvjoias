/**
 * Clientes.
 *
 * O fluxo que esta tela precisa atender, nas palavras da operacao:
 *   o cliente orça uma aliança no WhatsApp, NAO compra pelo delivery,
 *   vai ate a loja e fecha lá.
 *
 * Entao aqui tem que ser possivel:
 *   1. cadastrar de balcao com SO nome e telefone, em segundos
 *   2. ao cadastrar, o sistema achar sozinho a conversa dele no WhatsApp
 *   3. marcar aquela venda como PRESENCIAL, mantendo a origem (trafego)
 *
 * Sem o passo 3 a venda parece organica e o anuncio perde o credito.
 */
import { jsonResponse } from "../http/cors";
import { lerCentavos } from "@msvjoias/shared";
import { supabaseGet } from "../services/supabase-rest";
import type { AuthPrincipal } from "../middleware/auth";
import type { Env } from "../types";
import { chaveTelefone } from "../whatsapp/telefone.js";

const agora = () => new Date().toISOString();

/**
 * Normaliza telefone para E.164 sem "+".
 *
 * A regra "10 ou 11 digitos? poe 55" transforma numero dos Estados Unidos em
 * brasileiro — por isso so completamos quando o numero tem cara de brasileiro
 * E nao comeca com codigo de outro pais.
 */
export function normalizarTelefone(bruto: string | null | undefined): string | null {
  const d = String(bruto ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;   // DDD + numero, sem pais
  if (d.length >= 8 && d.length <= 15) return d;             // estrangeiro: aceita como veio
  return null;
}

/** Variacoes do mesmo numero: com e sem o nono digito. */
function variacoesTelefone(e164: string): string[] {
  const saida = new Set<string>([e164]);
  if (e164.startsWith("55")) {
    const ddd = e164.slice(2, 4);
    const resto = e164.slice(4);
    if (resto.length === 9 && resto.startsWith("9")) saida.add(`55${ddd}${resto.slice(1)}`);
    if (resto.length === 8) saida.add(`55${ddd}9${resto}`);
  }
  return [...saida];
}

/* ===================== listar ===================== */

/** GET /customers — lista com busca, filtro e paginacao. */
export async function handleCustomers(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const busca = (url.searchParams.get("q") ?? "").trim();
  const origem = url.searchParams.get("origem");
  const etapa = url.searchParams.get("etapa");
  // 20 por pagina: e o que a tela mostra. O limite alto continua valendo para
  // quem pedir de proposito (exportacao, campanha).
  const limite = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 20)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

  const where: string[] = ["1=1"];
  const params: unknown[] = [];

  if (busca) {
    const digitos = busca.replace(/\D/g, "");
    where.push("(LOWER(c.name) LIKE ? OR c.phone LIKE ? OR LOWER(COALESCE(c.email,'')) LIKE ?)");
    params.push(`%${busca.toLowerCase()}%`, `%${digitos || busca}%`, `%${busca.toLowerCase()}%`);
  }
  if (origem) { where.push("c.source = ?"); params.push(origem); }
  if (etapa) { where.push("c.stage = ?"); params.push(etapa); }

  const [linhas, totais, contagem] = await Promise.all([
    env.DB.prepare(
      `SELECT c.id, c.phone, c.name, c.email, c.area_code, c.city, c.source, c.notes,
              c.stage, c.stage_at, c.interest,
              c.address_city, c.address_state,
              c.marketing_opt_out, c.first_seen_at, c.last_interaction_at,
              c.created_at, c.updated_at,
              (SELECT GROUP_CONCAT(t.tag) FROM customer_tags t WHERE t.customer_id = c.id) AS tags_lista,
              (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status <> 'cancelada') AS compras,
              (SELECT COALESCE(SUM(s.total_cents), 0) FROM sales s WHERE s.customer_id = c.id AND s.status <> 'cancelada') AS gasto_cents,
              (SELECT MAX(s.sold_at) FROM sales s WHERE s.customer_id = c.id AND s.status <> 'cancelada') AS ultima_compra,
              (SELECT COALESCE(SUM(k.cents), 0) FROM customer_cashback k WHERE k.customer_id = c.id) AS cashback_cents
         FROM customers c
        WHERE ${where.join(" AND ")}
        ORDER BY COALESCE(c.last_interaction_at, c.created_at) DESC
        LIMIT ? OFFSET ?`,
    ).bind(...(params as any[]), limite, offset).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN marketing_opt_out = 0 THEN 1 ELSE 0 END) AS elegiveis,
              SUM(CASE WHEN source LIKE 'balcao%' THEN 1 ELSE 0 END) AS balcao,
              SUM(CASE WHEN name IS NULL OR name = '' THEN 1 ELSE 0 END) AS sem_nome
         FROM customers`,
    ).first<any>(),
    // total do filtro atual: sem ele a tela nao sabe quantas paginas existem
    env.DB.prepare(`SELECT COUNT(*) AS total FROM customers c WHERE ${where.join(" AND ")}`)
      .bind(...(params as any[])).first<{ total: number }>(),
  ]);

  const clientes = (linhas.results ?? []).map((linha: any) => ({
    ...linha,
    tags: String(linha.tags_lista ?? "").split(",").filter(Boolean),
  }));

  const totalFiltrado = contagem?.total ?? 0;
  return jsonResponse({
    clientes,
    resumo: {
      total: totais?.total ?? 0,
      elegiveis: totais?.elegiveis ?? 0,
      balcao: totais?.balcao ?? 0,
      semNome: totais?.sem_nome ?? 0,
    },
    paginacao: {
      limite,
      offset,
      total: totalFiltrado,
      pagina: Math.floor(offset / limite) + 1,
      paginas: Math.max(1, Math.ceil(totalFiltrado / limite)),
    },
  });
}

/* ===================== cadastro de balcao ===================== */

/**
 * POST /customers — cadastro rapido: so nome e telefone.
 *
 * Ja devolve se encontrou conversa no WhatsApp desse telefone, porque e isso
 * que permite ao vendedor ligar a venda de balcao ao atendimento que veio do anuncio.
 */
export async function handleCreateCustomer(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const nome = String(corpo?.nome ?? "").trim();
  const telefone = normalizarTelefone(corpo?.telefone);

  const erros: Record<string, string> = {};
  if (!nome) erros.nome = "Informe o nome do cliente";
  if (!telefone) erros.telefone = "Telefone inválido. Use DDD + número.";
  if (Object.keys(erros).length) return jsonResponse({ error: "Dados inválidos", erros }, { status: 422 });

  const jaExiste = await env.DB
    .prepare("SELECT id, name, phone FROM customers WHERE phone_key = ?")
    .bind(chaveTelefone(telefone)).first<any>();

  const ddd = telefone!.startsWith("55") ? telefone!.slice(2, 4) : null;
  const cidades: Record<string, string> = {
    "92": "Manaus/AM", "97": "Amazonas interior", "95": "Boa Vista/RR",
    "69": "Rondonia", "68": "Acre", "91": "Belem/PA", "93": "Santarem/PA", "96": "Macapa/AP",
  };

  let id: string;
  if (jaExiste) {
    // ja existe: completa o nome se estava vazio, mas nao sobrescreve o que ja havia
    id = jaExiste.id;
    await env.DB.prepare(
      `UPDATE customers
          SET name = COALESCE(NULLIF(name, ''), ?),
              notes = COALESCE(notes, ?),
              updated_at = ?
        WHERE id = ?`,
    ).bind(nome, String(corpo?.observacao ?? "") || null, agora(), id).run();
  } else {
    id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO customers
         (id, phone, name, country_code, area_code, city, notes, source,
          first_seen_at, last_interaction_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'balcao', ?, ?, ?, ?)`,
    ).bind(
      id, telefone, nome,
      telefone!.startsWith("55") ? "55" : null,
      ddd, ddd ? (cidades[ddd] ?? null) : null,
      String(corpo?.observacao ?? "") || null,
      agora(), agora(), agora(), agora(),
    ).run();
  }

  const conversas = await acharConversas(env, telefone!);

  return jsonResponse({
    cliente: await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(id).first(),
    jaExistia: Boolean(jaExiste),
    conversas,
    // o vendedor precisa saber disso na hora do cadastro
    dica: conversas.length
      ? "Este cliente já conversou com a loja. Vincule a venda ao atendimento para manter a origem."
      : "Nenhuma conversa encontrada para este número.",
    criadoPor: principal.id,
  }, { status: jaExiste ? 200 : 201 });
}

/* ===================== ligacao com as conversas ===================== */

/**
 * Procura conversas do telefone, no D1 e no historico legado do Supabase.
 * Testa as variacoes com e sem nono digito, senao o pareamento falha.
 */
async function acharConversas(env: Env, telefone: string) {
  const variacoes = variacoesTelefone(telefone);
  const marcadores = variacoes.map(() => "?").join(",");

  const doD1 = await env.DB.prepare(
    `SELECT id, channel, channel_customer_id, customer_name, stage, status,
            last_message_text, last_message_at, 'd1' AS fonte
       FROM conversations
      WHERE channel_customer_id IN (${marcadores})
      ORDER BY last_message_at DESC LIMIT 10`,
  ).bind(...variacoes).all<any>();

  let legado: any[] = [];
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const filtro = variacoes.map((v) => `contact_number.eq.${v}`).join(",");
    const linhas = await supabaseGet<any[]>(
      env,
      `/rest/v1/conversations?select=id,contact_name,contact_number,platform,last_message,last_message_at,lead_status&or=(${filtro})&order=last_message_at.desc&limit=10`,
      [],
    );
    legado = (linhas ?? []).map((r) => ({
      id: `legacy:chat:${r.id}`,
      channel: r.platform ?? "whatsapp",
      channel_customer_id: r.contact_number,
      customer_name: r.contact_name,
      stage: r.lead_status,
      status: "legacy",
      last_message_text: r.last_message,
      last_message_at: r.last_message_at,
      fonte: "legado",
    }));
  }

  return [...(doD1.results ?? []), ...legado];
}

/** GET /customers/:id — ficha completa, com conversas e compras. */
/**
 * GET /customers/:id — a ficha inteira numa chamada.
 *
 * Tudo junto de proposito: o card abre com a conversa, as compras e o extrato
 * de cashback ja na tela. Em chamadas separadas, cada bloco apareceria num
 * momento diferente e a ficha "pularia" enquanto a pessoa le.
 */
export async function handleCustomerDetail(env: Env, id: string): Promise<Response> {
  const cliente = await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(id).first<any>();
  if (!cliente) return jsonResponse({ error: "Cliente não encontrado" }, { status: 404 });

  const [tags, conversas, compras, cashback, mensagens] = await Promise.all([
    env.DB.prepare("SELECT tag FROM customer_tags WHERE customer_id = ? ORDER BY tag").bind(id).all<any>(),
    acharConversas(env, cliente.phone),
    env.DB.prepare(
      `SELECT id, product_name, product_sku, quantity, total_cents, discount_cents,
              payment_method, channel, origin, status, sold_by, sold_at
         FROM sales
        WHERE customer_id = ? OR customer_phone = ?
        ORDER BY sold_at DESC LIMIT 50`,
    ).bind(id, cliente.phone).all<any>(),
    env.DB.prepare(
      "SELECT id, cents, kind, sale_id, note, created_at FROM customer_cashback WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50",
    ).bind(id).all<any>(),
    ultimasMensagens(env, cliente.phone),
  ]);

  const linhasCompra = compras.results ?? [];
  const linhasCashback = cashback.results ?? [];

  return jsonResponse({
    cliente,
    tags: (tags.results ?? []).map((t: any) => t.tag),
    conversas,
    compras: linhasCompra,
    cashback: {
      saldoCents: linhasCashback.reduce((soma: number, l: any) => soma + Number(l.cents || 0), 0),
      movimentos: linhasCashback,
    },
    resumo: {
      compras: linhasCompra.filter((c: any) => c.status !== "cancelada").length,
      gastoCents: linhasCompra
        .filter((c: any) => c.status !== "cancelada")
        .reduce((soma: number, c: any) => soma + Number(c.total_cents || 0), 0),
      ultimaCompra: linhasCompra.find((c: any) => c.status !== "cancelada")?.sold_at ?? null,
    },
    mensagens,
  });
}

/**
 * Ultimas mensagens do cliente, de todas as conversas dele.
 *
 * E uma previa para a ficha, nao o chat: quem quer ler tudo abre o Inbox.
 * Por isso o limite baixo — a ficha nao pode demorar por causa do historico.
 */
async function ultimasMensagens(env: Env, telefone: string | null): Promise<any[]> {
  if (!telefone) return [];
  const variantes = variacoesTelefone(telefone);
  const marcadores = variantes.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.direction, m.body, m.message_type, m.media_url, m.created_at, m.conversation_id
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
      WHERE c.channel_customer_id IN (${marcadores})
      ORDER BY m.created_at DESC
      LIMIT 30`,
  ).bind(...variantes).all<any>();
  return (results ?? []).reverse();
}

/** PATCH /customers/:id — edita nome, observação e preferência de marketing. */
export async function handleUpdateCustomer(env: Env, id: string, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const campos: string[] = [];
  const params: unknown[] = [];

  // Cada campo editavel, com o nome que a tela usa de um lado e a coluna do
  // outro. Campo vazio vira NULL, nao string vazia: "" e "nao preenchido" sao
  // a mesma coisa para a pessoa, e tratar como NULL evita filtro furado.
  const TEXTOS: Record<string, string> = {
    nome: "name",
    email: "email",
    documento: "document",
    aniversario: "birthday",
    cidade: "city",
    observacao: "notes",
    cep: "address_zip",
    logradouro: "address_street",
    numero: "address_number",
    complemento: "address_complement",
    bairro: "address_district",
    cidadeEndereco: "address_city",
    estado: "address_state",
  };
  for (const [chave, coluna] of Object.entries(TEXTOS)) {
    if (corpo?.[chave] === undefined) continue;
    campos.push(`${coluna} = ?`);
    params.push(String(corpo[chave] ?? "").trim() || null);
  }
  if (corpo?.etapa !== undefined) {
    // stage_at so muda quando a etapa muda: e dele que sai "parado ha N dias"
    const etapa = String(corpo.etapa ?? "").trim() || null;
    campos.push("stage = ?", "stage_at = CASE WHEN COALESCE(stage,'') <> COALESCE(?,'') THEN ? ELSE stage_at END");
    params.push(etapa, etapa, agora());
  }
  if (corpo?.marketingOptOut !== undefined) {
    campos.push("marketing_opt_out = ?", "marketing_opt_out_at = ?");
    params.push(corpo.marketingOptOut ? 1 : 0, corpo.marketingOptOut ? agora() : null);
  }
  if (!campos.length) return jsonResponse({ error: "Nada para atualizar" }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(agora(), id);
  await env.DB.prepare(`UPDATE customers SET ${campos.join(", ")} WHERE id = ?`).bind(...(params as any[])).run();

  return jsonResponse({ cliente: await env.DB.prepare("SELECT * FROM customers WHERE id = ?").bind(id).first() });
}

/** PUT /customers/:id/tags — etiquetas do cliente. */
export async function handleCustomerTags(env: Env, id: string, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }
  const tags: string[] = Array.isArray(corpo?.tags)
    ? [...new Set(corpo.tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 20) as string[]
    : [];

  const statements = [env.DB.prepare("DELETE FROM customer_tags WHERE customer_id = ?").bind(id)];
  for (const tag of tags) {
    statements.push(
      env.DB.prepare("INSERT OR IGNORE INTO customer_tags (id, customer_id, tag, created_at) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, tag, agora()),
    );
  }
  await env.DB.batch(statements);
  return jsonResponse({ id, tags });
}

/** GET /customers/buscar-por-telefone?telefone= — usado pelo balcao antes de cadastrar. */
export async function handleFindCustomerByPhone(env: Env, request: Request): Promise<Response> {
  const telefone = normalizarTelefone(new URL(request.url).searchParams.get("telefone"));
  if (!telefone) return jsonResponse({ error: "Telefone inválido" }, { status: 400 });

  const cliente = await env.DB.prepare("SELECT * FROM customers WHERE phone_key = ?").bind(chaveTelefone(telefone)).first();
  return jsonResponse({
    telefoneNormalizado: telefone,
    cliente: cliente ?? null,
    conversas: await acharConversas(env, telefone),
  });
}


/**
 * POST /customers/:id/cashback — lanca credito ou resgate.
 *
 * O saldo nunca e escrito: e a soma do extrato. Lancar e sempre acrescentar
 * uma linha, inclusive para corrigir um erro — assim o historico continua
 * explicando como se chegou no numero de hoje.
 */
export async function handleCustomerCashback(
  env: Env,
  id: string,
  request: Request,
  usuario: string,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as {
    valor?: number | string; tipo?: string; observacao?: string; vendaId?: string;
  };

  const cliente = await env.DB.prepare("SELECT id FROM customers WHERE id = ?").bind(id).first<{ id: string }>();
  if (!cliente) return jsonResponse({ error: "Cliente não encontrado" }, { status: 404 });

  // mesmo leitor da tela: se os dois lados lessem "25.00" de formas
  // diferentes, o saldo gravado nao seria o que a pessoa digitou
  const centavosInformados = lerCentavos(corpo.valor);
  if (centavosInformados === null || centavosInformados === 0) {
    return jsonResponse({ error: "Informe um valor diferente de zero." }, { status: 400 });
  }

  const tipo = ["venda", "resgate", "ajuste", "expiracao"].includes(String(corpo.tipo))
    ? String(corpo.tipo)
    : "ajuste";
  // resgate e expiracao sempre saem do saldo, mesmo se vierem com sinal positivo
  const sinal = tipo === "resgate" || tipo === "expiracao" ? -1 : 1;
  const cents = sinal * Math.abs(centavosInformados);

  const saldoAtual = await env.DB.prepare(
    "SELECT COALESCE(SUM(cents), 0) AS saldo FROM customer_cashback WHERE customer_id = ?",
  ).bind(id).first<{ saldo: number }>();
  const saldo = Number(saldoAtual?.saldo ?? 0);
  // sem saldo negativo: dar cashback que nao existe vira prejuizo no balcao
  if (cents < 0 && saldo + cents < 0) {
    return jsonResponse(
      { error: `Saldo insuficiente. O cliente tem R$ ${(saldo / 100).toFixed(2).replace(".", ",")}.` },
      { status: 400 },
    );
  }

  await env.DB.prepare(
    "INSERT INTO customer_cashback (id, customer_id, cents, kind, sale_id, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(), id, cents, tipo, corpo.vendaId || null,
    String(corpo.observacao ?? "").trim() || null, usuario, agora(),
  ).run();

  return jsonResponse({ ok: true, saldoCents: saldo + cents });
}
