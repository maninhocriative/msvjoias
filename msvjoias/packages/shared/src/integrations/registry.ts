/**
 * Registro das integracoes do API Hub.
 *
 * Cada provedor vira UM card na tela, com todos os campos que ele precisa.
 * Ex: Cloudflare precisa do token E do id da conta -> os dois ficam no mesmo card.
 *
 * `workerSecret: true` marca o campo que deve ser publicado como secret do
 * Worker na Cloudflare, para o servidor passar a enxergar o valor.
 */

export type CampoIntegracao = {
  key: string;
  label: string;
  /** secret = mascarado com olhinho; text = visivel; url = visivel e validado */
  type: "secret" | "text" | "url";
  placeholder?: string;
  help?: string;
  required: boolean;
  /** publica como secret do Worker (reflete no servidor) */
  workerSecret: boolean;
  /** validacao simples no front e no back */
  pattern?: string;
};

export type Integracao = {
  provider: string;
  label: string;
  /** uma linha explicando para que serve */
  description: string;
  /** agrupa os cards na aba de Integracoes */
  group: "infra" | "mensageria" | "ia" | "pagamento" | "email" | "conector";
  docsUrl?: string;
  /** rota que testa a conexao de verdade */
  testable: boolean;
  /** painel extra no card (ex: QR Code do WhatsApp) */
  connection?: "whatsapp-qr" | "oauth-gpt" | "render";
  fields: CampoIntegracao[];
};

export const INTEGRACOES: Integracao[] = [
  {
    provider: "cloudflare",
    label: "Cloudflare",
    description: "Banco D1, arquivos no R2, filas e publicacao da API.",
    group: "infra",
    docsUrl: "https://developers.cloudflare.com/api/",
    testable: true,
    fields: [
      {
        key: "CLOUDFLARE_API_TOKEN",
        label: "API Token",
        type: "secret",
        placeholder: "cfat_...",
        help: "Token com permissao de D1, R2, Queues e Workers Scripts.",
        required: true,
        workerSecret: true,
      },
      {
        key: "CLOUDFLARE_ACCOUNT_ID",
        label: "Account ID",
        type: "text",
        placeholder: "5ce001e4338854dda510f0df5001d1c1",
        help: "Id da conta onde ficam os recursos do MSV Joias.",
        required: true,
        workerSecret: true,
        pattern: "^[0-9a-f]{32}$",
      },
    ],
  },
  {
    provider: "whatsapp",
    label: "WhatsApp",
    description: "Gateway Baileys: conexao do numero por QR Code, envio e recebimento.",
    group: "mensageria",
    docsUrl: "https://baileys.whiskeysockets.io/",
    testable: true,
    // este card tem painel de conexao com QR Code na tela
    connection: "whatsapp-qr",
    fields: [
      {
        key: "WHATSAPP_GATEWAY_URL",
        label: "URL do gateway",
        type: "url",
        placeholder: "https://msvjoias-whatsapp-gateway.onrender.com",
        help: "Endereco do servico Node que mantem a sessao do WhatsApp aberta.",
        required: true,
        workerSecret: true,
      },
      {
        key: "WHATSAPP_GATEWAY_TOKEN",
        label: "Token do gateway",
        type: "secret",
        help: "O API_TOKEN configurado no gateway. Quem tem este token envia mensagem em nome do numero.",
        required: true,
        workerSecret: true,
      },
      {
        key: "WHATSAPP_BACKUP_SECRET",
        label: "Segredo de ingestao",
        type: "secret",
        help: "Token que o gateway usa para entregar as mensagens recebidas nesta API. Precisa ser o mesmo nos dois lados.",
        required: true,
        workerSecret: true,
      },
    ],
  },
  {
    provider: "zapi",
    label: "Z-API (segundo número)",
    description: "Instância Z-API para um segundo número. As mensagens caem no mesmo chat do gateway.",
    group: "mensageria",
    docsUrl: "https://developer.z-api.io/",
    testable: true,
    fields: [
      {
        key: "ZAPI_INSTANCE_ID",
        label: "Instance ID",
        type: "text",
        placeholder: "3E9C77BB0181616954DA2EA9211D446F",
        help: "Id da instância no painel da Z-API.",
        required: true,
        workerSecret: true,
      },
      { key: "ZAPI_TOKEN", label: "Token da instância", type: "secret", required: true, workerSecret: true },
      {
        key: "ZAPI_CLIENT_TOKEN",
        label: "Client Token (Account Security)",
        type: "secret",
        help: "Token de conta da Z-API. Obrigatório se a segurança de conta estiver ligada no painel.",
        required: false,
        workerSecret: true,
      },
      {
        key: "ZAPI_PHONE_LABEL",
        label: "Rótulo do número",
        type: "text",
        placeholder: "Comercial 2",
        help: "Nome que aparece no chat para identificar de qual número veio a conversa.",
        required: false,
        workerSecret: true,
      },
    ],
  },
  {
    provider: "supabase",
    label: "Supabase",
    description: "Cerebro do sistema: autenticacao e dados de apoio.",
    group: "infra",
    docsUrl: "https://supabase.com/docs/reference/api",
    testable: true,
    fields: [
      { key: "SUPABASE_URL", label: "Project URL", type: "url", placeholder: "https://xxxx.supabase.co", required: true, workerSecret: true },
      { key: "SUPABASE_ANON_KEY", label: "Anon Key", type: "secret", required: true, workerSecret: true },
      { key: "SUPABASE_SERVICE_ROLE_KEY", label: "Service Role Key", type: "secret", required: true, workerSecret: true, help: "Nunca use esta chave no navegador." },
    ],
  },
  {
    provider: "openai",
    label: "OpenAI",
    description: "Modelos de texto, visao e transcricao de audio.",
    group: "ia",
    docsUrl: "https://platform.openai.com/docs/api-reference",
    testable: true,
    fields: [
      { key: "OPENAI_API_KEY", label: "API Key", type: "secret", placeholder: "sk-...", required: true, workerSecret: true },
      { key: "OPENAI_DEFAULT_MODEL", label: "Modelo padrao", type: "text", placeholder: "gpt-4.1-mini", required: false, workerSecret: true },
    ],
  },
  {
    provider: "anthropic",
    label: "Anthropic (Claude)",
    description: "Modelos Claude para os agentes de atendimento.",
    group: "ia",
    docsUrl: "https://docs.anthropic.com/en/api/overview",
    testable: true,
    fields: [
      { key: "ANTHROPIC_API_KEY", label: "API Key", type: "secret", placeholder: "sk-ant-...", required: true, workerSecret: true },
      { key: "ANTHROPIC_DEFAULT_MODEL", label: "Modelo padrao", type: "text", placeholder: "claude-sonnet-5-6", required: false, workerSecret: true },
    ],
  },
  {
    provider: "resend",
    label: "Resend",
    description: "Envio de e-mail transacional do sistema.",
    group: "email",
    docsUrl: "https://resend.com/docs/api-reference/introduction",
    testable: true,
    fields: [
      { key: "RESEND_API_KEY", label: "API Key", type: "secret", placeholder: "re_...", required: true, workerSecret: true },
      { key: "RESEND_FROM_EMAIL", label: "Remetente", type: "text", placeholder: "nao-responda@msvjoias.com.br", required: false, workerSecret: true },
    ],
  },
  {
    provider: "asaas",
    label: "Asaas",
    description: "Cobranca por Pix, boleto e cartao.",
    group: "pagamento",
    docsUrl: "https://docs.asaas.com/",
    testable: true,
    fields: [
      { key: "ASAAS_API_KEY", label: "API Key", type: "secret", placeholder: "$aact_...", required: true, workerSecret: true },
      { key: "ASAAS_ENV", label: "Ambiente", type: "text", placeholder: "production ou sandbox", required: true, workerSecret: true },
      { key: "ASAAS_WEBHOOK_TOKEN", label: "Webhook Token", type: "secret", required: false, workerSecret: true },
    ],
  },
  {
    provider: "infinitepay",
    label: "InfinitePay",
    description: "Link de pagamento por Pix, cartao e boleto, com confirmacao automatica.",
    group: "pagamento",
    docsUrl: "https://www.infinitepay.io/checkout-documentacao",
    testable: true,
    fields: [
      {
        key: "INFINITEPAY_HANDLE",
        label: "Handle (InfiniteTag)",
        type: "text",
        placeholder: "msvjoias",
        help: "Sua InfiniteTag SEM o cifrao. E ela que identifica a conta que recebe.",
        required: true,
        workerSecret: true,
      },
      {
        key: "INFINITEPAY_API_KEY",
        label: "API Key",
        type: "secret",
        help: "Gerada no app: Vendas > Checkout > Habilitar Checkout Integrado. Aparece UMA vez — se perder, gere outra. Vai no header X-Api-Key, so no servidor.",
        required: false,
        workerSecret: true,
      },
      {
        key: "INFINITEPAY_WEBHOOK_URL",
        label: "URL de retorno",
        type: "url",
        placeholder: "https://msvjoias-api.thiagotaz2005.workers.dev/webhooks/infinitepay",
        help: "Para onde a InfinitePay avisa que o pagamento caiu.",
        required: false,
        workerSecret: true,
      },
    ],
  },
  {
    provider: "mercadopago",
    label: "Mercado Pago",
    description: "Pix, cartao e boleto. Util quando o cliente ja tem conta MP.",
    group: "pagamento",
    docsUrl: "https://www.mercadopago.com.br/developers/pt/docs",
    testable: true,
    fields: [
      {
        key: "MERCADOPAGO_ACCESS_TOKEN",
        label: "Access Token",
        type: "secret",
        placeholder: "APP_USR-...",
        help: "Credencial de producao, em Suas integracoes > Credenciais. Nunca a de teste (TEST-...).",
        required: true,
        workerSecret: true,
      },
      {
        key: "MERCADOPAGO_PUBLIC_KEY",
        label: "Public Key",
        type: "text",
        placeholder: "APP_USR-...",
        help: "Pode aparecer no navegador — e a unica que pode.",
        required: false,
        workerSecret: true,
      },
      {
        key: "MERCADOPAGO_WEBHOOK_SECRET",
        label: "Assinatura do webhook",
        type: "secret",
        help: "Confere se o aviso de pagamento veio mesmo do Mercado Pago.",
        required: false,
        workerSecret: true,
      },
    ],
  },
  {
    provider: "stripe",
    label: "Stripe",
    description: "Cartao internacional e assinatura recorrente.",
    group: "pagamento",
    docsUrl: "https://docs.stripe.com/keys",
    testable: true,
    fields: [
      {
        key: "STRIPE_SECRET_KEY",
        label: "Secret Key",
        type: "secret",
        placeholder: "sk_live_...",
        help: "So no servidor. A chave sk_test_ e de teste e nao cobra ninguem.",
        required: true,
        workerSecret: true,
      },
      {
        key: "STRIPE_WEBHOOK_SECRET",
        label: "Webhook Signing Secret",
        type: "secret",
        placeholder: "whsec_...",
        help: "Sem ela nao da para confiar no aviso de pagamento.",
        required: false,
        workerSecret: true,
      },
    ],
  },
  {
    provider: "chatgpt",
    label: "ChatGPT (conector)",
    description: "Deixa o ChatGPT consultar o CRM: relatorios, vendas, clientes e catalogo.",
    group: "conector",
    docsUrl: "https://modelcontextprotocol.io/",
    testable: false,
    connection: "oauth-gpt",
    /* Sem campo nenhum de proposito.
     *
     * Antes este card pedia Client ID e Secret, porque o ChatGPT falava com o
     * CRM por GPT Action e a pessoa colava tudo na mao. Agora o CRM e um
     * servidor MCP com registro dinamico: o ChatGPT descobre, se cadastra e
     * guarda a credencial sozinho. Nao ha o que salvar aqui — o painel
     * ConectorGPT cuida do resto. */
    fields: [],
  },
  {
    provider: "github",
    label: "GitHub (leitura do repositorio)",
    description: "So para o CRM saber quando o codigo do gateway mudou e publicar sozinho. Nao escreve nada no repositorio.",
    group: "infra",
    docsUrl: "https://github.com/settings/tokens",
    testable: true,
    fields: [
      {
        key: "GITHUB_TOKEN",
        label: "Token de leitura",
        type: "secret",
        placeholder: "ghp_...",
        /* Sem token tambem funciona, mas mal: a API publica do GitHub da 60
         * chamadas por hora POR IP, e os Workers da Cloudflare dividem IP
         * com muita gente -- na pratica o limite ja chega estourado. Com
         * token sao 5.000 por hora, contadas so para esta conta. */
        help: "GitHub > Settings > Developer settings > Tokens. Nao precisa marcar nenhuma permissao: o repositorio e publico e o CRM so le. Sem token funciona, mas falha quando o limite por IP estoura.",
        required: false,
        workerSecret: false,
      },
      {
        key: "GITHUB_WEBHOOK_SECRET",
        label: "Segredo do webhook",
        type: "secret",
        placeholder: "cole o mesmo valor nos dois lados",
        /* Sem segredo a rota fica fechada: falta de configuracao nao pode
         * virar porta aberta, ou qualquer um manda o gateway reiniciar. */
        help: "Publica o gateway no instante do push, sem esperar os 5 minutos do CRM. No GitHub: Settings > Webhooks > Add webhook, Payload URL da rota /webhooks/github, Content type application/json, e este mesmo valor em Secret.",
        required: false,
        workerSecret: false,
      },
    ],
  },
  {
    provider: "render",
    /* O nome precisa separar este card do card do WhatsApp.
     *
     * "Render (gateway do WhatsApp)" fazia parecer que os dois tratavam da
     * mesma coisa, e o Thiago perguntou por que estava duplicado. Nao esta:
     * o card de Mensageria conecta o NUMERO (endereco do gateway, token e o
     * QR do pareamento); este cuida do SERVIDOR onde esse gateway roda --
     * publicar versao nova e ver se subiu. */
    label: "Render (hospedagem)",
    description: "Servidor onde o gateway do WhatsApp roda: ver deploys e publicar versao nova. Nao conecta numero — isso e no card do WhatsApp, em Mensageria.",
    group: "infra",
    docsUrl: "https://render.com/docs/api",
    testable: true,
    connection: "render",
    fields: [
      {
        key: "RENDER_API_KEY",
        label: "API Key",
        type: "secret",
        placeholder: "rnd_...",
        help: "Render > Account Settings > API Keys. Da acesso de leitura e de publicar.",
        required: true,
        workerSecret: true,
      },
      {
        key: "RENDER_SERVICE_ID",
        label: "Service ID",
        type: "text",
        placeholder: "srv-...",
        help: "Aparece no topo da pagina do servico, abaixo do nome.",
        required: true,
        workerSecret: true,
        pattern: "^srv-[a-z0-9]+$",
      },
      {
        /* O hook dispara deploy sem precisar da API Key.
         *
         * Guardado alem da chave de proposito: se a chave for revogada, ou
         * se o Render mudar a API, ainda da para publicar. Deploy travado e
         * o tipo de coisa que acontece justamente no dia ruim. */
        key: "RENDER_DEPLOY_HOOK",
        label: "Deploy Hook",
        type: "secret",
        placeholder: "https://api.render.com/deploy/srv-...",
        help: "Render > Settings > Deploy Hook. Opcional: serve de segunda via para publicar.",
        required: false,
        workerSecret: true,
      },
    ],
  },
];

export const GRUPOS: Record<Integracao["group"], string> = {
  infra: "Infraestrutura",
  mensageria: "Mensageria",
  ia: "Inteligencia artificial",
  pagamento: "Pagamento",
  email: "E-mail",
  conector: "Conectores",
};

export function acharIntegracao(provider: string): Integracao | null {
  return INTEGRACOES.find((i) => i.provider === provider) ?? null;
}

export function acharCampo(provider: string, fieldKey: string): CampoIntegracao | null {
  return acharIntegracao(provider)?.fields.find((f) => f.key === fieldKey) ?? null;
}

/** Mascara usada na tela quando o olhinho esta fechado. */
export function mascarar(hint: string | null, length: number | null): string {
  if (!length) return "";
  const bolinhas = "•".repeat(Math.min(12, Math.max(4, length - (hint?.length ?? 0))));
  return hint ? `${bolinhas}${hint}` : bolinhas;
}

/** Valida um valor contra o campo. Devolve null quando esta ok. */
export function validarCampo(campo: CampoIntegracao, valor: string): string | null {
  const v = valor.trim();
  if (!v) return campo.required ? `${campo.label} é obrigatório` : null;
  if (campo.pattern && !new RegExp(campo.pattern).test(v)) {
    return `${campo.label} está fora do formato esperado`;
  }
  if (campo.type === "url" && !/^https?:\/\/[^\s]+$/.test(v)) {
    return `${campo.label} precisa ser uma URL válida`;
  }
  return null;
}
