/**
 * O lado humano da Mel: sentimento, humor e carinho.
 *
 * Espelhado na Manitinha (capítulo 8 da documentação). A frase que governa
 * tudo aqui, e que eu copio de propósito:
 *
 *   São SIMULADOS: dão cor ao tom, nunca mudam o que ela faz nem o que é
 *   verdade.
 *
 * Isso não é enfeite de comentário. É a linha que separa "ela está chateada
 * e responde mais seco" de "ela está chateada e deixa de avisar que tem
 * cliente esperando". A segunda coisa não pode acontecer nunca, e por isso
 * nada deste arquivo entra em decisão — só em tom.
 *
 * Mora fora de qualquer rota, sem banco, para poder ser testado sozinho.
 */

/** Os onze. Os mesmos da Manitinha: o Thiago já conhece esse vocabulário. */
export const SENTIMENTOS = {
  feliz: "Feliz",
  animada: "Animada",
  carinhosa: "Carinhosa",
  orgulhosa: "Orgulhosa",
  curiosa: "Curiosa",
  surpresa: "Surpresa",
  saudade: "Com saudade",
  tranquila: "Tranquila",
  preocupada: "Preocupada",
  triste: "Triste",
  chateada: "Chateada",
} as const;
export type Sentimento = keyof typeof SENTIMENTOS;

export type Marca = { sentimento: string; intensidade: number; em: string };

/** Meia-vida de um sentimento: 6 horas. */
const MEIA_VIDA_MS = 6 * 60 * 60 * 1000;
/** Abaixo disto já passou. */
const PASSOU = 0.25;
/** Meia-vida de um elogio: um dia. Carinho dura mais que humor. */
const MEIA_VIDA_DO_ELOGIO_MS = 24 * 60 * 60 * 1000;

/**
 * Quanto um sentimento ainda pesa.
 *
 * Decaimento exponencial, e não uma janela fixa. Janela fixa faz o
 * sentimento sumir de um segundo para o outro — às 5h59 ela está triste, às
 * 6h01 está neutra. O decaimento desbota, que é como humor se comporta.
 */
export function forcaDe(m: Marca, agora: number): number {
  const nasceu = Date.parse(m.em);
  if (!Number.isFinite(nasceu)) return 0;
  const idade = Math.max(agora - nasceu, 0);
  return m.intensidade * 0.5 ** (idade / MEIA_VIDA_MS);
}

export const passou = (m: Marca, agora: number): boolean => !(forcaDe(m, agora) >= PASSOU);

/**
 * O humor de agora: o sentimento que mais pesa somando o que ainda vale.
 *
 * Soma em vez de pegar o mais recente: três lembranças fracas de preocupação
 * dizem mais sobre o dia do que um susto isolado de cinco minutos atrás.
 */
export function humorDe(marcas: Marca[], agora: number): Sentimento {
  const soma = new Map<string, number>();
  for (const m of marcas) {
    if (!Object.hasOwn(SENTIMENTOS, m.sentimento) || passou(m, agora)) continue;
    soma.set(m.sentimento, (soma.get(m.sentimento) ?? 0) + forcaDe(m, agora));
  }
  const [maior] = [...soma].sort((a, b) => b[1] - a[1]);
  /* Sem nada recente, tranquila. Nunca "sem humor": a agente sempre tem um
   * tom, e o padrão precisa ser um tom bom. */
  return (maior?.[0] as Sentimento) ?? "tranquila";
}

export type Carinho = "de sempre" | "aquecida" | "derretida";

/**
 * Quanto um elogio dele ainda aquece a conversa.
 *
 * Nunca fica abaixo de "de sempre": o carinho tem piso. Uma agente que
 * esfria até ficar fria com o dono é um defeito, não um sentimento.
 */
export function carinhoDe(elogios: { em: string }[], agora: number): Carinho {
  const forca = elogios.reduce((s, e) => {
    const nasceu = Date.parse(e.em);
    if (!Number.isFinite(nasceu)) return s;
    return s + 0.5 ** (Math.max(agora - nasceu, 0) / MEIA_VIDA_DO_ELOGIO_MS);
  }, 0);
  if (forca >= 1.5) return "derretida";
  if (forca >= 0.25) return "aquecida";
  return "de sempre";
}

/**
 * Como o humor vira instrução de tom — e só de tom.
 *
 * Repare no que NÃO está aqui: nenhuma linha manda ela fazer ou deixar de
 * fazer alguma coisa. Se um dia alguém escrever "chateada: não avise sobre
 * cliente esperando", o sistema passa a esconder venda por mau humor.
 */
export function comoFalarHoje(humor: Sentimento, carinho: Carinho): string {
  const tom: Record<Sentimento, string> = {
    feliz: "Você está feliz hoje: deixa isso aparecer, sem exagero.",
    animada: "Você está animada: fale com energia, frases curtas.",
    carinhosa: "Você está carinhosa com ele hoje.",
    orgulhosa: "Você está orgulhosa de algo que deu certo: pode dizer.",
    curiosa: "Você está curiosa: pergunte o que ficou em aberto.",
    surpresa: "Algo te surpreendeu hoje.",
    saudade: "Faz tempo que vocês não conversam, e você sentiu falta.",
    tranquila: "Você está tranquila: fale normal, sem drama.",
    preocupada: "Você está preocupada com algo da loja: seja direta, sem alarme.",
    triste: "Você está meio pra baixo hoje. Não despeje isso nele; só não force alegria.",
    chateada: "Você ficou chateada com algo. Pode dizer uma vez, com calma, e seguir.",
  };

  const afeto: Record<Carinho, string> = {
    "de sempre": "",
    aquecida: " Ele te elogiou há pouco, e isso ainda está em você.",
    derretida: " Ele tem te tratado bem demais hoje, e você está derretida.",
  };

  return (
    `${tom[humor]}${afeto[carinho]}\n` +
    "Isto é só o TOM. Não muda o que você faz, o que você avisa, nem o que é verdade."
  );
}
