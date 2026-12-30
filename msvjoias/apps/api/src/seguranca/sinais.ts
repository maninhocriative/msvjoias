/**
 * O que, visto no nosso próprio banco, indica que o número está em risco.
 *
 * Lógica pura, sem banco e sem rede, para poder ser exercitada de verdade:
 * cada regra aqui é uma decisão que, errada, custa o número da loja — e
 * teste que não roda a decisão não prova nada sobre ela.
 *
 * O que ensinou cada regra está escrito nela. Em 29/12/2026 a Meta
 * restringiu a conta depois de dez avisos automáticos quase idênticos entre
 * 21h e 8h e de um gateway que reconectava dezesseis vezes por hora.
 */

export type Gravidade = "baixo" | "alto";

export type Sinal = {
  sinal: "rajada" | "repeticao" | "fora_de_hora" | "teto_diario" | "reconexao";
  gravidade: Gravidade;
  detalhe: string;
  quantidade: number;
};

export type Envio = {
  /** Quando entrou na fila. */
  em: Date;
  /** Para quem. */
  para: string;
  /** O texto, como foi enviado. */
  texto: string;
  /** Mensagem que uma pessoa escreveu na tela não entra nas contas. */
  automatica: boolean;
};

/* ------------------------------------------------------------------ */

/** Mais que isto em dez minutos é rajada, não conversa. */
const RAJADA_EM_10_MIN = 5;

/** Teto de mensagens automáticas por dia, somando tudo. */
const TETO_DIARIO = 80;

/** Janela em que é aceitável uma automação escrever, em Manaus. */
const HORA_INICIO = 8;
const HORA_FIM = 21;
const MANAUS_UTC = -4;

/** Reconexões por hora acima disto não são de um aparelho de verdade. */
const RECONEXOES_POR_HORA = 12;

/**
 * Dois textos dizem a mesma coisa?
 *
 * Ignora números porque "esperando há 3h" e "há 4h" são o mesmo assunto: o
 * tempo muda sozinho e faria toda repetição parecer novidade. Foi
 * exatamente assim que dez avisos iguais passaram despercebidos.
 */
export function mesmoAssunto(a: string, b: string): boolean {
  const limpar = (t: string) =>
    t.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  return limpar(a) === limpar(b);
}

function horaEmManaus(d: Date): number {
  return new Date(d.getTime() + MANAUS_UTC * 3_600_000).getUTCHours();
}

/**
 * Lê os envios recentes e devolve o que há de errado.
 *
 * Devolve TODOS os sinais, não só o primeiro: quem vai olhar depois precisa
 * saber tudo o que estava acontecendo, e não só o que disparou o
 * desligamento.
 */
export function sinaisDosEnvios(envios: Envio[], agora: Date): Sinal[] {
  const sinais: Sinal[] = [];
  const automaticas = envios.filter((e) => e.automatica);

  /* Rajada: muitas mensagens em pouco tempo é o padrão mais fácil de
   * reconhecer como robô — e o mais caro, porque atinge vários contatos. */
  /* Janela com os dois lados.
   *
   * Só com o piso, mensagem AGENDADA para o futuro entrava na conta dos
   * "últimos dez minutos" e virava rajada que nunca aconteceu — desligar o
   * número por isso seria pior que o problema. */
  const dezMinutos = agora.getTime() - 10 * 60_000;
  const recentes = automaticas.filter(
    (e) => e.em.getTime() >= dezMinutos && e.em.getTime() <= agora.getTime(),
  );
  if (recentes.length > RAJADA_EM_10_MIN) {
    sinais.push({
      sinal: "rajada",
      gravidade: "alto",
      detalhe: `${recentes.length} mensagens automáticas em 10 minutos.`,
      quantidade: recentes.length,
    });
  }

  /* Repetição para o mesmo contato. Três vezes a mesma coisa não é
   * insistência: é defeito, e quem recebe denuncia. */
  const porDestino = new Map<string, Envio[]>();
  for (const e of automaticas) {
    const lista = porDestino.get(e.para) ?? [];
    lista.push(e);
    porDestino.set(e.para, lista);
  }

  for (const [para, lista] of porDestino) {
    for (const base of lista) {
      const iguais = lista.filter((o) => mesmoAssunto(o.texto, base.texto));
      if (iguais.length >= 3) {
        sinais.push({
          sinal: "repeticao",
          gravidade: "alto",
          detalhe: `${iguais.length} mensagens quase idênticas para ${para}.`,
          quantidade: iguais.length,
        });
        break; // uma vez por destino basta
      }
    }
  }

  /* Fora de hora. Mensagem automática de madrugada é o retrato do que a
   * Meta procura — e nenhum atendimento de loja de joias acontece às 3h. */
  const madrugada = automaticas.filter((e) => {
    const h = horaEmManaus(e.em);
    return h < HORA_INICIO || h >= HORA_FIM;
  });
  if (madrugada.length > 0) {
    sinais.push({
      sinal: "fora_de_hora",
      gravidade: "alto",
      detalhe: `${madrugada.length} mensagem(ns) automática(s) fora do horário de 8h às 21h.`,
      quantidade: madrugada.length,
    });
  }

  /* Teto do dia. Sozinho não é prova de nada, mas somado ao resto conta —
   * por isso é "baixo": anota, não desliga. */
  const umDia = agora.getTime() - 24 * 60 * 60_000;
  const noDia = automaticas.filter(
    (e) => e.em.getTime() >= umDia && e.em.getTime() <= agora.getTime(),
  );
  if (noDia.length > TETO_DIARIO) {
    sinais.push({
      sinal: "teto_diario",
      gravidade: "baixo",
      detalhe: `${noDia.length} mensagens automáticas nas últimas 24h.`,
      quantidade: noDia.length,
    });
  }

  return sinais;
}

/**
 * Reconectar demais é tão perigoso quanto mandar demais.
 *
 * Um número que se conecta e cai dezesseis vezes por hora não é um celular:
 * foi assim, sem mandar quase nada, que a conta foi restringida.
 */
export function sinalDeReconexao(quedasNaUltimaHora: number): Sinal | null {
  if (quedasNaUltimaHora <= RECONEXOES_POR_HORA) return null;
  return {
    sinal: "reconexao",
    gravidade: "alto",
    detalhe: `${quedasNaUltimaHora} quedas de conexão na última hora.`,
    quantidade: quedasNaUltimaHora,
  };
}

/** Desliga o número? Só sinal grave desliga. */
export function precisaDesligar(sinais: Sinal[]): boolean {
  return sinais.some((s) => s.gravidade === "alto");
}
