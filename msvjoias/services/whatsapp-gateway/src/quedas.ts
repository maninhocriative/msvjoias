/**
 * O que fazer quando a conexão cai, código por código.
 *
 * Tratar toda queda do mesmo jeito custou a sessão do número da loja em
 * 29/12: durante uma instabilidade veio um 401 ("aparelho removido"), o
 * gateway apagou a sessão na primeira vez, e foi preciso parear de novo.
 *
 * A tabela abaixo veio da documentação do sistema que já roda em produção,
 * onde esses limites foram achados na prática. A regra de fundo: **apagar a
 * sessão é a última coisa**, porque é a única que obriga alguém a pegar o
 * celular e ler um QR Code.
 */

export type Decisao =
  /** Reabrir na hora: não é falha. */
  | "reabrir"
  /** Outra conexão assumiu: parar, não reconectar. */
  | "substituida"
  /** O WhatsApp recusou a conta: parar e avisar. */
  | "recusada"
  /** Tentar de novo, com espera crescente. */
  | "tentar"
  /** Sessão perdida de vez: apagar e pedir QR. */
  | "apagar";

/**
 * Quantas vezes seguidas o MESMO código precisa vir antes de apagar.
 *
 * 401 aparece em instabilidade e não só quando alguém removeu o aparelho de
 * verdade — por isso duas. 500 cobre qualquer falha desconhecida da
 * biblioteca, por isso seis: apagar a sessão por um erro genérico é trocar
 * um problema passageiro por um pareamento manual.
 */
const ATE_APAGAR: Record<number, number> = {
  401: 2,  // aparelho removido no celular
};

/**
 * Codigos que NUNCA apagam a sessao, por mais que se repitam.
 *
 * O 500 saiu da lista de apagar depois de ler a documentacao oficial do
 * Baileys, que e explicita: sobre o 500 (`badSession`), "An error at
 * WhatsApp. The session is not broken" -- e manda reconectar com espera
 * crescente. Nos apagavamos na sexta vez seguida, trocando um problema do
 * lado deles por um pareamento manual do nosso lado.
 *
 * O 411 (`multideviceMismatch`) a doc manda PARAR, nao apagar: reconectar
 * nao resolve e apagar tambem nao. Vira "recusada", que para e avisa.
 */
const NUNCA_APAGAM = new Set([500, 408, 428, 503]);

export function decidirQueda(codigo: number | null | undefined, seguidas: number): Decisao {
  // 515: o WhatsApp pede reinício logo depois de parear. É sucesso, não queda.
  if (codigo === 515) return "reabrir";

  /* 440: outra conexão assumiu a sessão. Reconectar aqui é o que mantém o
   * loop vivo — a nova derruba esta, esta derruba a nova, sem fim. */
  if (codigo === 440) return "substituida";

  // 403: o WhatsApp recusou a conta. Insistir piora.
  if (codigo === 403) return "recusada";

  /* 411: a doc manda PARAR. Reconectar nao resolve e apagar tampouco --
   * e um desencontro de multi-dispositivo, que so se resolve no celular. */
  if (codigo === 411) return "recusada";

  // o 500 e as quedas de rede: tentar sempre, nunca apagar
  if (codigo != null && NUNCA_APAGAM.has(codigo)) return "tentar";

  const limite = codigo == null ? undefined : ATE_APAGAR[codigo];
  if (limite !== undefined && seguidas >= limite) return "apagar";

  return "tentar";
}

/** A espera dobra a cada tentativa, até um minuto. */
export function esperaDaQueda(tentativas: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.min(tentativas, 5));
}
