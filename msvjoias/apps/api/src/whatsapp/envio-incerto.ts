/**
 * O que fazer quando o gateway nao confirma o envio.
 *
 * A regra que faltava: **sem resposta nao e o mesmo que falha.**
 *
 * O nosso codigo tratava qualquer problema do mesmo jeito -- jogava o envio
 * na fila, "melhor sair com atraso do que nao sair". So que o gateway mostra
 * "digitando" antes de mandar, e a API espera 20 segundos. Se o envio SAIU e
 * so a resposta se perdeu, a fila manda de novo e o cliente recebe duas
 * vezes. Ninguem clicou duas vezes: o proprio sistema duplicou.
 *
 * Mensagem repetida e um dos padroes que faz a Meta restringir um numero, e
 * foi o que aconteceu com o numero da loja em 29/12/2026.
 *
 * A documentacao do sistema estavel resolve assim, na secao 6.3: "Entre
 * atrasar e duplicar, o sistema prefere nao duplicar." Quando nao da para
 * saber, ninguem reenvia sozinho: a mensagem fica marcada e a PESSOA confere
 * no celular antes de decidir.
 */

/** O que fazer com um envio que nao voltou "ok". */
export type Desfecho =
  /** Pode ter saido. Nao reenviar sozinho: a pessoa confere. */
  | "incerto"
  /** Com certeza nao saiu, e sairia depois: pode ir para a fila. */
  | "fila"
  /** Com certeza nao saiu, e na fila falharia igual: avisar a pessoa. */
  | "recusado";

/** Sinais que dizem claramente "o WhatsApp esta fora", e nao "nao sei". */
const FORA = /desconectado|qr code|nao configurado|não configurado|sem chave|indispon/i;

/**
 * Decide pelo que o gateway respondeu.
 *
 * `status` e `null` quando NAO HOUVE resposta nenhuma -- rede caida, tempo
 * esgotado, processo reiniciando no meio. Esse e o caso perigoso, e por isso
 * ele e o padrao: na duvida, incerto.
 */
export function desfechoDoEnvio(status: number | null, motivo = ""): Desfecho {
  // Sem resposta: o envio pode ter saido. E o caso que duplicava.
  if (status === null) return "incerto";

  /* 5xx: o gateway quebrou DEPOIS de receber o pedido. O envio pode ter ido
   * antes da quebra. */
  if (status >= 500) return "incerto";

  /* O gateway diz com todas as letras que o WhatsApp esta fora. Isso e
   * certeza de que nao saiu, entao a fila resolve. */
  if (FORA.test(motivo)) return "fila";

  /* 409 sem dizer o motivo: o gateway recusou, mas nao da para saber se foi
   * antes ou depois de falar com o WhatsApp. Trata como incerto. */
  if (status === 409) return "incerto";

  /* 4xx de conteudo (texto invalido, spintax recusado, numero sem WhatsApp):
   * nao saiu, e na fila daria o mesmo erro. Melhor a pessoa saber agora. */
  if (status >= 400) return "recusado";

  /* 2xx que chegou sem corpo util: respondeu, mas nao confirmou nada. */
  return "incerto";
}

/** O recado que a tela mostra quando nao deu para confirmar. */
export const AVISO_INCERTO =
  "Não deu para confirmar se esta mensagem saiu. Confira a conversa no celular antes de mandar de novo.";

/**
 * 424 de proposito, e nao 502 nem 504.
 *
 * Em 502 e 504 a Cloudflare pode trocar o nosso corpo pela pagina de erro
 * dela, e aí a tela recebe HTML no lugar do aviso -- a pessoa ve "erro" e
 * manda de novo, que e exatamente o que queremos evitar.
 */
export const HTTP_INCERTO = 424;
