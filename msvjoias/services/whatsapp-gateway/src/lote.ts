/**
 * O que fazer quando o CRM nao aceita um lote de mensagens.
 *
 * O que estava errado: qualquer 4xx fazia o gateway DESCARTAR o lote inteiro,
 * com um erro no log e nada mais. Uma unica mensagem com um campo estranho
 * levava junto todas as outras do lote -- mensagens de clientes de verdade,
 * perdidas em silencio. Foi assim que o erro 1101 de 29/12 derrubou lotes
 * inteiros: um `externalId` sem valor, e o lote todo caiu.
 *
 * A documentacao do sistema estavel resolve na secao 5.2: "Em 400, 413 e 422
 * o lote se divide ate isolar a ruim. Outros erros guardam e repetem."
 *
 * Sem nenhum import, para o teste rodar sem carregar o Baileys junto.
 */

/**
 * Codigos que dizem "este lote esta errado".
 *
 * Repetir nao adianta: vai dar o mesmo erro para sempre. Mas descartar
 * tambem nao, porque o erro e de UMA mensagem, nao das outras. Entao divide.
 *
 * 400 pedido malformado · 413 grande demais · 422 dados invalidos
 */
export const RECUSA_DO_LOTE = [400, 413, 422] as const;

export const loteFoiRecusado = (status: number | null): boolean =>
  status !== null && (RECUSA_DO_LOTE as readonly number[]).includes(status);

/**
 * Parte o lote em dois.
 *
 * Devolve lista vazia quando ja tem uma mensagem so -- e o sinal de que a
 * ruim foi isolada e nao ha mais o que dividir. E o que garante que a divisao
 * termina em vez de rodar para sempre.
 */
export function dividirLote<T>(lote: T[]): T[][] {
  if (lote.length <= 1) return [];
  const meio = Math.ceil(lote.length / 2);
  return [lote.slice(0, meio), lote.slice(meio)];
}

/**
 * Quanto esperar antes de tentar de novo, em milissegundos.
 *
 * Dobra ate um minuto. Vale para o que NAO e culpa do lote: CRM publicando,
 * token trocado, rede oscilando, Worker hibernando. Nesses casos a mensagem
 * do cliente continua valida e precisa chegar -- desistir na terceira
 * tentativa, como antes, perdia mensagem por uma oscilacao de trinta
 * segundos.
 */
export function esperaDaEntrega(tentativa: number): number {
  return Math.min(60_000, 1_000 * 2 ** Math.min(tentativa, 6));
}

/**
 * Quantas vezes insistir antes de registrar no log e seguir em frente.
 *
 * O sistema de referencia insiste PARA SEMPRE. Aqui tem teto: o nosso gateway
 * tambem cuida da conexao do WhatsApp, e uma fila que nunca esvazia cresce na
 * memoria do plano free ate o processo morrer -- e processo morto derruba o
 * numero, que e o que estamos evitando. Doze tentativas dao cerca de dez
 * minutos, tempo de sobra para um deploy do CRM ou uma oscilacao passar.
 */
export const TENTATIVAS = 12;
