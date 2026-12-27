import type { Env } from "../types";
import type { AuthPrincipal, PermissionKey } from "../middleware/auth";
import {
  handlePainel, handleEspera, handleAtendimentos, handleVendasConector,
  handleClientesPendentes, handleLerConversa, handleEnviarPeloConector,
} from "./conector";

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
