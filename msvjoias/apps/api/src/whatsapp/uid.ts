/**
 * O identificador da mensagem, escolhido pela TELA antes de ela sair.
 *
 * Por que a tela escolhe, e nao o WhatsApp: so assim da para perguntar depois
 * "essa mensagem ja esta na conversa?". Se o id so existisse DEPOIS do envio,
 * um envio cuja resposta se perdeu nao deixaria rastro nenhum -- e a unica
 * saida seria mandar outra no escuro.
 *
 * O formato e o do proprio WhatsApp (`3EB0` + 18 digitos hexadecimais
 * maiusculos), porque o valor vai direto como `messageId` no Baileys.
 */
export const FORMATO_DO_UID = /^3EB0[0-9A-F]{18}$/;

export const uidValido = (v: unknown): v is string =>
  typeof v === "string" && FORMATO_DO_UID.test(v);

/** Gera um identificador novo. Usado pela tela; aqui fica para os testes. */
export function novoUid(aleatorio: () => number = Math.random): string {
  let hex = "";
  for (let i = 0; i < 18; i++) hex += Math.floor(aleatorio() * 16).toString(16).toUpperCase();
  return `3EB0${hex}`;
}
