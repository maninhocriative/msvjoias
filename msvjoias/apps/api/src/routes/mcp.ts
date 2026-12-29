import { handleAnotarNaMemoria, handleVestirOAgente } from "./agente-conector";
import type { Env } from "../types";
import type { AuthPrincipal, PermissionKey } from "../middleware/auth";
import {
  handlePainel, handleEspera, handleAtendimentos, handleVendasConector,
  handleClientesPendentes, handleLerConversa, handleEnviarPeloConector,
} from "./conector";
/* As acoes reusam as MESMAS rotas da tela. Reescrever a regra aqui seria
 * criar um segundo caminho para registrar venda -- e o dia em que um dos dois
 * mudasse, o CRM passaria a ter duas verdades. */
import { handleCreateSaleV2 } from "./sales-v2";
import { handleCreateOrder, handleOrders } from "./orders";
import { handleCreateCustomer, handleCustomers } from "./customers";
import { handleCatalogSearch } from "./catalog";
/* A MESMA montagem que o painel e o WhatsApp usam. Ver catalogo/card.ts:
 * um produto nao pode ter preco ou foto diferente dependendo de por onde se
 * pergunta. */
import { cardDoProduto, cardsPorBusca, MOTIVO_DA_FALTA } from "../catalogo/card";
import {
  handleAnaliseDaBase, handleAnaliseDeConversas, handleAprovarCampanha, handleCriarCampanha,
  handleListarCampanhas, handlePreviaDeCampanha,
} from "./campanhas";

/**
 * Servidor MCP — é por aqui que o ChatGPT fala com o CRM.
 *
 * MCP não é REST: é JSON-RPC 2.0 sobre HTTP. O cliente faz `initialize`,
 * pergunta `tools/list` e chama `tools/call`. As ações já existiam em
 * `conector.ts`; aqui é a casca do protocolo por cima delas.
 *
 * Por que isso em vez do OpenAPI que já publicamos: o `/openapi.json` serve
 * para GPT Actions, que exige criar um GPT personalizado. Como conector MCP,
 * o ChatGPT precisa de UMA URL e cuida do resto — e é isso que o Thiago quer:
 * colar um endereço e autorizar.
 */

/** A versão que respondemos. Se o cliente pedir outra, devolvemos a dele
 *  quando soubermos falar — senão a nossa, e ele decide. */
const VERSOES_CONHECIDAS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const VERSAO_PADRAO = "2025-06-18";

type Pedido = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

/**
 * Cada ferramenta diz o que exige para aparecer.
 *
 * `permissao`: a mesma do sistema (inbox, sales, customers...). Se a pessoa
 * que autorizou não tem, a ferramenta **nem aparece** na lista — melhor que
 * aparecer e recusar: o modelo não tenta, não erra e não promete ao usuário
 * algo que não vai acontecer.
 *
 * `escrita`: além da permissão, exige escopo `crm.write` no token. É o que
 * separa "ler o CRM" de "mandar mensagem para cliente".
 */
type Ferramenta = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  permissao: PermissionKey;
  escrita?: boolean;
};

const FERRAMENTAS: Ferramenta[] = [
  {
    name: "resumo_do_dia",
    title: "Como está o dia",
    description:
      "Como está o dia na loja: quantas mensagens chegaram e foram respondidas, " +
      "quantas conversas esperam resposta e quanto se vendeu — comparado com ontem. " +
      "Use isto primeiro para qualquer pergunta geral sobre a operação.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    permissao: "inbox",
  },
  {
    name: "quem_esta_esperando",
    title: "Clientes esperando resposta",
    description:
      "Quem está esperando resposta e há quanto tempo, do mais antigo para o mais novo. " +
      "Use quando perguntarem quem está esperando, se há mensagem sem responder, " +
      "ou por onde começar o atendimento.",
    inputSchema: {
      type: "object",
      properties: { limite: { type: "integer", description: "Quantas conversas trazer (padrão 20).", maximum: 50 } },
      additionalProperties: false,
    },
    permissao: "inbox",
  },
  {
    name: "quem_esta_atendendo",
    title: "Conversas em atendimento",
    description:
      "Quem assumiu qual conversa e há quanto tempo. Use quando perguntarem quem está " +
      "atendendo, se alguém está sobrecarregado, ou se a IA foi pausada em alguma conversa.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    permissao: "inbox",
  },
  {
    name: "consultar_vendas",
    title: "Vendas do período",
    description:
      "Vendas, faturamento, ticket médio, o que foi vendido, quem vendeu e como o cliente pagou.",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "integer", description: "0 = só hoje, 6 = últimos 7 dias, 29 = últimos 30.", maximum: 90 } },
      additionalProperties: false,
    },
    permissao: "sales",
  },
  {
    name: "cadastros_pendentes",
    title: "Clientes com cadastro incompleto",
    description:
      "Clientes com dados faltando, e o que falta em cada um. Quem já comprou e está " +
      "incompleto aparece destacado: é o caso mais caro.",
    inputSchema: {
      type: "object",
      properties: { limite: { type: "integer", maximum: 100 } },
      additionalProperties: false,
    },
    permissao: "customers",
  },
  {
    name: "vestir_o_agente",
    title: "Saber quem você é antes de falar com cliente",
    description:
      "CHAME ISTO ANTES de escrever qualquer mensagem a um cliente. Devolve a persona do " +
      "agente (como ele fala), as REGRAS que ele não pode quebrar e o que ele sabe sobre a " +
      "loja. Sem isso você vai responder com o seu jeito e inventar preço, prazo e desconto " +
      "que a loja não pratica. Se informar a conversa, vem também o que já se sabe do cliente.",
    inputSchema: {
      type: "object",
      properties: {
        agente: { type: "string", description: "Nome do agente, por exemplo Luna. Sem isso, usa o que estiver ligado." },
        conversa_id: { type: "string", description: "Para trazer junto o que se sabe desse cliente." },
      },
      additionalProperties: false,
    },
    permissao: "agents",
  },
  {
    name: "anotar_na_memoria",
    title: "Guardar algo que o agente aprendeu",
    description:
      "Guarda um fato para as próximas conversas, por exemplo a preferência de um cliente ou " +
      "uma dúvida que aparece sempre. EXIGE permissão de escrita. O que você anota NÃO passa a " +
      "valer na hora: fica esperando alguém revisar na tela de Agentes, porque memória que a " +
      "IA escreve e a IA lê de volta sem ninguém olhar é como ela se convence do que inventou.",
    inputSchema: {
      type: "object",
      properties: {
        conteudo: { type: "string", description: "Uma frase, direta. O que deve ser lembrado." },
        tipo: { type: "string", enum: ["aprendizado", "cliente"], description: "cliente exige conversa_id." },
        conversa_id: { type: "string", description: "De quem é, quando o tipo for cliente." },
      },
      required: ["conteudo"],
      additionalProperties: false,
    },
    permissao: "agents",
    escrita: true,
  },
  {
    name: "ler_conversa",
    title: "Ler as mensagens de uma conversa",
    description:
      "O que foi conversado com um cliente. Use para saber do que ele falou, qual produto " +
      "quis, ou para resumir um atendimento. O id vem de quem_esta_esperando ou quem_esta_atendendo.",
    inputSchema: {
      type: "object",
      properties: {
        conversa_id: { type: "string", description: "Id da conversa." },
        limite: { type: "integer", maximum: 100 },
      },
      required: ["conversa_id"],
      additionalProperties: false,
    },
    permissao: "inbox",
  },
  {
    name: "responder_no_chat",
    title: "Enviar mensagem ao cliente",
    description:
      "Envia uma mensagem no WhatsApp do cliente. EXIGE permissão de escrita. " +
      "Confirme o texto com a pessoa antes de enviar: quem recebe é um cliente de verdade.",
    inputSchema: {
      type: "object",
      properties: {
        conversa_id: { type: "string", description: "Id da conversa." },
        texto: { type: "string", description: "O que será enviado ao cliente.", maxLength: 4000 },
      },
      required: ["conversa_id", "texto"],
      additionalProperties: false,
    },
    permissao: "inbox",
    escrita: true,
  },
  {
    name: "registrar_venda",
    title: "Registrar uma venda",
    description:
      "Registra uma venda no CRM. Se o telefone for de alguém que já está na base, " +
      "a venda entra no cadastro existente e na conversa dele; se não for, o cliente " +
      "é cadastrado junto. Confirme o valor com a pessoa antes de registrar.",
    inputSchema: {
      type: "object",
      properties: {
        cliente_nome: { type: "string", description: "Nome de quem comprou." },
        produto: { type: "string", description: "O que foi vendido." },
        valor_reais: { type: "number", description: "Valor total em reais, ex: 349.90." },
        quantidade: { type: "number", description: "Quantas peças. Padrão 1." },
        cliente_telefone: { type: "string", description: "Com DDD. Liga a venda ao cadastro e à conversa." },
        canal: { type: "string", description: "presencial ou online." },
        origem: { type: "string", description: "De onde veio o cliente, ex: trafego, indicacao." },
      },
      required: ["cliente_nome", "produto", "valor_reais"],
      additionalProperties: false,
    },
    permissao: "sales",
    escrita: true,
  },
  {
    name: "criar_pedido",
    title: "Abrir um pedido",
    description:
      "Abre um pedido (encomenda) no CRM, com o quanto já foi pago. Use para o que " +
      "ainda vai ser produzido ou entregue — para o que já se concluiu, use registrar_venda.",
    inputSchema: {
      type: "object",
      properties: {
        cliente_nome: { type: "string" },
        produto: { type: "string" },
        valor_reais: { type: "number", description: "Total do pedido em reais." },
        pago_reais: { type: "number", description: "Quanto já foi pago. Padrão 0." },
        cliente_telefone: { type: "string" },
        observacao: { type: "string", description: "Gravação, tamanho, prazo combinado." },
      },
      required: ["cliente_nome", "produto", "valor_reais"],
      additionalProperties: false,
    },
    permissao: "orders",
    escrita: true,
  },
  {
    name: "cadastrar_cliente",
    title: "Cadastrar um cliente",
    description:
      "Põe alguém novo na base. Antes de usar, procure pelo telefone com " +
      "consultar_clientes: cadastro repetido quebra o histórico da pessoa.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        telefone: { type: "string", description: "Com DDD." },
        email: { type: "string" },
        observacao: { type: "string" },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    permissao: "customers",
    escrita: true,
  },
  {
    name: "consultar_clientes",
    title: "Procurar cliente",
    description:
      "Procura na base por nome ou telefone, e devolve o cadastro com o histórico. " +
      "Use antes de cadastrar alguém, para não duplicar.",
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Parte do nome ou do telefone." },
        limite: { type: "number", description: "Padrão 20." },
      },
      additionalProperties: false,
    },
    permissao: "customers",
  },
  {
    name: "analisar_base_de_clientes",
    title: "Quem está na hora de receber",
    description:
      "Lê a base e diz quantos clientes falaram com a loja há pouco, quantos estão " +
      "parados, quantos pediram para não receber, e se AGORA é hora de enviar — " +
      "janela de horário e quanto já saiu hoje. Use isto ANTES de propor qualquer " +
      "campanha: a resposta já vem com a leitura do risco.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    permissao: "campaigns",
  },
  {
    name: "analisar_conversas",
    title: "O que o pessoal está falando",
    description:
      "Lê as conversas recentes e devolve sobre o que os clientes têm falado, quem " +
      "ficou sem resposta e quem demonstrou interesse e não voltou. Use junto com " +
      "analisar_base_de_clientes para decidir a estratégia: a base diz QUEM existe, " +
      "isto diz o que eles querem.",
    inputSchema: {
      type: "object",
      properties: {
        dias: { type: "number", description: "Olhar os últimos tantos dias. Padrão 30." },
        limite: { type: "number", description: "Quantas conversas no máximo. Padrão 40." },
      },
      additionalProperties: false,
    },
    permissao: "inbox",
  },
  {
    name: "simular_campanha",
    title: "Quem receberia, sem enviar nada",
    description:
      "Monta o público para os filtros dados e devolve quantos receberiam, quantos " +
      "seriam recusados e por quê (pediu para sair, recebeu há pouco, está em " +
      "atendimento). Não cria nem envia nada. Use para ajustar o filtro antes de criar.",
    inputSchema: {
      type: "object",
      properties: {
        parado_ha_dias: { type: "number", description: "Só quem está sem falar há pelo menos tantos dias." },
        ativo_nos_ultimos_dias: { type: "number", description: "Só quem falou nos últimos tantos dias." },
        ja_comprou: { type: "boolean", description: "true = só quem já comprou; false = só quem nunca comprou." },
        limite: { type: "number", description: "Teto de pessoas. Padrão 500." },
      },
      additionalProperties: false,
    },
    permissao: "campaigns",
  },
  {
    name: "criar_campanha",
    title: "Criar campanha (em rascunho)",
    description:
      "Cria a campanha em RASCUNHO, com o público já calculado. Não envia nada: " +
      "uma pessoa precisa aprovar depois. Confirme o texto com quem pediu antes de criar.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        objetivo: { type: "string", description: "Para que serve, em uma frase." },
        mensagem: { type: "string", description: "O texto. Use {{primeiro_nome}} para o nome de quem recebe." },
        produto_sku: { type: "string", description: "SKU, quando a campanha mostra uma peça." },
        orientacao_agente: {
          type: "string",
          description:
            "Como o agente deve conduzir quem responder: tom, o que oferecer, quando passar " +
            "para uma pessoa. Sem isto o agente atende quem respondeu como contato novo, sem " +
            "saber por que foi procurado. Escreva sempre que criar campanha.",
        },
        parado_ha_dias: { type: "number" },
        ativo_nos_ultimos_dias: { type: "number" },
        ja_comprou: { type: "boolean" },
        limite: { type: "number" },
        teto_por_dia: { type: "number", description: "Quantas por dia, no máximo. Padrão 30." },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    permissao: "campaigns",
    escrita: true,
  },
  {
    name: "listar_campanhas",
    title: "Ver as campanhas",
    description: "Lista as campanhas com status, quantos receberam e quem aprovou.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    permissao: "campaigns",
  },
  {
    name: "ver_produto",
    title: "Ver um produto com foto",
    description:
      "Mostra um produto do catálogo com a FOTO, o nome, o preço e a descrição. " +
      "Aceita o SKU (ex: PF010003-01) ou o id. Use sempre que a pessoa pedir para " +
      "ver uma peça — a foto vem junto, não é um link para abrir.",
    inputSchema: {
      type: "object",
      properties: {
        produto: { type: "string", description: "SKU ou id do produto." },
      },
      required: ["produto"],
      additionalProperties: false,
    },
    permissao: "catalog",
  },
  {
    name: "consultar_catalogo",
    title: "Procurar no catálogo",
    description:
      "Procura peças no catálogo por nome, material ou categoria, com preço e estoque. " +
      "Use para responder sobre disponibilidade e valor antes de prometer qualquer coisa.",
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Ex: aliança tungstênio, cordão." },
        limite: { type: "number", description: "Padrão 20." },
      },
      additionalProperties: false,
    },
    permissao: "catalog",
  },
  {
    name: "consultar_pedidos",
    title: "Ver os pedidos",
    description:
      "Lista os pedidos e em que etapa cada um está — serve para saber o que está " +
      "em produção, o que espera pagamento e o que está pronto.",
    inputSchema: {
      type: "object",
      properties: {
        etapa: { type: "string", description: "Filtra por etapa. Sem isso, traz todas." },
        limite: { type: "number", description: "Padrão 30." },
      },
      additionalProperties: false,
    },
    permissao: "orders",
  },
];

/**
 * O ChatGPT descobre o OAuth por aqui (RFC 9728).
 *
 * Sem isto ele não sabe onde pedir autorização e pede uma chave de API, que
 * o conector MCP não aceita. É este arquivo que faz o botão "conectar"
 * aparecer em vez de um campo de token.
 */
export function handleRecursoProtegido(request: Request): Response {
  const base = new URL(request.url).origin;
  return Response.json(
    {
      resource: `${base}/mcp`,
      authorization_servers: [base],
      scopes_supported: ["crm.read", "crm.write"],
      bearer_methods_supported: ["header"],
    },
    { headers: { "access-control-allow-origin": "*" } },
  );
}

/**
 * Bytes para base64, em blocos.
 *
 * Byte a byte derruba o Worker: numa foto de 1 MB sao um milhao de
 * concatenacoes de string, e o limite de CPU estoura antes da resposta sair
 * -- do lado de fora isso aparece como "a conexao caiu", sem erro nenhum
 * para explicar. Em blocos de 32 KB a mesma foto sai em milissegundos.
 */
function paraBase64(bytes: Uint8Array): string {
  const BLOCO = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += BLOCO) {
    bin += String.fromCharCode(...bytes.subarray(i, i + BLOCO));
  }
  return btoa(bin);
}

function resposta(corpo: unknown, status = 200): Response {
  return new Response(corpo === null ? null : JSON.stringify(corpo), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
      "access-control-allow-headers": "content-type,authorization,mcp-protocol-version,mcp-session-id",
      "access-control-expose-headers": "mcp-session-id,www-authenticate",
    },
  });
}

function erroRpc(id: unknown, codigo: number, mensagem: string): Response {
  return resposta({ jsonrpc: "2.0", id: id ?? null, error: { code: codigo, message: mensagem } });
}

/**
 * 401 com `WWW-Authenticate` apontando para a descoberta.
 *
 * É assim que o cliente MCP sabe que precisa autenticar e ONDE — um 401 seco
 * faria o ChatGPT desistir sem oferecer o login.
 */
export function naoAutorizado(request: Request): Response {
  const base = new URL(request.url).origin;
  return new Response(JSON.stringify({ error: "Autenticação necessária." }), {
    status: 401,
    headers: {
      "content-type": "application/json",
      "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "www-authenticate",
    },
  });
}

export async function handleMcp(env: Env, request: Request, principal: AuthPrincipal): Promise<Response> {
  /* Qualquer erro aqui dentro sai como JSON-RPC, com os cabeçalhos de CORS.
   *
   * Sem isto, uma exceção vira a resposta de erro padrão do runtime, que não
   * carrega CORS — e do lado do cliente aparece como "a conexão falhou". Foi
   * o que aconteceu com uma consulta que citava uma coluna inexistente:
   * gastei um tempo procurando problema de rede, porque o erro de verdade
   * não chegava a ser dito. Um erro precisa chegar nomeado. */
  try {
    return await servirMcp(env, request, principal);
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : String(erro);
    console.error("[mcp] falhou:", detalhe);
    return resposta({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: `Erro interno do CRM: ${detalhe.slice(0, 300)}` },
    }, 500);
  }
}

async function servirMcp(env: Env, request: Request, principal: AuthPrincipal): Promise<Response> {
  if (request.method === "GET") {
    // o cliente pode abrir um canal SSE; não usamos streaming, então 405 com
    // Allow diz a ele para seguir só com POST
    return new Response(null, { status: 405, headers: { allow: "POST, DELETE", "access-control-allow-origin": "*" } });
  }
  if (request.method === "DELETE") {
    // encerrar sessão: não guardamos estado entre chamadas, então nada a fazer
    return resposta(null, 204);
  }

  let pedido: Pedido;
  try {
    pedido = (await request.json()) as Pedido;
  } catch {
    return erroRpc(null, -32700, "JSON inválido.");
  }

  // aviso do cliente, sem resposta esperada
  if (!("id" in pedido) || pedido.id === undefined) {
    if (pedido.method?.startsWith("notifications/")) return resposta(null, 202);
  }

  switch (pedido.method) {
    case "initialize": {
      const pedida = String((pedido.params as { protocolVersion?: string })?.protocolVersion ?? "");
      return resposta({
        jsonrpc: "2.0",
        id: pedido.id,
        result: {
          protocolVersion: VERSOES_CONHECIDAS.includes(pedida) ? pedida : VERSAO_PADRAO,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "msvjoias-crm", title: "MSV Joias / ACIUM — CRM", version: "1.0.0" },
          instructions:
            "CRM da MSV Joias / ACIUM: atendimento no WhatsApp, vendas, clientes e catálogo. " +
            "Horários no fuso de Manaus (UTC-4). Comece por resumo_do_dia para perguntas gerais. " +
            `Você está conectado como ${principal.email ?? "usuário"} (${principal.role}). ` +
            "As ferramentas listadas são as que este usuário pode usar: não prometa o que não estiver na lista.",
        },
      });
    }

    case "ping":
      return resposta({ jsonrpc: "2.0", id: pedido.id, result: {} });

    case "tools/list": {
      // o que este usuário vê depende do papel dele no sistema
      const visiveis = FERRAMENTAS
        .filter((f) => principal.permissions[f.permissao])
        .filter((f) => !f.escrita || !(principal.conector && principal.somenteLeitura))
        // `permissao` e `escrita` são nossos; o cliente MCP não precisa deles
        .map(({ permissao, escrita, ...publica }) => publica);
      return resposta({ jsonrpc: "2.0", id: pedido.id, result: { tools: visiveis } });
    }

    case "tools/call":
      return chamarFerramenta(env, request, principal, pedido);

    default:
      return erroRpc(pedido.id, -32601, `Método não suportado: ${pedido.method}`);
  }
}

async function chamarFerramenta(
  env: Env,
  request: Request,
  principal: AuthPrincipal,
  pedido: Pedido,
): Promise<Response> {
  const params = (pedido.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
  const nome = String(params.name ?? "");
  const args = params.arguments ?? {};
  const base = new URL(request.url).origin;

  /**
   * Confere de novo na chamada, mesmo já tendo filtrado a lista.
   *
   * Filtrar a lista é para o modelo não tentar; conferir aqui é porque a
   * lista é uma sugestão — nada impede um cliente de chamar uma ferramenta
   * que não lhe foi oferecida.
   */
  const ferramenta = FERRAMENTAS.find((f) => f.name === nome);
  if (!ferramenta) return erroRpc(pedido.id, -32602, `Ferramenta desconhecida: ${nome}`);
  if (!principal.permissions[ferramenta.permissao]) {
    return conteudoDeErro(pedido.id, `Seu usuário não tem acesso a "${ferramenta.title}" neste sistema.`);
  }
  if (ferramenta.escrita && principal.conector && principal.somenteLeitura) {
    return conteudoDeErro(pedido.id, "Este conector tem permissão apenas de leitura (escopo crm.read).");
  }

  /* ver_produto responde fora do switch porque devolve IMAGEM, nao JSON.
   *
   * O resto das ferramentas vira texto; esta precisa entregar a foto de um
   * jeito que o ChatGPT mostre. Devolver image_key seria devolver um dado
   * interno, e devolver so o link obrigaria a pessoa a sair do chat para ver
   * a peca -- que e justamente o que ela pediu para ver. */
  if (nome === "ver_produto") {
    const chave = String(args.produto ?? "").trim();
    if (!chave) return conteudoDeErro(pedido.id, "Informe o SKU ou o id do produto.");

    const { card, falta } = await cardDoProduto(env, chave, base);
    if (!card) return conteudoDeErro(pedido.id, MOTIVO_DA_FALTA.sem_produto);

    const dados = {
      sku: card.sku,
      nome: card.nome,
      preco: card.preco,
      descricao: card.descricao,
      estoque: card.estoque,
      // a URL vai junto para quem quiser abrir, mas NAO e a resposta
      foto: card.imagemUrl,
      ...(falta ? { aviso: MOTIVO_DA_FALTA[falta] } : {}),
    };

    const conteudo: unknown[] = [{ type: "text", text: JSON.stringify(dados, null, 1) }];

    if (card.imageKey) {
      /* A foto vai como imagem, em base64, lida do R2 na hora.
       *
       * Assim ela aparece no chat mesmo que o conector nao consiga buscar
       * uma URL externa -- e aparece a foto ATUAL do produto, porque e lida
       * agora, nao guardada antes. */
      try {
        const objeto = await env.MEDIA_BUCKET.get(card.imageKey);
        if (objeto) {
          const bytes = new Uint8Array(await objeto.arrayBuffer());
          /* Teto de 4 MB: base64 cresce um terco, e passar disso faz a
           * resposta inteira falhar -- sem foto E sem dados, que e pior do
           * que foto por link. */
          if (bytes.byteLength <= 4 * 1024 * 1024) {
            conteudo.push({
              type: "image",
              data: paraBase64(bytes),
              mimeType: card.contentType || "image/jpeg",
            });
          } else {
            conteudo.push({
              type: "text",
              text: `A foto tem ${(bytes.byteLength / 1048576).toFixed(1)} MB e não cabe na resposta. Abra em: ${card.imagemUrl}`,
            });
          }
        }
      } catch (erro) {
        conteudo.push({
          type: "text",
          text: `Não consegui carregar a foto agora (${String(erro).slice(0, 80)}).`,
        });
      }
    }

    return resposta({
      jsonrpc: "2.0",
      id: pedido.id,
      result: { content: conteudo, structuredContent: dados, isError: false },
    });
  }

  /** Reaproveita as rotas do conector montando um Request interno. */
  const comoPedido = (caminho: string, init?: RequestInit) =>
    new Request(`${base}${caminho}`, init);

  try {
    let r: Response;

    switch (nome) {
      case "resumo_do_dia":
        r = await handlePainel(env);
        break;
      case "quem_esta_esperando":
        r = await handleEspera(env, comoPedido(`/conector/espera?limit=${Number(args.limite) || 20}`));
        break;
      case "quem_esta_atendendo":
        r = await handleAtendimentos(env);
        break;
      case "consultar_vendas":
        r = await handleVendasConector(env, comoPedido(`/conector/vendas?dias=${Number(args.dias) || 0}`));
        break;
      case "cadastros_pendentes":
        r = await handleClientesPendentes(env, comoPedido(`/conector/clientes-pendentes?limit=${Number(args.limite) || 30}`));
        break;
      case "vestir_o_agente": {
        r = await handleVestirOAgente(env, {
          nome: args.agente ? String(args.agente) : null,
          conversaId: args.conversa_id ? String(args.conversa_id) : null,
        });
        break;
      }
      case "anotar_na_memoria": {
        if (principal.conector && principal.somenteLeitura) {
          return conteudoDeErro(pedido.id, "Este conector tem permissão apenas de leitura (escopo crm.read).");
        }
        r = await handleAnotarNaMemoria(env, {
          conteudo: String(args.conteudo ?? ""),
          tipo: args.tipo === "cliente" ? "cliente" : "aprendizado",
          conversaId: args.conversa_id ? String(args.conversa_id) : null,
          quem: principal.email ?? "conector",
        });
        break;
      }
      case "ler_conversa": {
        const id = String(args.conversa_id ?? "");
        if (!id) return conteudoDeErro(pedido.id, "Informe conversa_id.");
        r = await handleLerConversa(env, id, comoPedido(`/conector/conversas/x/mensagens?limit=${Number(args.limite) || 30}`));
        break;
      }
      case "responder_no_chat": {
        // escrita respeita o escopo do token, como em qualquer outra rota
        if (principal.conector && principal.somenteLeitura) {
          return conteudoDeErro(pedido.id, "Este conector tem permissão apenas de leitura (escopo crm.read).");
        }
        const id = String(args.conversa_id ?? "");
        const texto = String(args.texto ?? "");
        if (!id || !texto) return conteudoDeErro(pedido.id, "Informe conversa_id e texto.");
        r = await handleEnviarPeloConector(
          env, id,
          comoPedido("/conector/conversas/x/mensagens", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ texto }),
          }),
          principal.email || principal.id,
        );
        break;
      }
      case "registrar_venda": {
        const reais = Number(args.valor_reais);
        if (!Number.isFinite(reais) || reais <= 0) {
          return conteudoDeErro(pedido.id, "Informe valor_reais maior que zero.");
        }
        r = await handleCreateSaleV2(
          env,
          comoPedido("/sales", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              clienteNome: String(args.cliente_nome ?? ""),
              produtoNome: String(args.produto ?? ""),
              // o CRM guarda centavos; reais vindos do modelo arredondam aqui,
              // num lugar so, em vez de em cada chamada
              valorCents: Math.round(reais * 100),
              quantidade: Number(args.quantidade) || 1,
              clienteTelefone: args.cliente_telefone ?? null,
              canal: args.canal ?? "presencial",
              origem: args.origem ?? "desconhecida",
            }),
          }),
          principal,
        );
        break;
      }
      case "criar_pedido": {
        const reais = Number(args.valor_reais);
        if (!Number.isFinite(reais) || reais <= 0) {
          return conteudoDeErro(pedido.id, "Informe valor_reais maior que zero.");
        }
        const pago = Number(args.pago_reais) || 0;
        if (pago > reais) {
          return conteudoDeErro(pedido.id, "O valor pago não pode passar do total do pedido.");
        }
        r = await handleCreateOrder(
          env,
          comoPedido("/orders", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              clienteNome: String(args.cliente_nome ?? ""),
              produtoNome: String(args.produto ?? ""),
              valorCents: Math.round(reais * 100),
              pagoCents: Math.round(pago * 100),
              clienteTelefone: args.cliente_telefone ?? null,
              observacao: args.observacao ?? null,
            }),
          }),
          principal.email || principal.id,
        );
        break;
      }
      case "cadastrar_cliente": {
        const nomeCliente = String(args.nome ?? "").trim();
        if (!nomeCliente) return conteudoDeErro(pedido.id, "Informe o nome.");
        r = await handleCreateCustomer(
          env,
          comoPedido("/customers", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              nome: nomeCliente,
              telefone: args.telefone ?? null,
              email: args.email ?? null,
              observacao: args.observacao ?? null,
            }),
          }),
          principal,
        );
        break;
      }
      case "consultar_clientes": {
        const q = encodeURIComponent(String(args.busca ?? ""));
        r = await handleCustomers(env, comoPedido(`/customers?q=${q}&limit=${Number(args.limite) || 20}`));
        break;
      }
      case "analisar_base_de_clientes":
        r = await handleAnaliseDaBase(env);
        break;
      case "simular_campanha":
        r = await handlePreviaDeCampanha(env, comoPedido("/campanhas/previa", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ filtros: {
            paradoHaDias: args.parado_ha_dias,
            ativoNosUltimosDias: args.ativo_nos_ultimos_dias,
            jaComprou: args.ja_comprou,
            limite: args.limite,
          } }),
        }));
        break;
      case "analisar_conversas":
        r = await handleAnaliseDeConversas(
          env, Number(args.dias) || 30, Number(args.limite) || 40,
        );
        break;
      case "listar_campanhas":
        r = await handleListarCampanhas(env);
        break;
      case "criar_campanha": {
        const nomeCampanha = String(args.nome ?? "").trim();
        if (!nomeCampanha) return conteudoDeErro(pedido.id, "Informe o nome da campanha.");
        if (!args.mensagem && !args.produto_sku) {
          return conteudoDeErro(pedido.id, "Informe a mensagem ou o produto que a campanha vai mostrar.");
        }
        r = await handleCriarCampanha(
          env,
          comoPedido("/campanhas", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              nome: nomeCampanha,
              objetivo: args.objetivo ?? null,
              mensagem: args.mensagem ?? null,
              produto_sku: args.produto_sku ?? null,
              orientacao_agente: args.orientacao_agente ?? null,
              teto_por_dia: args.teto_por_dia,
              filtros: {
                paradoHaDias: args.parado_ha_dias,
                ativoNosUltimosDias: args.ativo_nos_ultimos_dias,
                jaComprou: args.ja_comprou,
                limite: args.limite,
              },
            }),
          }),
          principal,
        );
        break;
      }
      case "consultar_catalogo": {
        /* Pela mesma montagem do painel, para a busca nao devolver preco ou
         * foto diferente do que a loja ve na tela. Cada item ja vem com a
         * URL da foto e com o aviso de quando o card nao da para montar --
         * assim o modelo sabe de antemao o que pode mandar por WhatsApp. */
        const itens = await cardsPorBusca(env, String(args.busca ?? ""), Number(args.limite) || 20, base);
        return resposta({
          jsonrpc: "2.0",
          id: pedido.id,
          result: {
            content: [{
              type: "text",
              text: JSON.stringify({
                total: itens.length,
                produtos: itens.map((c) => ({
                  sku: c.sku, nome: c.nome, preco: c.preco, descricao: c.descricao,
                  estoque: c.estoque, foto: c.imagemUrl,
                  pode_virar_card: Boolean(c.imageKey && c.precoCents),
                })),
                dica: "Para mostrar a peça com a foto, chame ver_produto com o sku.",
              }, null, 1),
            }],
            isError: false,
          },
        });
      }
      case "consultar_pedidos": {
        const etapa = args.etapa ? `&etapa=${encodeURIComponent(String(args.etapa))}` : "";
        r = await handleOrders(env, comoPedido(`/orders?limit=${Number(args.limite) || 30}${etapa}`));
        break;
      }
      default:
        return erroRpc(pedido.id, -32602, `Ferramenta desconhecida: ${nome}`);
    }

    const corpo = await r.json();
    // `isError` conta para o modelo que a chamada falhou, em vez de ele achar
    // que o erro é o conteúdo
    return resposta({
      jsonrpc: "2.0",
      id: pedido.id,
      result: {
        content: [{ type: "text", text: JSON.stringify(corpo, null, 1) }],
        structuredContent: corpo,
        isError: !r.ok,
      },
    });
  } catch (erro) {
    return conteudoDeErro(pedido.id, `Falha ao executar ${nome}: ${String(erro).slice(0, 180)}`);
  }
}

/** Erro de ferramenta vai no resultado, não no erro do JSON-RPC: o modelo
 *  precisa ler o motivo para decidir o que fazer. */
function conteudoDeErro(id: unknown, mensagem: string): Response {
  return resposta({
    jsonrpc: "2.0",
    id: id ?? null,
    result: { content: [{ type: "text", text: mensagem }], isError: true },
  });
}
