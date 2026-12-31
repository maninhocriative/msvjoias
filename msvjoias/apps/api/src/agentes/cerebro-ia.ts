/**
 * A chave de IA da Mel, e quanto ela custa.
 *
 * Pedido do Thiago em 31/12: ligar um cérebro de verdade, SÓ NA MEL.
 *
 * Três decisões, e as três são travas:
 *
 * 1. A chave é POR AGENTE. Uma chave do sistema faria a Luna ganhar cérebro
 *    junto, sem ninguém pedir — e a Luna fala com cliente, onde IA solta
 *    inventa preço e prazo.
 * 2. Quem atende cliente NÃO liga cérebro por aqui. Não é opinião: a função
 *    recusa.
 * 3. Tem teto de gasto por dia. Conta de IA sobe sozinha quando algo entra
 *    em laço, e este sistema já teve um laço de aviso esta semana.
 */

/** Teto padrão por dia, em centavos de dólar. US$ 2,00. */
export const TETO_PADRAO_CENTS = 200;

export type Preco = { entrada_1m: number; saida_1m: number };

/**
 * Quanto custou uma chamada, em centavos de dólar.
 *
 * O preço vem do banco, não daqui: preço de API muda, e eu não quero um
 * deploy para corrigir conta. Sem preço cadastrado, devolve 0 e o medidor
 * mostra os tokens — melhor contar errado em dinheiro do que esconder o uso.
 */
export function custoEmCents(
  tokensEntrada: number, tokensSaida: number, preco: Preco | null,
): number {
  if (!preco) return 0;
  const dolares =
    (Math.max(tokensEntrada, 0) / 1_000_000) * preco.entrada_1m +
    (Math.max(tokensSaida, 0) / 1_000_000) * preco.saida_1m;
  return dolares * 100;
}

export type Veredito =
  | { pode: true }
  | { pode: false; motivo: string };

/**
 * Esta agente pode ligar cérebro?
 *
 * A pergunta é feita antes de gravar a chave E antes de cada chamada. Duas
 * vezes de propósito: entre uma coisa e outra alguém pode ter marcado a
 * agente como atendente de cliente.
 */
export function podeTerCerebro(agente: { nome: string; atende_cliente: number | boolean }): Veredito {
  if (agente.atende_cliente) {
    return {
      pode: false,
      motivo:
        `${agente.nome} atende cliente, e agente de atendimento não liga cérebro próprio por aqui. ` +
        "Com IA solta falando com cliente, preço, prazo e desconto viram invenção — e a loja paga. " +
        "Quem atende responde pelo conector, com as travas no meio.",
    };
  }
  return { pode: true };
}

/**
 * O gasto de hoje passou do teto?
 *
 * `gastoHojeCents` vem somado do medidor. Teto 0 significa sem teto, e é
 * decisão dele — mas o padrão é ter teto, porque o estrago de um laço é
 * silencioso: ninguém percebe até a fatura.
 */
export function dentroDoTeto(gastoHojeCents: number, tetoCents: number): Veredito {
  if (!tetoCents || tetoCents <= 0) return { pode: true };
  if (gastoHojeCents < tetoCents) return { pode: true };
  const g = (gastoHojeCents / 100).toFixed(2);
  const t = (tetoCents / 100).toFixed(2);
  return {
    pode: false,
    motivo:
      `O teto de hoje já foi usado: US$ ${g} de US$ ${t}. ` +
      "Ela volta a pensar amanhã, ou agora se você levantar o teto no card dela.",
  };
}

/** Uma chave que parece mesmo uma chave. Não confere se funciona — isso quem diz é a OpenAI. */
export function chaveParece(valor: string): Veredito {
  const v = String(valor ?? "").trim();
  if (!v) return { pode: false, motivo: "Cole a chave." };
  if (/\s/.test(v)) return { pode: false, motivo: "A chave veio com espaço no meio. Copie de novo, inteira." };
  if (v.length < 20) return { pode: false, motivo: "Essa chave está curta demais para ser uma chave de API." };
  if (!/^sk-/.test(v)) {
    return { pode: false, motivo: 'Chave da OpenAI começa com "sk-". Confira se você copiou a chave certa.' };
  }
  return { pode: true };
}

/** Os quatro últimos, para a tela mostrar sem nunca revelar a chave. */
export const dica = (chave: string): string => String(chave ?? "").trim().slice(-4);

/**
 * O que a tela mostra do gasto.
 *
 * Em dólar e em real, porque ele pensa em real — mas o cálculo e a cobrança
 * são em dólar, então os dois aparecem e a conversão fica explícita.
 */
export function resumoDoGasto(
  cents: number, chamadas: number, dolarEmReal: number | null,
): { dolar: string; real: string | null; chamadas: number; porChamada: string } {
  const dolar = cents / 100;
  return {
    dolar: `US$ ${dolar.toFixed(2)}`,
    real: dolarEmReal ? `R$ ${(dolar * dolarEmReal).toFixed(2)}` : null,
    chamadas,
    porChamada: chamadas > 0 ? `US$ ${(dolar / chamadas).toFixed(4)}` : "—",
  };
}
