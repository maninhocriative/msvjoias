import type {} from "../types";

/**
 * Catalogo de acoes do conector, em OpenAPI.
 *
 * E por aqui que o ChatGPT descobre o que pode perguntar. Sem isto, o OAuth
 * funciona mas o agente nao sabe que perguntas fazer — e um cadeado numa
 * porta sem maçaneta.
 *
 * As descricoes sao escritas PARA O AGENTE: dizem quando usar cada acao, nao
 * so o que ela devolve. "Use quando perguntarem como esta o dia" leva a
 * chamada certa mais vezes do que "retorna metricas agregadas".
 */
export function handleOpenApi(request: Request): Response {
  const base = new URL(request.url).origin;

  const doc = {
    openapi: "3.1.0",
    info: {
      title: "MSV Joias / ACIUM — CRM",
      description:
        "Consulta e operação do CRM da loja: atendimento no WhatsApp, vendas, clientes e catálogo. " +
        "Todos os horários são do fuso de Manaus (UTC-4).",
      version: "1.0.0",
    },
    servers: [{ url: base }],
    security: [{ oauth: ["crm.read"] }],
    components: {
      securitySchemes: {
        oauth: {
          type: "oauth2",
          flows: {
            authorizationCode: {
              authorizationUrl: `${base}/oauth/authorize`,
              tokenUrl: `${base}/oauth/token`,
              scopes: {
                "crm.read": "Consultar atendimento, vendas, clientes e catálogo",
                "crm.write": "Enviar mensagem no chat e registrar dados",
              },
            },
          },
        },
      },
    },
    paths: {
      "/conector/painel": {
        get: {
          operationId: "resumoDoDia",
          summary: "Como está o dia",
          description:
            "Use quando perguntarem como está o dia, o movimento, quantas mensagens chegaram, " +
            "se tem gente esperando ou quanto se vendeu. Traz tudo de uma vez e compara com ontem. " +
            "É a primeira chamada para qualquer pergunta geral sobre a operação.",
          responses: { "200": { description: "Resumo do dia" } },
        },
      },
      "/conector/espera": {
        get: {
          operationId: "quemEstaEsperando",
          summary: "Clientes esperando resposta",
          description:
            "Use quando perguntarem quem está esperando, se tem mensagem sem responder, " +
            "há quanto tempo alguém está parado, ou quando quiserem saber por onde começar o atendimento. " +
            "Vem ordenado do mais antigo para o mais novo.",
          parameters: [{
            name: "limit", in: "query", required: false,
            schema: { type: "integer", default: 20, maximum: 50 },
            description: "Quantas conversas trazer.",
          }],
          responses: { "200": { description: "Fila de espera" } },
        },
      },
      "/conector/atendimentos": {
        get: {
          operationId: "quemEstaAtendendo",
          summary: "Conversas em atendimento",
          description:
            "Use quando perguntarem quem está atendendo, quem assumiu qual conversa, " +
            "se alguém está sobrecarregado, ou se a IA foi pausada em alguma conversa.",
          responses: { "200": { description: "Atendimentos em curso" } },
        },
      },
      "/conector/vendas": {
        get: {
          operationId: "consultarVendas",
          summary: "Vendas do período",
          description:
            "Use para qualquer pergunta sobre venda, faturamento, ticket médio, o que foi vendido, " +
            "quem vendeu ou como o cliente pagou.",
          parameters: [{
            name: "dias", in: "query", required: false,
            schema: { type: "integer", default: 0, maximum: 90 },
            description: "0 = só hoje, 6 = últimos 7 dias, 29 = últimos 30 dias.",
          }],
          responses: { "200": { description: "Vendas do período" } },
        },
      },
      "/conector/clientes-pendentes": {
        get: {
          operationId: "cadastrosPendentes",
          summary: "Clientes com cadastro incompleto",
          description:
            "Use quando perguntarem sobre cadastro pendente, dados faltando, clientes sem nome ou " +
            "sem endereço. Cada cliente vem com a lista do que falta. Quem já comprou e está " +
            "incompleto aparece destacado: é o caso mais caro.",
          parameters: [{
            name: "limit", in: "query", required: false,
            schema: { type: "integer", default: 30, maximum: 100 },
          }],
          responses: { "200": { description: "Cadastros pendentes" } },
        },
      },
      "/conector/conversas/{id}/mensagens": {
        get: {
          operationId: "lerConversa",
          summary: "Ler as mensagens de uma conversa",
          description:
            "Use para saber o que foi conversado com um cliente, do que ele falou, qual produto " +
            "quis, ou para resumir um atendimento. O id vem de quemEstaEsperando ou quemEstaAtendendo.",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" }, description: "Id da conversa." },
            { name: "limit", in: "query", required: false, schema: { type: "integer", default: 30, maximum: 100 } },
          ],
          responses: { "200": { description: "Mensagens da conversa" }, "404": { description: "Conversa não encontrada" } },
        },
        post: {
          operationId: "responderNoChat",
          summary: "Enviar mensagem ao cliente",
          description:
            "Envia uma mensagem no WhatsApp do cliente. EXIGE escopo crm.write. " +
            "A mensagem entra na fila e sai respeitando o intervalo entre envios — não sai na hora. " +
            "Confirme o texto com a pessoa antes de enviar: quem recebe é um cliente de verdade.",
          security: [{ oauth: ["crm.write"] }],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["texto"],
                  properties: {
                    texto: { type: "string", maxLength: 4000, description: "O que será enviado ao cliente." },
                  },
                },
              },
            },
          },
          responses: {
            "202": { description: "Mensagem na fila de envio" },
            "403": { description: "Conector sem permissão de escrita" },
          },
        },
      },
      "/customers": {
        get: {
          operationId: "buscarClientes",
          summary: "Buscar clientes",
          description:
            "Use para achar um cliente por nome, telefone ou e-mail, e para ver quanto ele já " +
            "comprou, o saldo de cashback e em que etapa do funil está.",
          parameters: [
            { name: "q", in: "query", required: false, schema: { type: "string" }, description: "Nome, telefone ou e-mail." },
            { name: "etapa", in: "query", required: false, schema: { type: "string" }, description: "interesse, negociando, comprou, perdido..." },
            { name: "limit", in: "query", required: false, schema: { type: "integer", default: 20, maximum: 200 } },
          ],
          responses: { "200": { description: "Clientes encontrados" } },
        },
      },
      "/catalog/products": {
        get: {
          operationId: "consultarCatalogo",
          summary: "Consultar o catálogo",
          description:
            "Use para saber preço, tamanhos, material e disponibilidade de um produto, " +
            "ou para listar o que existe de uma categoria.",
          parameters: [
            { name: "q", in: "query", required: false, schema: { type: "string" }, description: "Nome, SKU ou categoria." },
            { name: "limit", in: "query", required: false, schema: { type: "integer", default: 20 } },
          ],
          responses: { "200": { description: "Produtos do catálogo" } },
        },
      },
    },
  };

  return new Response(JSON.stringify(doc, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      // muda pouco: deixar o ChatGPT reler a cada chamada so gasta banda
      "cache-control": "public, max-age=300",
    },
  });
}
