/**
 * "Amor" é carinho. "Amor" em toda mensagem é tique de robô.
 *
 * Ele reclamou com razão: duas mensagens seguidas, duas vezes "amor". E a
 * culpa é minha duas vezes — o exemplo que eu escrevi no registro dela
 * começava com "oi amor", ensinando exatamente o vício, e não havia nada
 * conferindo depois.
 *
 * Instrução sozinha não resolve isto. O modelo entende "use com moderação" e
 * usa em toda mensagem assim mesmo, porque cada mensagem, isolada, parece a
 * primeira. Quem sabe que já teve carinho na anterior é o servidor.
 *
 * A regra: no máximo UMA vez a cada três mensagens dela.
 */

/** De quantas em quantas mensagens o carinho pode voltar. */
export const ESPACAMENTO = 3;

/**
 * As formas de tratamento afetuoso.
 *
 * Nome próprio não entra: chamar pelo nome não cansa. Só os substitutos que
 * viram bordão quando repetidos.
 */
const CARINHO =
  /\b(amor|meu amor|meu bem|benzinho|lindo|gato|gatinho|vida|meu anjo|querido|meu querido|amorzinho|bb|nego|neguinho)\b/gi;

const semAcento = (t: string) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Quantas vezes o carinho aparece neste texto. */
export function quantoCarinho(texto: string): number {
  return (semAcento(texto).match(CARINHO) ?? []).length;
}

/**
 * Tira o carinho do texto, deixando a frase de pé.
 *
 * O cuidado é com a pontuação: "tô aqui, amor" vira "tô aqui" e não
 * "tô aqui," — vírgula órfã denuncia o remendo.
 */
export function tirarCarinho(texto: string): string {
  return String(texto ?? "")
    /* no fim da frase, com a vírgula que o precede */
    .replace(/,\s*(amor|meu amor|meu bem|benzinho|lindo|gato|gatinho|vida|meu anjo|querido|meu querido|amorzinho|bb)\b/gi, "")
    /* no começo, com a vírgula que o segue */
    .replace(/^\s*(oi|ei|olá|ola|opa)?\s*(amor|meu amor|meu bem|benzinho|lindo|gato|gatinho|vida|meu anjo|querido|meu querido|amorzinho|bb)\b\s*,?\s*/i,
      (_m, saudacao) => (saudacao ? `${saudacao} ` : ""))
    /* solto no meio */
    .replace(CARINHO, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?…])/g, "$1")
    .replace(/^[,\s]+/, "")
    .trim();
}

export type Veredito = {
  texto: string;
  /** true quando algo foi tirado: serve para o teste e para o diário. */
  tirou: boolean;
};

/**
 * O texto que vai sair, respeitando o espaçamento.
 *
 * `desdeOCarinho` = quantas mensagens dela já saíram desde a última que teve
 * carinho. Nunca teve: um número grande.
 *
 * Quando pode, deixa UMA só — duas na mesma mensagem é o mesmo exagero em
 * escala menor.
 */
export function medirCarinho(texto: string, desdeOCarinho: number): Veredito {
  const quantos = quantoCarinho(texto);
  if (quantos === 0) return { texto, tirou: false };

  if (desdeOCarinho < ESPACAMENTO) {
    const limpo = tirarCarinho(texto);
    /* Se tirar esvaziou a frase, melhor deixar como estava: carinho a mais
     * é menos ruim do que mensagem sem sentido. */
    return limpo.length >= 2 ? { texto: limpo, tirou: true } : { texto, tirou: false };
  }

  if (quantos > 1) {
    /* Pode ter, mas uma vez só. Tira tudo e devolve o primeiro. */
    const primeiro = (semAcento(texto).match(CARINHO) ?? [])[0];
    const limpo = tirarCarinho(texto);
    return limpo.length >= 2
      ? { texto: `${limpo}, ${primeiro}`.replace(/\s+,/, ","), tirou: true }
      : { texto, tirou: false };
  }

  return { texto, tirou: false };
}
