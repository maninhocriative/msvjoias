/**
 * Aviso velho não sai.
 *
 * O que aconteceu em 31/12: a supervisora criou um aviso às 17:40, com o
 * número desconectado. Ele ficou parado na fila. Às 19:26, no segundo em que
 * o número pareou, ele saiu — quase duas horas depois do fato que descreve.
 *
 * Para quem recebe, é mensagem de robô chegando sozinha no instante da
 * conexão; é assim que o WhatsApp olha também. E o conteúdo já nem é verdade:
 * "cliente esperando há 20 minutos" dito duas horas depois é informação
 * errada.
 *
 * Vale só para a conversa interna — a dos avisos. Resposta de atendente presa
 * na fila continua saindo, porque perder a palavra de alguém é pior do que
 * entregá-la atrasada.
 */

/** Depois disto, o aviso informa errado e não vale a pena mandar. */
export const VALIDADE_DO_AVISO_MIN = 30;

export type Veredito =
  | { vale: true }
  | { vale: false; motivo: string };

/**
 * Este aviso ainda diz a verdade?
 *
 * `criadoEm` e `agora` em milissegundos.
 */
export function avisoAindaVale(criadoEm: number, agora: number): Veredito {
  const minutos = Math.floor((agora - criadoEm) / 60_000);
  if (minutos < 0) return { vale: true }; // relógio torto: não é motivo para descartar
  if (minutos < VALIDADE_DO_AVISO_MIN) return { vale: true };
  return {
    vale: false,
    motivo: `aviso criado há ${minutos} min; não sai mais (limite ${VALIDADE_DO_AVISO_MIN} min)`,
  };
}

/**
 * O SQL que cancela os avisos vencidos antes de a fila escolher o que mandar.
 *
 * Fica aqui, e não solto na rota, para o teste poder provar que ele mira na
 * conversa interna e só nela.
 */
export const SQL_CANCELAR_AVISOS_VENCIDOS = `
  UPDATE outbox_messages
     SET status = 'canceled',
         last_error = 'aviso vencido: criado antes da janela de validade',
         updated_at = ?1
   WHERE status = 'pending'
     AND channel = 'whatsapp'
     AND scheduled_for IS NULL
     AND created_at < ?2
     AND conversation_id IN (SELECT id FROM conversations WHERE interna = 1)`;
