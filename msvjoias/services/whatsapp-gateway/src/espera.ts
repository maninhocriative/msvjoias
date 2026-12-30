/**
 * Quem está esperando o QR aparecer.
 *
 * Mora fora de `session.ts` de propósito: lá dentro o Baileys é importado
 * junto, e um teste que não consegue importar o módulo acaba virando uma
 * cópia da lógica — que passa mesmo quando o código de verdade mudou. Foi
 * assim que uma trava foi publicada hoje sem barrar nada.
 */

type Entrega = (qr: string | null) => void;

export class EsperaDoQr {
  private qrAtual: string | null = null;
  private esperando: Entrega[] = [];

  /** O código que vale agora, se houver. */
  get atual(): string | null {
    return this.qrAtual;
  }

  /** Quantos pedidos estão pendurados. Serve para provar que a fila esvazia. */
  get pendentes(): number {
    return this.esperando.length;
  }

  /** Chegou código novo: guarda e entrega a quem espera. */
  entregar(qr: string): void {
    this.qrAtual = qr;
    const fila = this.esperando;
    this.esperando = [];
    for (const avisar of fila) avisar(qr);
  }

  /** O código venceu ou a sessão caiu. */
  limpar(): void {
    this.qrAtual = null;
  }

  /**
   * O código de agora, ou o próximo que chegar dentro do prazo.
   *
   * Responder "não tem" na hora faz a tela perguntar de novo a cada 3
   * segundos, e entre o pedido e o código cabem vários ciclos vazios — é o
   * que fazia o pareamento parecer lento. O prazo existe para a tela não
   * ficar pendurada quando o WhatsApp não responde.
   */
  esperar(prazoMs: number): Promise<string | null> {
    if (this.qrAtual) return Promise.resolve(this.qrAtual);

    return new Promise((resolver) => {
      let pronto = false;
      const entregar: Entrega = (qr) => {
        if (pronto) return; // chegar depois do prazo não ressuscita a resposta
        pronto = true;
        resolver(qr);
      };

      this.esperando.push(entregar);

      const prazo = setTimeout(() => {
        const i = this.esperando.indexOf(entregar);
        if (i >= 0) this.esperando.splice(i, 1);
        entregar(null);
      }, prazoMs);

      /* Não segura o processo na hora de desligar. */
      prazo.unref?.();
    });
  }
}
