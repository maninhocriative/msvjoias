/**
 * O identificador da mensagem, criado AQUI na tela, antes de ela sair.
 *
 * Por que na tela e nao no servidor: e o que permite tentar de novo sem
 * duplicar. Com o id na mao antes do envio, a segunda tentativa pergunta
 * "essa mensagem ja esta na conversa?" em vez de mandar outra no escuro.
 *
 * O formato e o do proprio WhatsApp (`3EB0` + 18 hexadecimais maiusculos),
 * porque o valor atravessa a API e vira o `messageId` da mensagem la.
 */
export const FORMATO_DO_UID = /^3EB0[0-9A-F]{18}$/;

export const uidValido = (v: unknown): v is string =>
  typeof v === "string" && FORMATO_DO_UID.test(v);

/** Um identificador novo, sorteado pelo navegador. */
export function novoUid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0").toUpperCase();
  return `3EB0${hex}`;
}

/**
 * Erro de envio que a tela precisa diferenciar.
 *
 * "SEND_UNCERTAIN" nao e falha: a mensagem pode ter saido. A tela NAO pode
 * tratar como erro comum e sumir com a mensagem, senao a pessoa escreve de
 * novo e o cliente recebe duas vezes -- que e justamente o que estamos
 * impedindo.
 */
export class ErroDeEnvio extends Error {
  constructor(mensagem: string, readonly codigo?: string) {
    super(mensagem);
    this.name = "ErroDeEnvio";
  }
  /** Pode ter saido: a pessoa confere no celular antes de mandar de novo. */
  get incerto(): boolean {
    return this.codigo === "SEND_UNCERTAIN";
  }
}
