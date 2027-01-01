import { vigiarONumero } from "./seguranca/vigia";
import { rodarCampanhas } from "./campanhas/envio";
import { avisarODonoSePreciso } from "./agentes/aviso";
import { conferirAssinatura, urlDeMidia } from "./services/url-assinada";
import { handleMetaWebhookGet, handleMetaWebhookPost } from "./routes/webhooks/meta";
import { handleMcp, handleRecursoProtegido, naoAutorizado } from "./routes/mcp";
import { vigiarGateway } from "./vigia";
import { handleSessao, handleEntrada, handleFila, handleFilaResultado, handleDiarioDeConexao,
  handleVerDiario,
  handlePresenca, handleConversasAtivas, handleRecibos, handleMidiaRecebida } from "./routes/whatsapp-gateway";
import { handleOrders, handleOrderDetail, handleOrderStages, handleCreateOrder, handleUpdateOrder, handleDeleteOrder } from "./routes/orders";
import { handleOpenApi } from "./routes/openapi";
import { handlePainel, handleEspera, handleAtendimentos, handleVendasConector, handleClientesPendentes, handleLerConversa, handleEnviarPeloConector } from "./routes/conector";
import { handleOAuthMetadata, handleAuthorize, handleToken, handleRevoke, handleAutorizar, handleListarConectores, handleCriarConector, handleRevogarConector,
  handleRegistrarCliente } from "./routes/oauth";
import { handleListLabels, handleCreateLabel, handleDeleteLabel } from "./routes/lead-labels";
import { processMetaWebhookBatch } from "./queues/meta-webhook";
export { ConversationRoom } from "@msvjoias/realtime";
import type { Env } from "./types";
import { handleConversationAction, handleConversationMessages, handleConversationRealtime, handleConversationTags, handleDeleteMessage, handleConversations, handleSendConversationMessage } from "./routes/conversations";
import { handleDashboard } from "./routes/dashboard";
import { handleMediaGet, handleMediaUpload } from "./routes/media";
import { handleCreateProduct, handleResource } from "./routes/resources";
import { handleLegacyMigration } from "./routes/legacy-migration";
import { jsonResponse, optionsResponse } from "./http/cors";
import { authenticateRequest, can, type AuthPrincipal, type PermissionKey } from "./middleware/auth";
import { handleCreateUser, handleUpdateUserAccess, handleUsers, handleUpdateUserProfile } from "./routes/users";
import { handleCreateSaleV2, handleSaleContext, handleSales } from "./routes/sales-v2";
import {handleCardBatchCancel, handleCardBatchInterrupt, handleCardBatchStatus,
  handleCatalogCards, handleCatalogCategories, handleCatalogSearch,
  handleCatalogProducts, handleCatalogProductDetail, handleUpdateCatalogProduct,
  handleCreateCatalogProduct, handleCatalogProductSizes,
  handleListProductImages, handleUploadProductImage, handleDeleteProductImage, handleSetPrimaryImage
} from "./routes/catalog";
import {
  handleIntegrationAudit, handleIntegrations, handleIntegrationWebhooks,
  handlePushIntegration, handleRevealIntegration, handleSaveIntegration, handleTestIntegration,
} from "./routes/integrations";
import { handleClearResolvedErrors, handleErrors, handleReportError, handleResolveError } from "./routes/errors";
import { desconectarNumero, handleFotoDoContato, handleWhatsAppDisconnect, handleWhatsAppQr, handleWhatsAppStatus } from "./routes/whatsapp-connection";
import { chamar, credenciais, handleRenderDeploy, handleRenderStatus } from "./routes/render";
import { publicarSeOGatewayMudou } from "./routes/render-automatico";
import { handleWebhookGitHub } from "./routes/webhook-github";
import {
  handleApagarAgente, handleAtualizarAgente, handleCriarAgente, handleListarAgentes,
  handleListarMemorias,
  handleCriarMemoria,
  handleRevisarMemoria,
  handleApagarMemoria,
  handleVerPrompt
} from "./routes/agentes";
import { handleGravarCerebro, handleVerCerebro } from "./routes/agente-cerebro";
import { rodarResumos } from "./agentes/resumos-motor";
import { handleAcrescentar, handleCorrigirMemoria, handleEsquecer, handleVerMemoria } from "./routes/memoria";
import { handleMudarResposta, handleNovaResposta, handleSalvarPerfil, handleVerPerfil } from "./routes/perfil";
import { abrirComSenhaDeAdmin, fecharAgora } from "./agentes/senha-do-admin";
import { handleDecidirAprovacao, handleVerAprovacoes } from "./routes/aprovacoes";
import {
  handleAlternarGatilho, handleAnaliseDaBase, handleAprovarCampanha, handleCriarCampanha,
  handleLerPolitica, handleListarCampanhas, handleListarGatilhos, handlePreviaDeCampanha,
  handleSalvarPolitica,
} from "./routes/campanhas";
import {
  handleCreateCustomer, handleCustomerDetail, handleCustomers,
  handleCustomerTags, handleCustomerCashback, handleFindCustomerByPhone, handleUpdateCustomer,
} from "./routes/customers";

export default {
  /**
   * Cron a cada 5 minutos: mantém o gateway do WhatsApp de pé.
   * Ver apps/api/src/vigia.ts para o porquê das duas defesas.
   */
  async scheduled(_evento: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(vigiarGateway(env));

    /* Os resumos do dia, da semana, do mês e do ano.
     *
     * Chamado toda vez, mas só faz algo na hora certa em Manaus -- o dia
     * fecha às 23h, os outros de madrugada. Sem fato no período, não escreve
     * nada: resumo de dia vazio vira ruído que se multiplica no mês. */
    ctx.waitUntil(
      rodarResumos(env)
        .then((f) => { for (const x of f) console.log("[resumo]", JSON.stringify(x)); })
        .catch((e) => console.error("[resumo] falhei:", e)),
    );
    /* O Render não recebe aviso de push: o repositório foi ligado por URL
     * pública, sem a app do GitHub. Quem percebe que o gateway mudou somos
     * nós. Só publica quando o código DELE muda — é um monorepo, e publicar
     * a cada push derrubaria o WhatsApp na maioria das vezes à toa. */
    ctx.waitUntil(
      publicarSeOGatewayMudou(env, { credenciais: () => credenciais(env), chamar })
        .then((r) => {
          if (r.publicou) console.log(`[render] publiquei o gateway ${r.commit}`);
          else console.log(`[render] não publiquei: ${r.motivo}`);
        })
        .catch((e) => console.error("[render] falhei ao conferir:", e)),
    );

    /* A supervisora avisa o dono quando algo precisa dele.
     *
     * Ela não fala toda vez: só quando há urgente ou gente esperando, e no
     * máximo uma vez por hora. Aviso que quase sempre diz "tudo normal" é
     * aviso que a pessoa para de ler. */
    ctx.waitUntil(
      avisarODonoSePreciso(env)
        .then((r) => {
          if (r.avisou) console.log("[supervisao] avisei o dono");
          else console.log(`[supervisao] não avisei: ${r.motivo}`);
        })
        .catch((e) => console.error("[supervisao] falhei:", e)),
    );

    /* A campanha anda sozinha, um alvo por ciclo.
     *
     * A base é fria: 2.005 dos 2.007 contatos estão parados há mais de 90
     * dias. Disparar para base fria num número novo é a receita conhecida
     * de bloqueio, e o número da loja é um só. */
    ctx.waitUntil(
      rodarCampanhas(env)
        .then((r) => {
          if (r.enviou) console.log(`[campanha] "${r.campanha}" saiu para ${r.para.slice(0, 6)}…`);
          else console.log(`[campanha] nada saiu: ${r.motivo}`);
        })
        .catch((e) => console.error("[campanha] falhei:", e)),
    );

    /* O vigia do número roda ANTES de tudo o que pode mandar mensagem.
     *
     * Rodar depois deixaria a janela aberta: o ciclo em que o padrão se
     * fecha seria também o ciclo em que mais uma mensagem sai. */
    ctx.waitUntil(
      vigiarONumero(env, () => desconectarNumero(env))
        .then((r) => {
          if (r.desligou) console.warn(`[vigia] número DESLIGADO: ${r.motivo}`);
          else if (r.sinais.length > 0) console.log(`[vigia] ${r.sinais.length} sinal(is) anotado(s)`);
        })
        .catch((e) => console.error("[vigia] falhei:", e)),
    );
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return optionsResponse();
    }

    if (url.pathname === "/health") {
      return jsonResponse({ ok: true, service: "msvjoias-api" });
    }

    const isPublicRequest =
      url.pathname === "/webhooks/meta" ||
      url.pathname === "/webhooks/github" ||
      (url.pathname.startsWith("/media/") && request.method === "GET") ||
      /* A foto do contato é lida por uma tag <img>, que não manda cabeçalho
       * de autenticação. É a mesma foto que qualquer um vê no WhatsApp ao
       * ter o número — não abre nada que já não estivesse aberto. */
      (url.pathname.startsWith("/whatsapp/foto/") && request.method === "GET") ||
      url.pathname === "/admin/migrate-legacy" ||
      // O OAuth e quem EMITE a credencial: exigir credencial aqui seria um
      // circulo. Cada rota se protege sozinha (PKCE, segredo do cliente).
      url.pathname === "/whatsapp/sessao" ||
      url.pathname === "/whatsapp/entrada" ||
      url.pathname === "/whatsapp/midia" ||
      url.pathname === "/whatsapp/recibos" ||
      url.pathname === "/whatsapp/presenca" ||
      url.pathname === "/whatsapp/conexao" ||
      url.pathname === "/whatsapp/conversas-ativas" ||
      url.pathname === "/whatsapp/fila" ||
      url.pathname.startsWith("/whatsapp/fila/") ||
      url.pathname === "/openapi.json" ||
      url.pathname === "/.well-known/oauth-protected-resource" ||
      url.pathname === "/.well-known/oauth-authorization-server" ||
      url.pathname === "/.well-known/openid-configuration" ||
      url.pathname === "/oauth/authorize" ||
      url.pathname === "/oauth/token" ||
      url.pathname === "/oauth/register" ||
      url.pathname === "/oauth/revoke" ||
      (url.pathname === "/errors" && request.method === "POST");
    // o cliente MCP precisa de OPTIONS liberado para o preflight
    if (url.pathname === "/mcp" && request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
          "access-control-allow-headers": "content-type,authorization,mcp-protocol-version,mcp-session-id",
        },
      });
    }

    let principal: AuthPrincipal | null = null;
    if (!isPublicRequest) {
      principal = await authenticateRequest(env, request);
      if (!principal) {
        /**
         * O 401 do MCP carrega `WWW-Authenticate` apontando para a
         * descoberta. Um 401 seco faria o ChatGPT pedir uma chave de API —
         * que conector MCP não aceita — em vez de oferecer o login.
         */
        if (url.pathname === "/mcp") return naoAutorizado(request);
        return jsonResponse({ error: "Unauthorized" }, { status: 401 });
      }
      if (!principal.active || !principal.approved) {
        return jsonResponse({ error: "Acesso pendente de aprovação ou desativado" }, { status: 403 });
      }
    }

    /* Conector com escopo de leitura nao escreve, por mais que a pessoa que
     * autorizou possa. Ler relatorio nao da direito de mandar mensagem.
     *
     * O /mcp fica de fora desta trava porque JSON-RPC manda TUDO por POST,
     * ate "me diga quem esta esperando". Barrar por metodo aqui deixaria o
     * conector de leitura sem nenhuma ferramenta. Quem separa leitura de
     * escrita la e a marca `escrita` de cada ferramenta, conferida duas
     * vezes em routes/mcp.ts: ao listar e ao chamar. */
    const souMcp = url.pathname === "/mcp" || url.pathname.startsWith("/mcp/");
    if (principal?.conector && principal.somenteLeitura && request.method !== "GET" && !souMcp) {
      return jsonResponse(
        { error: "Este conector tem permissao apenas de leitura (escopo crm.read)." },
        { status: 403 },
      );
    }

    /* ---------- porta do gateway do WhatsApp ----------
     * Token próprio, conferido dentro de cada rota: um vazamento aqui não
     * abre o resto do CRM. */
    if (url.pathname === "/whatsapp/sessao") {
      return handleSessao(env, request);
    }
    if (url.pathname === "/whatsapp/entrada" && request.method === "POST") {
      return handleEntrada(env, request);
    }
    if (url.pathname === "/whatsapp/conversas-ativas" && request.method === "GET") {
      return handleConversasAtivas(env, request);
    }
    if (url.pathname === "/whatsapp/conexao" && request.method === "POST") {
      return handleDiarioDeConexao(env, request);
    }
    if (url.pathname === "/whatsapp/presenca" && request.method === "POST") {
      return handlePresenca(env, request);
    }
    if (url.pathname === "/whatsapp/midia" && request.method === "POST") {
      return handleMidiaRecebida(env, request);
    }
    if (url.pathname === "/whatsapp/recibos" && request.method === "POST") {
      return handleRecibos(env, request);
    }
    if (url.pathname === "/whatsapp/fila" && request.method === "GET") {
      return handleFila(env, request);
    }
    const filaMatch = url.pathname.match(/^\/whatsapp\/fila\/([^/]+)$/);
    if (filaMatch && request.method === "POST") {
      return handleFilaResultado(env, decodeURIComponent(filaMatch[1]), request);
    }

    /* ---------- pedidos ---------- */
    if (url.pathname === "/orders/etapas" && request.method === "GET") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleOrderStages(env);
    }
    if (url.pathname === "/orders" && request.method === "GET") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleOrders(env, request);
    }
    if (url.pathname === "/orders" && request.method === "POST") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateOrder(env, request, principal!.email || principal!.id);
    }
    const pedidoMatch = url.pathname.match(/^\/orders\/([^/]+)$/);
    if (pedidoMatch && request.method === "GET") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleOrderDetail(env, decodeURIComponent(pedidoMatch[1]));
    }
    if (pedidoMatch && request.method === "PATCH") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleUpdateOrder(env, decodeURIComponent(pedidoMatch[1]), request, principal!.email || principal!.id);
    }
    if (pedidoMatch && request.method === "DELETE") {
      if (!can(principal!, "orders")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleDeleteOrder(env, decodeURIComponent(pedidoMatch[1]));
    }

    /* ---------- MCP: o ChatGPT fala por aqui ---------- */
    if (url.pathname === "/mcp") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleMcp(env, request, principal!);
    }

    /* ---------- o que o conector pergunta ----------
     * Protegidas pelo login normal tambem: a tela pode usar as mesmas rotas.
     * O escopo crm.read ja barra os POST mais acima. */
    if (url.pathname === "/conector/painel" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handlePainel(env);
    }
    if (url.pathname === "/conector/espera" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleEspera(env, request);
    }
    if (url.pathname === "/conector/atendimentos" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleAtendimentos(env);
    }
    if (url.pathname === "/conector/vendas" && request.method === "GET") {
      if (!can(principal!, "sales")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleVendasConector(env, request);
    }
    if (url.pathname === "/conector/clientes-pendentes" && request.method === "GET") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleClientesPendentes(env, request);
    }
    const conversaConectorMatch = url.pathname.match(/^\/conector\/conversas\/([^/]+)\/mensagens$/);
    if (conversaConectorMatch && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleLerConversa(env, decodeURIComponent(conversaConectorMatch[1]), request);
    }
    if (conversaConectorMatch && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleEnviarPeloConector(env, decodeURIComponent(conversaConectorMatch[1]), request, principal!.email || principal!.id);
    }

    /* ---------- conector OAuth (ChatGPT e afins) ---------- */
    if (url.pathname === "/openapi.json") {
      return handleOpenApi(request);
    }
    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return handleRecursoProtegido(request);
    }
    if (url.pathname === "/.well-known/oauth-authorization-server" || url.pathname === "/.well-known/openid-configuration") {
      return handleOAuthMetadata(request);
    }
    if (url.pathname === "/oauth/register" && request.method === "POST") {
      return handleRegistrarCliente(env, request);
    }
    if (url.pathname === "/oauth/authorize" && request.method === "GET") {
      return handleAuthorize(env, request);
    }
    if (url.pathname === "/oauth/token" && request.method === "POST") {
      return handleToken(env, request);
    }
    if (url.pathname === "/oauth/revoke" && request.method === "POST") {
      return handleRevoke(env, request);
    }
    // a tela de consentimento chama aqui COM o token da pessoa logada
    if (url.pathname === "/oauth/autorizar" && request.method === "POST") {
      return handleAutorizar(env, request, { id: principal!.id, email: principal!.email });
    }
    if (url.pathname === "/conectores" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleListarConectores(env);
    }
    if (url.pathname === "/conectores" && request.method === "POST") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCriarConector(env, request, principal!.id);
    }
    const conectorMatch = url.pathname.match(/^\/conectores\/([^/]+)$/);
    if (conectorMatch && request.method === "DELETE") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleRevogarConector(env, decodeURIComponent(conectorMatch[1]));
    }

    // registro de erro nao exige login: erro de quem nem conseguiu entrar tambem conta
    if (url.pathname === "/errors" && request.method === "POST") {
      return handleReportError(env, request);
    }

    if (url.pathname === "/errors" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleErrors(env, request);
    }

    if (url.pathname === "/errors/resolvidos" && request.method === "DELETE") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleClearResolvedErrors(env);
    }

    const erroMatch = url.pathname.match(/^\/errors\/([^/]+)$/);
    if (erroMatch && request.method === "PATCH") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleResolveError(env, decodeURIComponent(erroMatch[1]), request, principal!);
    }

    if (url.pathname === "/dashboard" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleDashboard(env);
    }

    if (url.pathname === "/admin/migrate-legacy" && request.method === "POST") {
      return handleLegacyMigration(env, request);
    }

    if (url.pathname === "/conversations" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleConversations(env);
    }

    if (url.pathname === "/media/upload" && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleMediaUpload(env, request);
    }

    if (url.pathname === "/users" && request.method === "GET") {
      return handleUsers(env, principal!, request);
    }

    if (url.pathname === "/users" && request.method === "POST") {
      return handleCreateUser(env, principal!, request);
    }

    const userProfileMatch = url.pathname.match(/^\/users\/([^/]+)\/perfil$/);
    if (userProfileMatch && request.method === "PATCH") {
      return handleUpdateUserProfile(env, principal!, decodeURIComponent(userProfileMatch[1]), request);
    }

    const userAccessMatch = url.pathname.match(/^\/users\/([^/]+)\/access$/);
    if (userAccessMatch && request.method === "PATCH") {
      return handleUpdateUserAccess(env, principal!, decodeURIComponent(userAccessMatch[1]), request);
    }

    /* O canal do inbox inteiro: avisa que algo mudou, sem dizer o quê. */
    if (url.pathname === "/inbox/realtime") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return jsonResponse({ error: "WebSocket upgrade required" }, { status: 426 });
      }
      const sala = env.CONVERSATION_ROOM.get(env.CONVERSATION_ROOM.idFromName("inbox"));
      return sala.fetch(request);
    }

    const mediaMatch = url.pathname.match(/^\/media\/(.+)$/);
    if (mediaMatch && request.method === "GET") {
      const key = decodeURIComponent(mediaMatch[1]!);

      /* Dois caminhos: a tag <img> traz a assinatura na URL, porque não
       * manda cabeçalho; quem chama pela API traz a sessão. */
      const segredo = (env as any).SECRETS_MASTER_KEY as string | undefined;
      let autorizado = Boolean(principal);

      if (!autorizado && segredo) {
        const r = await conferirAssinatura(
          segredo, key, url.searchParams.get("e"), url.searchParams.get("s"),
        );
        autorizado = r.ok;
      }

      return handleMediaGet(env, key, autorizado);
    }

    const resourceMatch = url.pathname.match(/^\/resources\/([^/]+)$/);
    if (resourceMatch && request.method === "GET") {
      const permission = resourcePermission(resourceMatch[1]);
      if (!permission || !can(principal!, permission)) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleResource(env, resourceMatch[1]);
    }

    if (url.pathname === "/resources/catalog" && request.method === "POST") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateProduct(env, request);
    }
    if (url.pathname === "/sales" && request.method === "GET") {
      if (!can(principal!, "sales")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleSales(env, request);
    }

    if (url.pathname === "/sales/contexto" && request.method === "GET") {
      if (!can(principal!, "sales")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleSaleContext(env, request);
    }

    if (url.pathname === "/sales" && request.method === "POST") {
      if (!can(principal!, "sales")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateSaleV2(env, request, principal!);
    }

    // ---------- clientes ----------
    if (url.pathname === "/customers" && request.method === "GET") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCustomers(env, request);
    }

    if (url.pathname === "/customers" && request.method === "POST") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateCustomer(env, request, principal!);
    }

    if (url.pathname === "/customers/buscar-por-telefone" && request.method === "GET") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleFindCustomerByPhone(env, request);
    }

    const clienteTagsMatch = url.pathname.match(/^\/customers\/([^/]+)\/tags$/);
    if (clienteTagsMatch && request.method === "PUT") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCustomerTags(env, decodeURIComponent(clienteTagsMatch[1]), request);
    }

    const cashbackMatch = url.pathname.match(/^\/customers\/([^/]+)\/cashback$/);
    if (cashbackMatch && request.method === "POST") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCustomerCashback(env, decodeURIComponent(cashbackMatch[1]), request, principal!.email || principal!.id);
    }

    const clienteMatch = url.pathname.match(/^\/customers\/([^/]+)$/);
    if (clienteMatch && request.method === "GET") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCustomerDetail(env, decodeURIComponent(clienteMatch[1]));
    }
    if (clienteMatch && request.method === "PATCH") {
      if (!can(principal!, "customers")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleUpdateCustomer(env, decodeURIComponent(clienteMatch[1]), request);
    }

    // ---------- catalogo ----------
    if (url.pathname === "/catalog/categories" && request.method === "GET") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogCategories(env);
    }

    // fotos do produto: sobem ja tratadas pelo navegador (1080x1080, WebP)
    const fotosMatch = url.pathname.match(/^\/catalog\/products\/([^/]+)\/imagens$/);
    if (fotosMatch && request.method === "GET") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleListProductImages(env, decodeURIComponent(fotosMatch[1]));
    }
    if (fotosMatch && request.method === "POST") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleUploadProductImage(env, decodeURIComponent(fotosMatch[1]), request);
    }
    const fotoMatch = url.pathname.match(/^\/catalog\/products\/([^/]+)\/imagens\/([^/]+)$/);
    if (fotoMatch && request.method === "DELETE") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleDeleteProductImage(env, decodeURIComponent(fotoMatch[1]), decodeURIComponent(fotoMatch[2]));
    }
    if (fotoMatch && request.method === "PATCH") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleSetPrimaryImage(env, decodeURIComponent(fotoMatch[1]), decodeURIComponent(fotoMatch[2]));
    }

    if (url.pathname === "/catalog/products" && request.method === "GET") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogProducts(env, request);
    }

    if (url.pathname === "/catalog/products" && request.method === "POST") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateCatalogProduct(env, request);
    }

    const tamanhosMatch = url.pathname.match(/^\/catalog\/products\/([^/]+)\/sizes$/);
    if (tamanhosMatch && request.method === "PUT") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogProductSizes(env, decodeURIComponent(tamanhosMatch[1]), request);
    }

    const produtoMatch = url.pathname.match(/^\/catalog\/products\/([^/]+)$/);
    if (produtoMatch && request.method === "GET") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogProductDetail(env, decodeURIComponent(produtoMatch[1]));
    }
    if (produtoMatch && request.method === "PATCH") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleUpdateCatalogProduct(env, decodeURIComponent(produtoMatch[1]), request);
    }

    if (url.pathname === "/catalog/search" && request.method === "GET") {
      if (!can(principal!, "catalog")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogSearch(env, request);
    }

    if (url.pathname === "/catalog/cards" && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCatalogCards(env, request);
    }

    const batchStatusMatch = url.pathname.match(/^\/catalog\/batches\/([^/]+)$/);
    if (batchStatusMatch && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCardBatchStatus(env, decodeURIComponent(batchStatusMatch[1]));
    }

    const batchInterruptMatch = url.pathname.match(/^\/catalog\/batches\/([^/]+)\/interrupt$/);
    if (batchInterruptMatch && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCardBatchInterrupt(env, decodeURIComponent(batchInterruptMatch[1]));
    }

    // ---------- conexao do WhatsApp (QR no API Hub) ----------
    /* Agentes de IA, no D1.
     *
     * Criar e editar exige a permissao agents; LIGAR tambem passa por aqui,
     * e e a decisao que faz o agente atender cliente sozinho. */
    if (url.pathname === "/agentes" && request.method === "GET") {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleListarAgentes(env, request);
    }
    if (url.pathname === "/agentes" && request.method === "POST") {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleCriarAgente(env, request, principal);
    }
    /* Memórias: o que o agente sabe.
     *
     * Mesma permissão da tela de agentes, conferida aqui e não só lá: é o
     * texto que a IA vai seguir ao falar com cliente, e quem escreve nele
     * decide o que a loja promete. */
    const memoriasMatch = url.pathname.match(/^\/agentes\/([^/]+)\/memorias$/);
    if (memoriasMatch) {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      const agenteId = memoriasMatch[1]!;
      if (request.method === "GET") return handleListarMemorias(env, agenteId);
      if (request.method === "POST") {
        return handleCriarMemoria(env, agenteId, request, principal.email ?? principal.id);
      }
    }

    /* O cérebro do agente: chave de IA, modelo, teto e o gasto.
     *
     * Mesma permissão da tela de agentes, conferida aqui também: a chave é
     * segredo, e segredo que depende só da tela esconder é segredo exposto. */
    /* A tela da memória: ver, acrescentar, corrigir e esquecer.
     *
     * Mesma permissão da tela de agentes, conferida aqui também: aqui mora
     * o que é só dele e dela. */
    const memoriaMatch = url.pathname.match(/^\/agentes\/([^/]+)\/memoria$/);
    if (memoriaMatch && request.method === "GET") {
      return handleVerMemoria(env, memoriaMatch[1]!, request, principal);
    }

    /* O PERFIL DO NEGÓCIO: a tela que transforma a agente em produto.
     * Quem compra preenche aqui o negócio dele, e a mesma agente passa a
     * atender uma clínica ou um pet shop sem trocar uma linha de código. */
    if (url.pathname === "/perfil-negocio") {
      if (request.method === "GET") return handleVerPerfil(env);
      if (request.method === "PUT") return handleSalvarPerfil(env, request);
    }
    if (url.pathname === "/perfil-negocio/respostas" && request.method === "POST") {
      return handleNovaResposta(env, request);
    }
    const respostaMatch = url.pathname.match(/^\/perfil-negocio\/respostas\/([^/]+)$/);
    if (respostaMatch && request.method === "PATCH") {
      return handleMudarResposta(env, respostaMatch[1]!, request);
    }
    /* A senha da gaveta particular. Separada da memória de propósito: é
     * outra coisa, e misturar faria a senha viajar junto da listagem. */
    /* A FILA DE APROVAÇÕES: o que ela preparou e espera o sim dele.
     *
     * A prévia e o "sim" já funcionavam pelo WhatsApp. Faltava a tela:
     * quem está no CRM não via o que esperava, e prévia que ninguém vê
     * vence calada depois de uma hora. */
    if (url.pathname === "/aprovacoes" && request.method === "GET") {
      return handleVerAprovacoes(env);
    }
    const aprovacaoMatch = url.pathname.match(/^\/aprovacoes\/([^/]+)$/);
    if (aprovacaoMatch && request.method === "POST") {
      return handleDecidirAprovacao(env, aprovacaoMatch[1]!, request);
    }
    /* A CHAVE DA GAVETA É A SENHA DE ADMIN DELE.
     *
     * Pedido em 01/01: "a senha vai ser a mesma do sistema que eu uso como
     * admin para mim entrar". O servidor não lê essa senha -- ela mora
     * embaralhada no Supabase -- mas pode PERGUNTAR se é a dele.
     *
     * Ele digita uma vez e recebe um passe curto; a tela manda o passe nos
     * pedidos seguintes, para a senha não passear por log e cabeçalho. */
    if (url.pathname === "/memoria/senha" && request.method === "GET") {
      return jsonResponse({ trancada: true, usaSenhaDoSistema: true });
    }
    if (url.pathname === "/memoria/senha" && request.method === "POST") {
      const c = (await request.json().catch(() => ({}))) as any;
      const r = await abrirComSenhaDeAdmin(env, principal, String(c.senha ?? ""));
      /* 422, NUNCA 401.
       *
       * A tela trata 401 como "a sessão morreu" e desloga -- é o certo
       * para a camada de autenticação. Mas senha da gaveta errada não é
       * sessão morta: é uma recusa de negócio num pedido já autenticado.
       * Com 401, um erro de digitação jogava ele para fora do sistema,
       * que foi exatamente o que aconteceu no primeiro teste dele. */
      return r.ok
        ? jsonResponse({ ok: true, passe: r.passe, ate: r.expiraEm })
        : jsonResponse(
            { error: r.motivo, esperar: r.esperar },
            { status: r.esperar ? 429 : 422 },
          );
    }
    /* Fechar agora, sem esperar vencer: ele larga o computador e tranca. */
    if (url.pathname === "/memoria/senha" && request.method === "DELETE") {
      await fecharAgora(env, principal);
      return jsonResponse({ ok: true, trancada: true });
    }
    const gavetaMatch = url.pathname.match(/^\/agentes\/([^/]+)\/memoria\/([^/]+)$/);
    if (gavetaMatch && request.method === "POST") {
      return handleAcrescentar(env, gavetaMatch[1]!, gavetaMatch[2]!, request);
    }

    const linhaMatch = url.pathname.match(/^\/agentes\/([^/]+)\/memoria\/([^/]+)\/([^/]+)$/);
    if (linhaMatch && request.method === "PUT") {
      return handleCorrigirMemoria(env, linhaMatch[1]!, linhaMatch[2]!, linhaMatch[3]!, request);
    }
    if (linhaMatch && request.method === "DELETE") {
      return handleEsquecer(env, linhaMatch[1]!, linhaMatch[2]!, linhaMatch[3]!, request);
    }

    const cerebroMatch = url.pathname.match(/^\/agentes\/([^/]+)\/cerebro$/);
    if (cerebroMatch && request.method === "GET") {
      return handleVerCerebro(env, cerebroMatch[1]!);
    }
    if (cerebroMatch && request.method === "PUT") {
      return handleGravarCerebro(env, cerebroMatch[1]!, request);
    }

    const promptMatch = url.pathname.match(/^\/agentes\/([^/]+)\/prompt$/);
    if (promptMatch && request.method === "GET") {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleVerPrompt(env, promptMatch[1]!);
    }

    const umaMemoriaMatch = url.pathname.match(/^\/agentes\/memorias\/([^/]+)$/);
    if (umaMemoriaMatch) {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      const memoriaId = umaMemoriaMatch[1]!;
      if (request.method === "PATCH") return handleRevisarMemoria(env, memoriaId, request);
      if (request.method === "DELETE") {
        return handleApagarMemoria(env, memoriaId, url.searchParams.get("confirmo") === "sim");
      }
    }

    const agenteMatch = url.pathname.match(/^\/agentes\/([^/]+)$/);
    if (agenteMatch && request.method === "PATCH") {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleAtualizarAgente(env, decodeURIComponent(agenteMatch[1]), request);
    }
    if (agenteMatch && request.method === "DELETE") {
      if (!principal?.permissions.agents) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleApagarAgente(env, decodeURIComponent(agenteMatch[1]));
    }

    /* Automacoes: os gatilhos das rotinas.
     *
     * Ler e de quem opera; LIGAR exige settings, porque ligar um gatilho
     * faz o sistema passar a falar com cliente sozinho -- e isso nao e
     * decisao de quem so atende. */
    if (url.pathname === "/automacoes" && request.method === "GET") {
      if (!principal?.permissions.automations) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleListarGatilhos(env);
    }
    const gatilho = url.pathname.match(/^\/automacoes\/([^/]+)$/);
    if (gatilho && request.method === "PATCH") {
      if (!principal?.permissions.settings) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleAlternarGatilho(env, decodeURIComponent(gatilho[1]), request, principal);
    }

    /* Campanhas: quem tem a permissao campaigns.
     *
     * A politica fica com quem tambem tem settings -- mudar o intervalo
     * minimo ou a janela de horario afeta todas as campanhas e mexe no
     * risco do numero, entao nao e decisao de quem so opera. */
    if (url.pathname === "/campanhas/analise" && request.method === "GET") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleAnaliseDaBase(env);
    }
    if (url.pathname === "/campanhas/previa" && request.method === "POST") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handlePreviaDeCampanha(env, request);
    }
    if (url.pathname === "/campanhas/politica" && request.method === "GET") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleLerPolitica(env);
    }
    if (url.pathname === "/campanhas/politica" && request.method === "PUT") {
      if (!principal?.permissions.settings) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleSalvarPolitica(env, request, principal);
    }
    if (url.pathname === "/campanhas" && request.method === "GET") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleListarCampanhas(env);
    }
    if (url.pathname === "/campanhas" && request.method === "POST") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleCriarCampanha(env, request, principal);
    }
    const aprovarCampanha = url.pathname.match(/^\/campanhas\/([^/]+)\/aprovar$/);
    if (aprovarCampanha && request.method === "POST") {
      if (!principal?.permissions.campaigns) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleAprovarCampanha(env, decodeURIComponent(aprovarCampanha[1]), principal);
    }

    /* O Render so para quem cuida da infraestrutura: a chave dali publica
     * codigo, e publicar codigo nao e tarefa de atendimento. */
    if (url.pathname === "/webhooks/github" && request.method === "POST") {
      return handleWebhookGitHub(env, request, async (commit) => {
        const cred = await credenciais(env);
        if (!cred) return;
        await chamar(cred, `/services/${cred.serviceId}/deploys`, {
          method: "POST",
          body: JSON.stringify({ commitId: commit, clearCache: "do_not_clear" }),
        });
      });
    }

    if (url.pathname === "/render/status" && request.method === "GET") {
      if (!principal?.permissions.settings) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleRenderStatus(env);
    }
    if (url.pathname === "/render/deploy" && request.method === "POST") {
      if (!principal?.permissions.settings) return jsonResponse({ error: "Sem acesso" }, { status: 403 });
      return handleRenderDeploy(env, principal.email || principal.id);
    }

    const fotoContato = url.pathname.match(/^\/whatsapp\/foto\/([^/]+)$/);
    if (fotoContato && request.method === "GET") {
      return handleFotoDoContato(env, decodeURIComponent(fotoContato[1]));
    }

    if (url.pathname === "/whatsapp/connection" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleWhatsAppStatus(env);
    }

    if (url.pathname === "/whatsapp/connection/diario" && request.method === "GET") {
      return handleVerDiario(env, url);
    }
    if (url.pathname === "/whatsapp/connection/qr" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleWhatsAppQr(env);
    }

    if (url.pathname === "/whatsapp/connection/disconnect" && request.method === "POST") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleWhatsAppDisconnect(env);
    }

    // ---------- API Hub (integracoes) ----------
    if (url.pathname === "/integrations" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleIntegrations(env);
    }

    if (url.pathname === "/integrations/audit" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleIntegrationAudit(env);
    }

    if (url.pathname === "/integrations/webhooks" && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleIntegrationWebhooks(env, request);
    }

    const integRevealMatch = url.pathname.match(/^\/integrations\/([^/]+)\/reveal$/);
    if (integRevealMatch && request.method === "GET") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleRevealIntegration(env, decodeURIComponent(integRevealMatch[1]), principal!);
    }

    const integPushMatch = url.pathname.match(/^\/integrations\/([^/]+)\/push$/);
    if (integPushMatch && request.method === "POST") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handlePushIntegration(env, decodeURIComponent(integPushMatch[1]), principal!);
    }

    const integTestMatch = url.pathname.match(/^\/integrations\/([^/]+)\/test$/);
    if (integTestMatch && request.method === "POST") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleTestIntegration(env, decodeURIComponent(integTestMatch[1]), principal!);
    }

    const integSaveMatch = url.pathname.match(/^\/integrations\/([^/]+)$/);
    if (integSaveMatch && request.method === "PUT") {
      if (!can(principal!, "settings")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleSaveIntegration(env, decodeURIComponent(integSaveMatch[1]), request, principal!);
    }

    const batchCancelMatch = url.pathname.match(/^\/catalog\/batches\/([^/]+)\/cancel$/);
    if (batchCancelMatch && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCardBatchCancel(env, decodeURIComponent(batchCancelMatch[1]));
    }

    const messageMatch = url.pathname.match(/^\/conversations\/([^/]+)\/messages$/);
    if (messageMatch && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleConversationMessages(env, decodeURIComponent(messageMatch[1]), request);
    }

    const realtimeMatch = url.pathname.match(/^\/conversations\/([^/]+)\/realtime$/);
    if (realtimeMatch && request.headers.get("Upgrade") === "websocket") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleConversationRealtime(env, decodeURIComponent(realtimeMatch[1]), request);
    }

    const sendMessageMatch = url.pathname.match(/^\/conversations\/([^/]+)\/send$/);
    if (sendMessageMatch && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleSendConversationMessage(env, decodeURIComponent(sendMessageMatch[1]), request);
    }

    const actionMatch = url.pathname.match(/^\/conversations\/([^/]+)\/action$/);
    if (actionMatch && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleConversationAction(env, decodeURIComponent(actionMatch[1]), request);
    }

    // Catalogo de etiquetas de lead: o vocabulario que o time e a IA usam.
    if (url.pathname === "/lead-labels" && request.method === "GET") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleListLabels(env);
    }
    if (url.pathname === "/lead-labels" && request.method === "POST") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleCreateLabel(env, request);
    }
    const labelMatch = url.pathname.match(/^\/lead-labels\/([^/]+)$/);
    if (labelMatch && request.method === "DELETE") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleDeleteLabel(env, decodeURIComponent(labelMatch[1]));
    }

    const apagarMsg = url.pathname.match(/^\/conversations\/([^/]+)\/messages\/([^/]+)$/);
    if (apagarMsg && request.method === "DELETE") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleDeleteMessage(env, decodeURIComponent(apagarMsg[1]), decodeURIComponent(apagarMsg[2]));
    }

    const tagsMatch = url.pathname.match(/^\/conversations\/([^/]+)\/tags$/);
    if (tagsMatch && request.method === "PUT") {
      if (!can(principal!, "inbox")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
      return handleConversationTags(env, decodeURIComponent(tagsMatch[1]), request);
    }

    if (url.pathname === "/webhooks/meta" && request.method === "GET") {
      return handleMetaWebhookGet(request, env);
    }

    if (url.pathname === "/webhooks/meta" && request.method === "POST") {
      return handleMetaWebhookPost(request, env, ctx);
    }

    return jsonResponse({ error: "Not found" }, { status: 404 });
  },

  async queue(batch: MessageBatch, env: Env, ctx: ExecutionContext): Promise<void> {
    await processMetaWebhookBatch(batch, env, ctx);
  }
};

function resourcePermission(resource: string): PermissionKey | null {
  return ["customers", "catalog", "orders", "sales", "automations", "agents", "campaigns", "settings", "users"].includes(resource)
    ? resource as PermissionKey
    : null;
}
