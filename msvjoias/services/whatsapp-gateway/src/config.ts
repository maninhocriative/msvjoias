import "dotenv/config";

/**
 * Configuração do gateway, lida uma vez na subida.
 *
 * Tudo que é segredo vem de variável de ambiente, nunca do código: a sessão do
 * WhatsApp dá para mandar mensagem como se fosse a loja, e o token da API dá
 * para ler o CRM inteiro.
 */

/**
 * As variáveis sem as quais o gateway não funciona.
 *
 * A checagem NÃO acontece na importação: derrubar o processo ao importar
 * torna o módulo impossível de testar, e o erro aparece como "falha ao
 * carregar", que não diz o que falta. Quem valida é `conferirConfig()`, na
 * subida, onde dá para imprimir a lista inteira de uma vez.
 */
const OBRIGATORIAS = ["API_TOKEN", "CRM_URL", "CRM_TOKEN"] as const;

export function conferirConfig(): void {
  const faltando = OBRIGATORIAS.filter((nome) => !process.env[nome]);
  if (faltando.length) {
    console.error(`[config] Faltam variáveis de ambiente: ${faltando.join(", ")}.`);
    console.error("[config] Preencha no painel do Render, em Environment.");
    process.exit(1);
  }
  if (!process.env.SESSION_KEY) {
    // não impede subir, mas precisa ficar registrado: a cópia vai em claro
    console.warn("[config] SESSION_KEY ausente: a cópia da sessão NÃO será cifrada.");
  }
}

export const config = {
  porta: Number(process.env.PORT ?? 8788),

  /** Quem pode chamar este gateway. O CRM manda este token em toda chamada. */
  apiToken: process.env.API_TOKEN ?? "",

  /** A API do CRM, para onde vão as mensagens recebidas. */
  crmUrl: (process.env.CRM_URL ?? "").replace(/\/+$/, ""),
  /** Token que o CRM aceita do gateway. Separado do de cima, de propósito:
   *  um vazamento de um lado não abre o outro. */
  crmToken: process.env.CRM_TOKEN ?? "",

  /** Cifra a cópia da sessão guardada no CRM. */
  chaveSessao: process.env.SESSION_KEY ?? "",

  /** Para onde avisar quando a conexão cair. */
  alertaWebhook: process.env.ALERTA_WEBHOOK ?? "",

  /** Identifica este número quando houver mais de um (card da Z-API, por ex.). */
  contaId: process.env.CHANNEL_ACCOUNT_ID ?? "wa-gateway",

  /**
   * Ritmo de envio. Os números abaixo não são chute: vieram da operação que já
   * roda há meses sem bloqueio. Mais rápido que isso é onde o risco começa.
   */
  ritmo: {
    /** Espera entre uma mensagem e a seguinte, sorteada nesta faixa.
     *  Intervalo cravado é padrão fácil de detectar. */
    minMs: Number(process.env.RITMO_MIN_MS ?? 20_000),
    maxMs: Number(process.env.RITMO_MAX_MS ?? 70_000),
    porHora: Number(process.env.RITMO_POR_HORA ?? 30),
    porDia: Number(process.env.RITMO_POR_DIA ?? 100),
    /** Falhas seguidas até parar por uma hora. Insistir depois de falhar é o
     *  que mais queima número. */
    falhasAtePausar: Number(process.env.RITMO_FALHAS ?? 3),
    pausaAposFalhasMs: Number(process.env.RITMO_PAUSA_MS ?? 60 * 60 * 1000),
  },

  /** O Render preenche sozinho; usamos para o ping que evita hibernar. */
  enderecoExterno: process.env.RENDER_EXTERNAL_URL ?? "",
  pastaSessao: process.env.AUTH_DIR ?? "./storage/auth",
} as const;
