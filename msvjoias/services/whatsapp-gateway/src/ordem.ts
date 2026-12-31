/**
 * Uma corrente de promessas: um evento de cada vez, na ordem em que chegaram.
 *
 * O `messages.upsert` do Baileys e async, e o Baileys NAO espera o nosso
 * tratamento terminar antes de disparar o proximo. Dois eventos proximos --
 * duas mensagens seguidas, ou o historico que chega em partes -- rodavam ao
 * mesmo tempo, e quem terminasse primeiro entrava primeiro no CRM. A conversa
 * aparecia fora de ordem.
 *
 * Fica em arquivo proprio, sem importar o Baileys, para o teste exercitar a
 * ordem de verdade em vez de conferir se a linha existe no codigo.
 */

export type Corrente = {
  /** Enfileira. Devolve a promessa que termina quando ESTA tarefa terminou. */
  emOrdem(tarefa: () => Promise<void>): Promise<void>;
  /** Espera a corrente inteira esvaziar. Usado no desligamento. */
  esperar(): Promise<void>;
  /** Quantas tarefas ainda nao terminaram. */
  readonly pendentes: number;
};

export function criarCorrente(
  aoFalhar: (erro: unknown) => void = (e) => console.error("[corrente]", e),
): Corrente {
  let fim: Promise<void> = Promise.resolve();
  let pendentes = 0;

  return {
    emOrdem(tarefa) {
      pendentes += 1;
      /* O catch e obrigatorio, e nao zelo.
       *
       * Sem ele, uma tarefa que falha deixa a promessa rejeitada e TODAS as
       * seguintes param junto: uma mensagem com problema congelaria o chat
       * inteiro ate reiniciar o processo. */
      fim = fim
        .then(tarefa)
        .catch(aoFalhar)
        .finally(() => { pendentes -= 1; });
      return fim;
    },
    esperar() {
      return fim;
    },
    get pendentes() {
      return pendentes;
    },
  };
}
