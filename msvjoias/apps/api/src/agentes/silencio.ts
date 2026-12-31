/**
 * Mandar a supervisora calar a boca — e ela obedecer.
 *
 * Em 31/12 o Thiago escreveu para ela que não queria mais aviso, e os avisos
 * continuaram. Não foi desobediência: não existia comando de parar, e o aviso
 * nem é a agente falando — é um cron que lê o banco e emenda texto. A ordem
 * dele não tinha onde ser recebida.
 *
 * O silêncio tem hora para acabar de propósito. Silêncio permanente faz a
 * pessoa perder justamente o aviso que importava, e isso é pior do que aviso
 * demais.
 */

/** Quanto dura cada forma de pedir silêncio, em minutos. */
export const ATE_AMANHA_MIN = 12 * 60;
export const PADRAO_MIN = 3 * 60;
export const MAXIMO_MIN = 7 * 24 * 60;

export type Pedido =
  | { silenciar: false }
  | { silenciar: true; minutos: number; comoEntendi: string }
  | { silenciar: "voltar" };

/** Tira acento e pontuação, para "até amanhã" e "ate amanha" serem a mesma coisa. */
function limpar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * O que ele quis dizer.
 *
 * Reconhece o jeito como a pessoa fala de verdade, não um comando decorado:
 * "para de me mandar mensagem", "não me avise hoje", "só amanhã", "silêncio".
 */
export function lerPedidoDeSilencio(texto: string): Pedido {
  const t = limpar(texto);
  if (!t) return { silenciar: false };

  /* Primeiro o pedido de VOLTAR, senão "pode voltar a me avisar" cairia na
   * palavra "avisar" e seria entendido como mandar calar. */
  if (/\b(pode voltar|volta a avisar|voltar a avisar|pode avisar|destravar|desbloqueia|volta os avisos|retoma)\b/.test(t)) {
    return { silenciar: "voltar" };
  }

  const mandouParar =
    /\b(para de|pare de|parar de|chega de|nao quero|não quero|nao me|silencio|quieta|cala)\b/.test(t) &&
    /\b(avis|mensag|mandar|manda|falar|incomod|notific)/.test(t);

  const soSilencio = /^(silencio|quieta|calada|para|pare|chega)$/.test(t);

  if (!mandouParar && !soSilencio) return { silenciar: false };

  /* Até amanhã é o pedido mais comum dele, e merece um prazo próprio: parar
   * só três horas de madrugada não resolve nada. */
  if (/\b(amanha|manha de amanha|so amanha|ate amanha)\b/.test(t)) {
    return { silenciar: true, minutos: ATE_AMANHA_MIN, comoEntendi: "até amanhã" };
  }

  /* "por 2 horas", "30 minutos", "2h" */
  const horas = t.match(/\b(\d{1,2})\s*(h|hora|horas)\b/);
  if (horas) {
    const m = Math.min(Number(horas[1]) * 60, MAXIMO_MIN);
    return { silenciar: true, minutos: m, comoEntendi: `por ${horas[1]}h` };
  }
  const minutos = t.match(/\b(\d{1,3})\s*(min|minuto|minutos)\b/);
  if (minutos) {
    const m = Math.min(Number(minutos[1]), MAXIMO_MIN);
    return { silenciar: true, minutos: m, comoEntendi: `por ${minutos[1]} min` };
  }

  if (/\bhoje\b/.test(t)) {
    return { silenciar: true, minutos: ATE_AMANHA_MIN, comoEntendi: "pelo resto de hoje" };
  }

  return { silenciar: true, minutos: PADRAO_MIN, comoEntendi: "por 3 horas" };
}

/** Como ela confirma, para ele saber que foi recebido e até quando vale. */
export function confirmacao(minutos: number, comoEntendi: string): string {
  const ate = minutos >= 60
    ? `${Math.floor(minutos / 60)}h${minutos % 60 ? ` e ${minutos % 60}min` : ""}`
    : `${minutos} min`;
  return (
    `Entendi: paro de te avisar ${comoEntendi} (${ate}).\n\n` +
    "Se algo urgente aparecer eu guardo e te conto quando voltar. " +
    'Para soltar antes, é só me dizer "pode voltar a avisar".'
  );
}
