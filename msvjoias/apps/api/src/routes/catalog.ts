/**
 * Catalogo: busca que o agente vai usar e montagem do lote de cards.
 *
 * Nada aqui fala com o WhatsApp ainda. A rota entrega o plano pronto
 * (produtos + legendas + horario de cada card) e a outbox guarda a fila.
 * Quando o conector de envio existir, ele so consome a outbox.
 */
import {
  interpretarPedido, montarConsulta, planejarCards, resumoPorMaterial,
  clampIntervalo, equilibrarPorMaterial, limiteDeBusca, MENSAGEM_INTERRUPCAO,
  derivarAtributos, normalizeTerm,
  type ProdutoCard, type ContextoConversa, type FiltrosCatalogo,
} from "@msvjoias/shared";
import { jsonResponse } from "../http/cors";
import type { Env } from "../types";
import { comandoDeEnfileirar, conferir } from "../envio/porta";

const LIMITE_PADRAO = 8;
const LIMITE_MAXIMO = 20;

function limitar(valor: string | null): number {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return LIMITE_PADRAO;
  return Math.min(LIMITE_MAXIMO, Math.trunc(n));
}

function centavos(valor: string | null): number | null {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/** GET /catalog/search — interpreta a fala do cliente e devolve os produtos. */
export async function handleCatalogSearch(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const mensagem = url.searchParams.get("q") ?? "";
  const limite = limitar(url.searchParams.get("limit"));

  // o contexto vem da conversa (o que ja se sabia antes desta mensagem)
  const contexto: ContextoConversa = {
    category: url.searchParams.get("category"),
    color: url.searchParams.get("color"),
    material: url.searchParams.get("material"),
    priceMaxCents: centavos(url.searchParams.get("priceMax")),
  };

  const filtros = interpretarPedido(mensagem, contexto);
  const produtos = await buscarProdutos(env, filtros, limite);
  const { comImagem, semImagem } = separarPorImagem(produtos);

  return jsonResponse({
    filtros,
    total: produtos.length,
    produtos,
    resumo: resumoPorMaterial(produtos, filtros.priceMaxCents),
    // produto sem foto nao vira card de imagem; o agente manda como texto
    semImagem: semImagem.map((p) => p.sku),
    enviaveisComoCard: comImagem.length,
    // quando nao achou nada, devolve o porque para o agente nao inventar
    vazio: produtos.length === 0 ? await explicarVazio(env, filtros) : null,
  });
}

/**
 * Busca os produtos e equilibra o resultado entre materiais.
 *
 * Quando o cliente nao escolheu material, pede ao banco mais linhas do que vai
 * mostrar e depois reveza entre tungstenio e aco. Sem isso, "ate R$500"
 * ordenado por preco devolveria so aco e o cliente nunca veria tungstenio.
 */
async function buscarProdutos(env: Env, filtros: FiltrosCatalogo, limite: number): Promise<ProdutoCard[]> {
  const limiteSql = limiteDeBusca(limite, filtros.material);
  const { sql, params } = montarConsulta(filtros, limiteSql);
  const r = await env.DB.prepare(sql).bind(...(params as any[])).all<ProdutoCard>();
  return equilibrarPorMaterial(r.results ?? [], limite, filtros.material, filtros.sort);
}

/**
 * Card sem imagem nao pode ser enviado como imagem no WhatsApp.
 * Separa para o agente mandar esses como texto, em vez de falhar o envio.
 */
function separarPorImagem(produtos: ProdutoCard[]) {
  return {
    comImagem: produtos.filter((p) => Boolean(p.image_key)),
    semImagem: produtos.filter((p) => !p.image_key),
  };
}

/**
 * Quando a busca nao retorna nada, diz o que relaxar.
 * Evita o agente dizer "nao temos" quando na verdade so o teto estava baixo.
 */
async function explicarVazio(env: Env, filtros: FiltrosCatalogo) {
  if (!filtros.category) return { motivo: "sem_categoria", sugestao: "Perguntar que tipo de peça o cliente quer." };

  const base = await env.DB
    .prepare("SELECT COUNT(*) AS n, MIN(price_cents) AS menor FROM catalog_products WHERE active = 1 AND category_slug = ?")
    .bind(filtros.category).first<{ n: number; menor: number | null }>();

  if (!base || base.n === 0) {
    return { motivo: "categoria_sem_produto", sugestao: "Oferecer outra categoria." };
  }
  if (filtros.priceMaxCents && base.menor && base.menor > filtros.priceMaxCents) {
    return {
      motivo: "orcamento_abaixo_do_minimo",
      menorPrecoCents: base.menor,
      sugestao: "Informar o menor preço disponível em vez de dizer que não tem.",
    };
  }
  return { motivo: "combinacao_sem_resultado", sugestao: "Afrouxar cor ou material e perguntar a preferência." };
}

/** POST /catalog/cards — cria o lote e agenda os cards na outbox. */
export async function handleCatalogCards(env: Env, request: Request): Promise<Response> {
  let corpo: any;
  try {
    corpo = await request.json();
  } catch {
    return jsonResponse({ error: "JSON inválido" }, { status: 400 });
  }

  const conversationId = String(corpo?.conversationId ?? "").trim();
  if (!conversationId) return jsonResponse({ error: "conversationId é obrigatório" }, { status: 400 });

  const conversa = await env.DB
    .prepare("SELECT id, channel, channel_customer_id FROM conversations WHERE id = ?")
    .bind(conversationId).first<{ id: string; channel: string; channel_customer_id: string }>();
  if (!conversa) return jsonResponse({ error: "Conversa não encontrada" }, { status: 404 });

  const intervalMs = clampIntervalo(Number(corpo?.intervalMs ?? 3000));
  const limite = limitar(String(corpo?.limit ?? ""));
  const filtros = interpretarPedido(String(corpo?.q ?? ""), corpo?.contexto ?? {});
  const produtos = await buscarProdutos(env, filtros, limite);

  if (!produtos.length) {
    return jsonResponse({
      error: "Nenhum produto para os filtros informados",
      filtros,
      vazio: await explicarVazio(env, filtros),
    }, { status: 409 });
  }

  // so entram na fila de card os produtos que tem foto; os sem foto voltam
  // na resposta para o agente citar por texto, em vez de quebrar o envio
  const { comImagem, semImagem } = separarPorImagem(produtos);
  if (!comImagem.length) {
    return jsonResponse({
      error: "Nenhum produto com imagem para montar card",
      filtros,
      semImagem: semImagem.map((p) => p.sku),
    }, { status: 409 });
  }

  const abertura = resumoPorMaterial(comImagem, filtros.priceMaxCents);
  const plano = planejarCards(comImagem, { intervalMs, abertura });
  const agora = new Date().toISOString();
  const batchId = crypto.randomUUID();

  const statements = [
    env.DB.prepare(
      `INSERT INTO catalog_card_batches
         (id, conversation_id, status, total_cards, sent_cards, interval_ms, filters_json, started_at, created_at, updated_at)
       VALUES (?, ?, 'pending', ?, 0, ?, ?, ?, ?, ?)`,
    ).bind(batchId, conversationId, plano.totalCards, intervalMs, JSON.stringify(filtros), agora, agora, agora),
  ];

  /* Os cards passam pela PORTA, um a um.
   *
   * Um lote de catálogo é uma dúzia de imagens seguidas para a mesma
   * pessoa: exatamente o formato que a trava de rajada existe para pegar.
   * Antes ele escrevia direto na fila e não era contado por ninguém.
   *
   * Todos carregam o MESMO bloco: o lote é uma resposta, não doze. Foi
   * contar pedaço como mensagem que desconectou o número em 31/12.
   *
   * Recusado, nenhum card entra e o lote não nasce: meio lote na fila é
   * pior que lote nenhum -- o cliente recebe metade da vitrine. */
  for (const card of plano.cards) {
    const pedido = {
      conversaId: conversationId,
      telefone: conversa.channel_customer_id,
      canal: conversa.channel,
      texto: card.caption,
      tipo: "image",
      origem: "agente" as const,
      bloco: batchId,
      payloadJson: JSON.stringify({
        imageKey: card.imageKey, productId: card.productId, sku: card.sku,
      }),
      quando: new Date(card.scheduledFor),
      sku: card.sku,
      lote: batchId,
      posicaoNoLote: card.position,
    };

    const recusa = await conferir(env, pedido);
    if (recusa) {
      return jsonResponse({ error: `Não enviei a vitrine: ${recusa}.` }, { status: 429 });
    }

    statements.push(comandoDeEnfileirar(env, pedido).comando);
  }

  await env.DB.batch(statements);

  return jsonResponse({
    batchId,
    conversationId,
    filtros,
    plano: {
      totalCards: plano.totalCards,
      intervalMs: plano.intervalMs,
      duracaoTotalMs: plano.duracaoTotalMs,
      mensagemAbertura: plano.mensagemAbertura,
      mensagemInterrupcao: plano.mensagemInterrupcao,
      cards: plano.cards,
    },
    semImagem: semImagem.map((p) => p.sku),
  }, { status: 201 });
}

/**
 * GET /catalog/batches/:conversationId — lote em andamento nessa conversa.
 * O agente consulta isto quando o cliente escreve, para saber se deve pedir calma.
 */
export async function handleCardBatchStatus(env: Env, conversationId: string): Promise<Response> {
  const lote = await env.DB.prepare(
    `SELECT id, status, total_cards, sent_cards, interval_ms, interrupt_notice_sent, started_at
       FROM catalog_card_batches
      WHERE conversation_id = ? AND status IN ('pending','sending')
      ORDER BY created_at DESC LIMIT 1`,
  ).bind(conversationId).first<any>();

  if (!lote) return jsonResponse({ emAndamento: false });

  const pendentes = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM outbox_messages WHERE card_batch_id = ? AND status = 'pending'`,
  ).bind(lote.id).first<{ n: number }>();

  const faltam = pendentes?.n ?? 0;
  return jsonResponse({
    emAndamento: faltam > 0,
    batchId: lote.id,
    totalCards: lote.total_cards,
    enviados: lote.sent_cards,
    faltam,
    avisoJaEnviado: Boolean(lote.interrupt_notice_sent),
    // so avisa uma vez por lote, para nao virar spam
    deveAvisar: faltam > 0 && !lote.interrupt_notice_sent,
    mensagemInterrupcao: MENSAGEM_INTERRUPCAO,
  });
}

/** POST /catalog/batches/:id/interrupt — registra que o cliente escreveu no meio. */
export async function handleCardBatchInterrupt(env: Env, batchId: string): Promise<Response> {
  const lote = await env.DB
    .prepare("SELECT id, interrupt_notice_sent, status FROM catalog_card_batches WHERE id = ?")
    .bind(batchId).first<any>();
  if (!lote) return jsonResponse({ error: "Lote não encontrado" }, { status: 404 });

  const jaAvisou = Boolean(lote.interrupt_notice_sent);
  if (!jaAvisou) {
    await env.DB.prepare(
      "UPDATE catalog_card_batches SET interrupt_notice_sent = 1, interrupted_at = ?, updated_at = ? WHERE id = ?",
    ).bind(new Date().toISOString(), new Date().toISOString(), batchId).run();
  }

  return jsonResponse({
    batchId,
    avisoEnviadoAgora: !jaAvisou,
    mensagem: jaAvisou ? null : MENSAGEM_INTERRUPCAO,
  });
}

/** POST /catalog/batches/:id/cancel — cliente pediu para parar. */
export async function handleCardBatchCancel(env: Env, batchId: string): Promise<Response> {
  const agora = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE catalog_card_batches SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ?")
      .bind(agora, agora, batchId),
    env.DB.prepare("UPDATE outbox_messages SET status = 'cancelled', updated_at = ? WHERE card_batch_id = ? AND status = 'pending'")
      .bind(agora, batchId),
  ]);
  return jsonResponse({ batchId, status: "cancelled" });
}

/** GET /catalog/categories — categorias ativas com contagem e faixa de preco. */
export async function handleCatalogCategories(env: Env): Promise<Response> {
  const r = await env.DB.prepare(
    `SELECT c.slug, c.label, c.agent_line,
            COUNT(p.id) AS produtos,
            MIN(p.price_cents) AS menor_preco_cents,
            MAX(p.price_cents) AS maior_preco_cents
       FROM catalog_categories c
       LEFT JOIN catalog_products p ON p.category_slug = c.slug AND p.active = 1
      WHERE c.active = 1
      GROUP BY c.slug
      ORDER BY c.sort_order`,
  ).all();
  return jsonResponse({ categorias: r.results ?? [] });
}

/* ===================== gestao do catalogo (tela) ===================== */

/**
 * GET /catalog/products — listagem para a tela de Catalogo.
 *
 * Diferente de /catalog/search, que interpreta a fala do cliente: aqui quem
 * filtra e o operador, com filtros explicitos.
 */
export async function handleCatalogProducts(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const busca = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const categoria = url.searchParams.get("categoria");
  const material = url.searchParams.get("material");
  const cor = url.searchParams.get("cor");
  const situacao = url.searchParams.get("situacao");      // ativo | inativo | sem_foto | sem_estoque
  const ordem = url.searchParams.get("ordem") ?? "recentes";
  const limite = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? 60)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

  const where: string[] = ["1=1"];
  const params: unknown[] = [];

  if (busca) {
    where.push("(LOWER(p.name) LIKE ? OR LOWER(p.sku) LIKE ?)");
    params.push(`%${busca}%`, `%${busca}%`);
  }
  if (categoria) { where.push("p.category_slug = ?"); params.push(categoria); }
  if (material) { where.push("p.material = ?"); params.push(material); }
  if (cor) { where.push("p.color = ?"); params.push(cor); }
  if (situacao === "ativo") where.push("p.active = 1");
  if (situacao === "inativo") where.push("p.active = 0");
  if (situacao === "sem_foto") where.push("NOT EXISTS (SELECT 1 FROM catalog_product_images i WHERE i.product_id = p.id)");
  if (situacao === "sem_estoque") where.push("NOT EXISTS (SELECT 1 FROM catalog_product_sizes s WHERE s.product_id = p.id AND s.stock > 0)");

  const ordenacao =
    ordem === "preco_asc" ? "p.price_cents ASC" :
    ordem === "preco_desc" ? "p.price_cents DESC" :
    ordem === "nome" ? "p.name ASC" :
    "p.updated_at DESC";

  const [linhas, resumo, categorias] = await Promise.all([
    env.DB.prepare(
      `SELECT p.id, p.sku, p.name, p.category_slug, p.material, p.color, p.finish,
              p.shape, p.thickness_mm, p.price_cents, p.sold_per_unit, p.active,
              (SELECT r2_key FROM catalog_product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC LIMIT 1) AS image_key,
              (SELECT COALESCE(SUM(s.stock), 0) FROM catalog_product_sizes s WHERE s.product_id = p.id) AS estoque,
              (SELECT GROUP_CONCAT(s.size, ',') FROM catalog_product_sizes s WHERE s.product_id = p.id AND s.stock > 0) AS tamanhos
         FROM catalog_products p
        WHERE ${where.join(" AND ")}
        ORDER BY ${ordenacao}
        LIMIT ? OFFSET ?`,
    ).bind(...(params as any[]), limite, offset).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS ativos,
              SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM catalog_product_images i WHERE i.product_id = catalog_products.id) THEN 1 ELSE 0 END) AS sem_foto,
              SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM catalog_product_sizes s WHERE s.product_id = catalog_products.id AND s.stock > 0) THEN 1 ELSE 0 END) AS sem_estoque
         FROM catalog_products`,
    ).first<any>(),
    env.DB.prepare(
      `SELECT c.slug, c.label, COUNT(p.id) AS produtos
         FROM catalog_categories c
         LEFT JOIN catalog_products p ON p.category_slug = c.slug AND p.active = 1
        WHERE c.active = 1 GROUP BY c.slug ORDER BY c.sort_order`,
    ).all(),
  ]);

  return jsonResponse({
    produtos: linhas.results ?? [],
    resumo: {
      total: resumo?.total ?? 0,
      ativos: resumo?.ativos ?? 0,
      semFoto: resumo?.sem_foto ?? 0,
      semEstoque: resumo?.sem_estoque ?? 0,
    },
    categorias: categorias.results ?? [],
    paginacao: { limite, offset },
  });
}

/** GET /catalog/products/:id — ficha do produto com tamanhos e imagens. */
export async function handleCatalogProductDetail(env: Env, id: string): Promise<Response> {
  const produto = await env.DB.prepare(
    "SELECT * FROM catalog_products WHERE id = ? OR sku = ?",
  ).bind(id, id).first<any>();
  if (!produto) return jsonResponse({ error: "Produto não encontrado" }, { status: 404 });

  const [tamanhos, imagens] = await Promise.all([
    env.DB.prepare("SELECT size, stock FROM catalog_product_sizes WHERE product_id = ? ORDER BY size").bind(produto.id).all(),
    env.DB.prepare("SELECT r2_key, is_primary FROM catalog_product_images WHERE product_id = ? ORDER BY is_primary DESC, position").bind(produto.id).all(),
  ]);

  return jsonResponse({
    produto,
    tamanhos: tamanhos.results ?? [],
    imagens: imagens.results ?? [],
  });
}

/** PATCH /catalog/products/:id — liga/desliga e ajusta dados do produto. */
export async function handleUpdateCatalogProduct(env: Env, id: string, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const campos: string[] = [];
  const params: unknown[] = [];
  const mapa: Record<string, string> = {
    nome: "name", descricao: "description", material: "material",
    cor: "color", acabamento: "finish", formato: "shape",
  };
  for (const [chave, coluna] of Object.entries(mapa)) {
    if (corpo?.[chave] !== undefined) { campos.push(`${coluna} = ?`); params.push(String(corpo[chave]).trim() || null); }
  }
  if (corpo?.ativo !== undefined) { campos.push("active = ?"); params.push(corpo.ativo ? 1 : 0); }
  if (corpo?.precoCents !== undefined) {
    const v = Number(corpo.precoCents);
    if (!Number.isFinite(v) || v < 0) return jsonResponse({ error: "Preço inválido" }, { status: 422 });
    campos.push("price_cents = ?"); params.push(Math.round(v));
  }
  if (!campos.length) return jsonResponse({ error: "Nada para atualizar" }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(new Date().toISOString(), id);
  await env.DB.prepare(`UPDATE catalog_products SET ${campos.join(", ")} WHERE id = ?`).bind(...(params as any[])).run();

  /* Mudou o nome? Os sinônimos de busca precisam mudar junto.
   *
   * Eles nascem do nome e do SKU, e até agora só na criação. Renomear uma
   * peça deixava a IA achando pelo nome ANTIGO e cega para o novo — e nada
   * na tela mostrava isso, porque o catálogo exibia o nome certo o tempo
   * todo. O cliente pedia pelo nome novo e ouvia que não tinha.
   *
   * Só os de origem 'nome' são refeitos: sinônimo escrito à mão é decisão de
   * alguém, e apagar isso seria desfazer trabalho sem avisar. */
  const mudouONome = corpo?.nome !== undefined || corpo?.sinonimos !== undefined;
  if (mudouONome) {
    const atual = await env.DB.prepare("SELECT name, sku FROM catalog_products WHERE id = ?")
      .bind(id).first<{ name: string; sku: string }>();
    if (atual) {
      const ts = new Date().toISOString();
      const novos = aliasesDoProduto(atual.name, atual.sku, corpo?.sinonimos);
      const statements = [
        env.DB.prepare("DELETE FROM catalog_product_aliases WHERE product_id = ? AND origem = 'nome'").bind(id),
        ...novos.map((alias) =>
          env.DB.prepare(
            "INSERT OR IGNORE INTO catalog_product_aliases (id, product_id, alias, origem, created_at) VALUES (?, ?, ?, 'nome', ?)",
          ).bind(crypto.randomUUID(), id, alias, ts),
        ),
      ];
      await env.DB.batch(statements);
    }
  }

  return jsonResponse({
    produto: await env.DB.prepare("SELECT * FROM catalog_products WHERE id = ?").bind(id).first(),
    aliasesRefeitos: mudouONome,
  });
}

/**
 * POST /catalog/products — cadastra produto novo.
 *
 * Ponto central: todo produto cadastrado aqui precisa entrar no conhecimento
 * do agente — atributos normalizados, tamanhos com estoque e os aliases de
 * busca. Senao o agente nao acha o produto quando o cliente pedir.
 */
export async function handleCreateCatalogProduct(env: Env, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const sku = String(corpo?.sku ?? "").trim().toUpperCase();
  const nome = String(corpo?.nome ?? "").trim();
  const categoria = String(corpo?.categoria ?? "").trim();
  const precoCents = Math.round(Number(corpo?.precoCents ?? 0));

  const erros: Record<string, string> = {};
  if (!sku) erros.sku = "Informe o SKU";
  if (!nome) erros.nome = "Informe o nome do produto";
  if (!categoria) erros.categoria = "Escolha a categoria";
  if (!Number.isFinite(precoCents) || precoCents <= 0) erros.precoCents = "Informe um preço maior que zero";
  if (Object.keys(erros).length) return jsonResponse({ error: "Dados inválidos", erros }, { status: 422 });

  const duplicado = await env.DB.prepare("SELECT id FROM catalog_products WHERE sku = ?").bind(sku).first();
  if (duplicado) return jsonResponse({ error: "Já existe produto com este SKU", erros: { sku: "SKU já usado" } }, { status: 409 });

  const categoriaOk = await env.DB.prepare("SELECT slug FROM catalog_categories WHERE slug = ?").bind(categoria).first();
  if (!categoriaOk) return jsonResponse({ error: "Categoria desconhecida", erros: { categoria: "Categoria não existe" } }, { status: 422 });

  // o que o nome nao disser, a serie do SKU responde; o que nem ela souber, fica null
  const derivado = derivarAtributos(nome, corpo?.descricao ?? null, sku);
  const material = normalizarOuNulo(corpo?.material) ?? derivado.material;
  const cor = normalizarOuNulo(corpo?.cor) ?? derivado.color;
  const acabamento = normalizarOuNulo(corpo?.acabamento) ?? derivado.finish;
  const formato = normalizarOuNulo(corpo?.formato) ?? derivado.shape;

  const id = crypto.randomUUID();
  const ts = new Date().toISOString();

  const statements = [
    env.DB.prepare(
      `INSERT INTO catalog_products
         (id, sku, category_slug, name, description, material, color, thickness_mm, finish, shape, feature,
          price_cents, sold_per_unit, unit_label, included_items, restrictions, recommended_when, avoid_when,
          commercial_notes, agent_line, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, sku, categoria, nome, String(corpo?.descricao ?? "") || null,
      material, cor, Number(corpo?.espessuraMm) || derivado.thickness_mm, acabamento, formato, derivado.feature,
      precoCents, categoria === "aliancas" ? 1 : 0, categoria === "aliancas" ? "unidade" : null,
      String(corpo?.itensInclusos ?? "") || null, String(corpo?.restricoes ?? "") || null,
      String(corpo?.recomendadoQuando ?? "") || null, String(corpo?.evitarQuando ?? "") || null,
      String(corpo?.notasComerciais ?? "") || null, String(corpo?.falaDoAgente ?? "") || null,
      corpo?.ativo === false ? 0 : 1, ts, ts,
    ),
  ];

  // tamanhos com estoque
  const tamanhos: Array<{ tamanho: string; estoque: number }> = Array.isArray(corpo?.tamanhos) ? corpo.tamanhos : [];
  for (const t of tamanhos) {
    const tamanho = String(t?.tamanho ?? "").trim();
    if (!tamanho) continue;
    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO catalog_product_sizes (id, product_id, size, stock, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), id, tamanho, Math.max(0, Math.round(Number(t?.estoque ?? 0))), ts, ts),
    );
  }

  // aliases: e o que faz o agente achar o produto pela fala do cliente
  for (const alias of aliasesDoProduto(nome, sku, corpo?.sinonimos)) {
    statements.push(
      env.DB.prepare("INSERT OR IGNORE INTO catalog_product_aliases (id, product_id, alias, created_at) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, alias, ts),
    );
  }

  await env.DB.batch(statements);

  return jsonResponse({
    produto: await env.DB.prepare("SELECT * FROM catalog_products WHERE id = ?").bind(id).first(),
    conhecimentoDoAgente: {
      material, cor, acabamento, formato,
      tamanhos: tamanhos.length,
      aliases: aliasesDoProduto(nome, sku, corpo?.sinonimos).length,
      pronto: Boolean(material || cor) && tamanhos.length > 0,
    },
  }, { status: 201 });
}

/** PUT /catalog/products/:id/sizes — tamanhos e estoque. */
export async function handleCatalogProductSizes(env: Env, id: string, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }
  const tamanhos: Array<{ tamanho: string; estoque: number }> = Array.isArray(corpo?.tamanhos) ? corpo.tamanhos : [];
  const ts = new Date().toISOString();

  const statements = [env.DB.prepare("DELETE FROM catalog_product_sizes WHERE product_id = ?").bind(id)];
  for (const t of tamanhos) {
    const tamanho = String(t?.tamanho ?? "").trim();
    if (!tamanho) continue;
    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO catalog_product_sizes (id, product_id, size, stock, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), id, tamanho, Math.max(0, Math.round(Number(t?.estoque ?? 0))), ts, ts),
    );
  }
  await env.DB.batch(statements);

  const r = await env.DB.prepare("SELECT size, stock FROM catalog_product_sizes WHERE product_id = ? ORDER BY size").bind(id).all();
  return jsonResponse({ tamanhos: r.results ?? [] });
}

function normalizarOuNulo(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  return s || null;
}

/** Nome, SKU e sinonimos viram alias de busca, todos normalizados. */
function aliasesDoProduto(nome: string, sku: string, sinonimos: unknown): string[] {
  const lista = new Set<string>([normalizeTerm(nome), normalizeTerm(sku)]);
  if (Array.isArray(sinonimos)) {
    for (const s of sinonimos) {
      const n = normalizeTerm(String(s));
      if (n) lista.add(n);
    }
  }
  return [...lista].filter(Boolean);
}

/* ===================== fotos do produto ===================== */

/**
 * As fotos sao guardadas por SKU: `catalogo/<SKU>/principal.webp`.
 *
 * Por que por SKU e nao por id: quem abre o bucket consegue achar a foto do
 * produto sem consultar o banco. Ja salvou tempo mais de uma vez.
 */
function chaveDaFoto(sku: string, posicao: number, extensao: string): string {
  const limpo = String(sku || "sem-sku").replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 40);
  const nome = posicao === 0 ? "principal" : String(posicao);
  // o carimbo evita que a foto velha fique no cache do navegador
  return `catalogo/${limpo}/${nome}-${Date.now().toString(36)}.${extensao}`;
}

const TIPOS_DE_FOTO: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * POST /catalog/products/:id/imagens — sobe uma foto ja tratada.
 *
 * A imagem chega pronta do navegador: 1080x1080, WebP, comprimida. Aqui so
 * conferimos e guardamos. O Worker nao tem canvas, entao tratar aqui exigiria
 * serviço pago — e o navegador faz melhor, porque evita subir 5 MB.
 *
 * O limite de 2 MB existe para barrar quem chamar a rota direto, sem passar
 * pelo tratamento.
 */
export async function handleUploadProductImage(env: Env, id: string, request: Request): Promise<Response> {
  const produto = await env.DB.prepare("SELECT id, sku FROM catalog_products WHERE id = ?")
    .bind(id).first<{ id: string; sku: string }>();
  if (!produto) return jsonResponse({ error: "Produto não encontrado." }, { status: 404 });

  const forma = await request.formData().catch(() => null);
  const arquivo = forma?.get("arquivo");
  if (!(arquivo instanceof File)) return jsonResponse({ error: "Envie o arquivo no campo 'arquivo'." }, { status: 400 });

  const extensao = TIPOS_DE_FOTO[arquivo.type];
  if (!extensao) {
    return jsonResponse({ error: `Formato ${arquivo.type || "desconhecido"} não aceito. Use WebP, JPEG ou PNG.` }, { status: 400 });
  }
  if (arquivo.size > 2 * 1024 * 1024) {
    return jsonResponse({ error: "A imagem passou de 2 MB. Ela deveria chegar já tratada pelo navegador." }, { status: 413 });
  }
  if (arquivo.size === 0) return jsonResponse({ error: "Arquivo vazio." }, { status: 400 });

  const atuais = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM catalog_product_images WHERE product_id = ?",
  ).bind(id).first<{ total: number }>();
  const quantas = Number(atuais?.total ?? 0);
  if (quantas >= 8) {
    return jsonResponse({ error: "Máximo de 8 fotos por produto." }, { status: 400 });
  }

  // a primeira foto de um produto vira a principal sozinha: produto sem
  // principal nao vira card no WhatsApp, e esquecer de marcar e comum
  const principal = quantas === 0 || forma?.get("principal") === "1";
  const chave = chaveDaFoto(produto.sku, principal ? 0 : quantas, extensao);

  await env.MEDIA_BUCKET.put(chave, await arquivo.arrayBuffer(), {
    httpMetadata: { contentType: arquivo.type, cacheControl: "public, max-age=31536000, immutable" },
  });

  const agora = new Date().toISOString();
  const comandos = [];
  if (principal) {
    comandos.push(env.DB.prepare("UPDATE catalog_product_images SET is_primary = 0 WHERE product_id = ?").bind(id));
  }
  comandos.push(
    env.DB.prepare(
      `INSERT INTO catalog_product_images (id, product_id, r2_key, content_type, bytes, position, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), id, chave, arquivo.type, arquivo.size, quantas, principal ? 1 : 0, agora),
  );
  comandos.push(env.DB.prepare("UPDATE catalog_products SET updated_at = ? WHERE id = ?").bind(agora, id));
  await env.DB.batch(comandos);

  return jsonResponse({ ok: true, r2_key: chave, is_primary: principal, bytes: arquivo.size });
}

/** DELETE /catalog/products/:id/imagens/:imagemId */
export async function handleDeleteProductImage(env: Env, id: string, imagemId: string): Promise<Response> {
  const imagem = await env.DB.prepare(
    "SELECT id, r2_key, is_primary FROM catalog_product_images WHERE id = ? AND product_id = ?",
  ).bind(imagemId, id).first<{ id: string; r2_key: string; is_primary: number }>();
  if (!imagem) return jsonResponse({ error: "Imagem não encontrada." }, { status: 404 });

  await env.MEDIA_BUCKET.delete(imagem.r2_key).catch(() => {
    // apagar no R2 pode falhar; o registro sai de qualquer jeito, senao a
    // tela mostra uma foto que nao carrega
  });
  await env.DB.prepare("DELETE FROM catalog_product_images WHERE id = ?").bind(imagemId).run();

  // o produto nao pode ficar sem principal: promove a proxima
  if (imagem.is_primary) {
    const proxima = await env.DB.prepare(
      "SELECT id FROM catalog_product_images WHERE product_id = ? ORDER BY position LIMIT 1",
    ).bind(id).first<{ id: string }>();
    if (proxima) {
      await env.DB.prepare("UPDATE catalog_product_images SET is_primary = 1 WHERE id = ?").bind(proxima.id).run();
    }
  }

  return jsonResponse({ ok: true });
}

/** PATCH /catalog/products/:id/imagens/:imagemId — marca como principal. */
export async function handleSetPrimaryImage(env: Env, id: string, imagemId: string): Promise<Response> {
  const imagem = await env.DB.prepare(
    "SELECT id FROM catalog_product_images WHERE id = ? AND product_id = ?",
  ).bind(imagemId, id).first<{ id: string }>();
  if (!imagem) return jsonResponse({ error: "Imagem não encontrada." }, { status: 404 });

  await env.DB.batch([
    env.DB.prepare("UPDATE catalog_product_images SET is_primary = 0 WHERE product_id = ?").bind(id),
    env.DB.prepare("UPDATE catalog_product_images SET is_primary = 1 WHERE id = ?").bind(imagemId),
  ]);
  return jsonResponse({ ok: true });
}

/** GET /catalog/products/:id/imagens */
export async function handleListProductImages(env: Env, id: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, r2_key, content_type, bytes, position, is_primary, created_at FROM catalog_product_images WHERE product_id = ? ORDER BY is_primary DESC, position",
  ).bind(id).all();
  return jsonResponse({ imagens: results ?? [] });
}
