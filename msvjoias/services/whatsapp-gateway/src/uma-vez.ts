/**
 * O mesmo envio pedido duas vezes sai uma vez so.
 *
 * Por que isto existe: quando a resposta do envio se perde no caminho, quem
 * pediu nao sabe se a mensagem saiu. A tela tenta de novo, ou -- pior no
 * nosso caso -- a API joga o envio na fila e a fila manda outra vez. O
 * cliente recebe duas. Mensagem repetida e um dos padroes que faz a Meta
 * restringir um numero, e foi o que aconteceu com o numero da loja em 29/12.
 *
 * A chave e escolhida por quem pede (a tela), nao por nos: assim o pedido
 * repetido traz a MESMA chave e recebe o resultado do primeiro, mesmo que o
 * primeiro ainda esteja saindo.
 *
 * Sem nenhum import, para o teste rodar sem carregar o Baileys junto.
 */

/** Quantos envios recentes ficam lembrados. */
export const LIMITE = 500;

export function criarUmaVez<T>(limite: number = LIMITE) {
  const feitos = new Map<string, Promise<T>>();

  return {
    /** Faz o envio, ou devolve o resultado do que ja foi feito com esta chave. */
    fazer(chave: string, enviar: () => Promise<T>): Promise<T> {
      const antes = feitos.get(chave);
      if (antes) return antes;

      const agora = enviar();
      feitos.set(chave, agora);

      /* Falhou: a proxima tentativa VALE, e leva o mesmo identificador no
       * WhatsApp. Guardar a falha faria a tela nunca mais conseguir mandar
       * aquela mensagem. */
      agora.catch(() => feitos.delete(chave));

      if (feitos.size > limite) {
        const maisVelha = feitos.keys().next().value;
        if (maisVelha !== undefined) feitos.delete(maisVelha);
      }
      return agora;
    },

    /** Quantos envios estao lembrados agora. Para o teste e para /saude. */
    get tamanho(): number {
      return feitos.size;
    },
  };
}

/**
 * Identificador de mensagem no formato do WhatsApp, como a tela manda.
 *
 * Conferir o formato importa: o Baileys passa este valor direto como
 * `messageId`, e um valor fora do padrao faz o WhatsApp recusar a mensagem
 * inteira -- ou, pior, aceitar e devolver um id que nao casa com nada.
 */
export const FORMATO_DO_UID = /^3EB0[0-9A-F]{18}$/;
export const uidValido = (v: unknown): v is string =>
  typeof v === "string" && FORMATO_DO_UID.test(v);
