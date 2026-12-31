/**
 * A trava de ritmo no UNICO funil por onde passa tudo que o sistema manda
 * sozinho: a rota que entrega a proxima mensagem da fila ao gateway.
 *
 * Por que ela precisa morar AQUI e nao so no gateway:
 *
 * 1. **O teto do gateway vive na memoria.** `services/whatsapp-gateway/
 *    src/ritmo.ts` guarda o historico num array do processo. O plano free do
 *    Render hiberna depois de 15 minutos sem visita e reinicia na proxima --
 *    e a cada reinicio o contador volta a ZERO. O teto de 100 por dia
 *    praticamente nao existia: bastava o gateway dormir para a conta zerar.
 *    Aqui a conta sai do banco, do `sent_at` de verdade, e nenhum reinicio
 *    apaga.
 *
 * 2. **Nao havia janela de horario nenhuma na saida.** A janela existia so
 *    dentro de `agentes/aviso.ts`. Campanha, catalogo, rotina e o motor dos
 *    agentes podiam mandar as 3 da manha. Foi mensagem de madrugada que
 *    ajudou a Meta a restringir o numero da loja em 30/12/2026.
 *
 * Tudo aqui e funcao pura, sem banco e sem rede, para o teste exercitar as
 * bordas de verdade -- 7h59, 21h01, a virada do dia -- em vez de conferir se
 * a linha existe no codigo.
 */

/** Manaus nao tem horario de verao: o deslocamento e fixo. */
export const MANAUS_UTC = -4;

/**
 * A janela de envio automatico, em hora de Manaus.
 *
 * 8h as 21h: comeca quando a loja abre e termina a uma hora em que receber
 * mensagem de loja ainda e normal. Fora dela a mensagem ESPERA, nao falha --
 * quem agendou para as 2h provavelmente erraria o horario de qualquer jeito.
 */
export const HORA_INICIO = 8;
export const HORA_FIM = 21;

/** Os mesmos tetos do gateway, agora contados do banco. */
export const POR_HORA = 30;
export const POR_DIA = 100;

/** A hora em Manaus, de 0 a 23. */
export function horaEmManaus(agora: Date): number {
  return new Date(agora.getTime() + MANAUS_UTC * 3_600_000).getUTCHours();
}

/** Da para mandar automatico nesta hora? */
export function dentroDaJanela(agora: Date): boolean {
  const h = horaEmManaus(agora);
  return h >= HORA_INICIO && h < HORA_FIM;
}

export type Veredito =
  | { pode: true }
  | { pode: false; motivo: string };

/**
 * Decide se a fila pode entregar mais uma mensagem agora.
 *
 * Recebe as contagens prontas de proposito: assim a decisao e testavel sem
 * banco, e quem chama fica responsavel por contar do `sent_at`, que e a
 * unica fonte que sobrevive a reinicio.
 */
export function vereditoDoRitmo(
  agora: Date,
  naUltimaHora: number,
  nasUltimas24h: number,
): Veredito {
  if (!dentroDaJanela(agora)) {
    return {
      pode: false,
      motivo: `Fora da janela de envio (${HORA_INICIO}h as ${HORA_FIM}h de Manaus; agora sao ${horaEmManaus(agora)}h)`,
    };
  }
  if (naUltimaHora >= POR_HORA) {
    return { pode: false, motivo: `Teto de ${POR_HORA} por hora atingido` };
  }
  if (nasUltimas24h >= POR_DIA) {
    return { pode: false, motivo: `Teto de ${POR_DIA} por dia atingido` };
  }
  return { pode: true };
}
