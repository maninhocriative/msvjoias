/**
 * O que fazer quando o WhatsApp RECUSA o login.
 *
 * O Baileys emite `connection.update` com um campo `loginFailure` logo antes
 * de fechar a conexao. Nos nao escutavamos esse campo -- e a documentacao
 * oficial e explicita sobre o perigo disso:
 *
 *   "loginFailure ... doesn't change the reconnect policy. To stop retrying
 *    after a ban, set your own reconnect function or call disconnect()."
 *
 * Ou seja: **depois de um banimento, o gateway continuava tentando reconectar
 * com espera crescente.** Insistir num numero que o WhatsApp acabou de
 * restringir e a maneira mais rapida de transformar uma restricao temporaria
 * em permanente. O numero da loja foi restringido em 30/12/2026, entao isto
 * deixou de ser hipotese.
 *
 * Os valores de `kind` vem da tabela da documentacao
 * (https://baileys.wiki/concepts/connection). A doc NAO declara tipos para
 * esses campos, entao aqui tudo e lido com desconfianca: o que nao for
 * reconhecido vira "parar e avisar", que e o lado seguro.
 */

/** O que o WhatsApp disse, como ele manda. Nenhum campo e garantido. */
export type LoginFalhou = {
  kind?: unknown;
  reason?: unknown;
  message?: unknown;
  /** Só em "temporarily-banned": quando a punição termina. */
  expiresAt?: unknown;
};

export type Reacao =
  /** Parar de vez. Só uma pessoa resolve, no celular. */
  | { acao: "parar"; motivo: string; avisar: true }
  /** Parar até a hora marcada, e só então tentar de novo. */
  | { acao: "esperar"; motivo: string; ate: Date; avisar: true }
  /** Não é recusa definitiva: segue a reconexão normal. */
  | { acao: "seguir"; motivo: string; avisar: false };

/** Lê `expiresAt` em qualquer forma que ele venha: Date, número ou texto. */
export function lerExpiraEm(valor: unknown): Date | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (typeof valor === "number" && Number.isFinite(valor)) {
    // segundos ou milissegundos: antes de 2001 em ms é quase certo ser segundos
    const ms = valor < 1e11 ? valor * 1000 : valor;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof valor === "string" && valor.trim()) {
    const d = new Date(valor);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Teto de espera, para um `expiresAt` absurdo não travar o número para sempre. */
export const ESPERA_MAXIMA_MS = 7 * 24 * 60 * 60 * 1000;

export function reagirAoLoginFalhou(falha: LoginFalhou, agora = new Date()): Reacao {
  const kind = typeof falha.kind === "string" ? falha.kind : "";
  const detalhe = typeof falha.message === "string" && falha.message
    ? ` ${falha.message.slice(0, 120)}`
    : "";

  switch (kind) {
    case "temporarily-banned": {
      const lido = lerExpiraEm(falha.expiresAt);
      /* Sem data, ou data no passado, ou longe demais: espera 24h. Melhor
       * esperar sem precisar do que insistir num número punido. */
      const teto = new Date(agora.getTime() + ESPERA_MAXIMA_MS);
      const ate = !lido || lido <= agora ? new Date(agora.getTime() + 24 * 3_600_000)
        : lido > teto ? teto
        : lido;
      return {
        acao: "esperar",
        motivo: `O WhatsApp puniu este número temporariamente.${detalhe} Nada sai até ${ate.toISOString()}.`,
        ate,
        avisar: true,
      };
    }

    case "banned":
      return {
        acao: "parar",
        motivo: `O WhatsApp BANIU este número.${detalhe} Abra o WhatsApp no celular para ver os detalhes. Reconectar não resolve.`,
        avisar: true,
      };

    case "locked":
      return {
        acao: "parar",
        motivo: `A conta está bloqueada.${detalhe} É preciso desbloquear no celular.`,
        avisar: true,
      };

    case "logged-out":
      return {
        acao: "parar",
        motivo: `A sessão foi encerrada no celular.${detalhe} É preciso ler o QR Code de novo.`,
        avisar: true,
      };

    case "client-outdated":
      return {
        acao: "parar",
        motivo: `O WhatsApp recusou a versão da biblioteca.${detalhe} É preciso atualizar o Baileys.`,
        avisar: true,
      };

    case "bad-client":
      return {
        acao: "parar",
        motivo: `O WhatsApp recusou como cliente inválido.${detalhe} Conferir \`browser\` e \`version\`.`,
        avisar: true,
      };

    case "server-error":
      // 400, 500, 501, 503: é problema do lado deles, tentar depois resolve
      return { acao: "seguir", motivo: `Erro no WhatsApp.${detalhe} Tentando de novo.`, avisar: false };

    default:
      /* Não reconhecido. PARA e avisa, em vez de insistir: a doc não garante
       * que a lista de `kind` seja fechada, e insistir em recusa de login é
       * exatamente o que agrava uma restrição. */
      return {
        acao: "parar",
        motivo: `O WhatsApp recusou o login (${kind || "motivo não informado"}, razão ${String(falha.reason ?? "?")}).${detalhe}`,
        avisar: true,
      };
  }
}
