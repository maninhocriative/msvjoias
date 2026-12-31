/**
 * O que é, e o que não é, um telefone que pode virar conversa.
 *
 * Mora aqui, e não dentro de uma rota, porque a mesma pergunta aparece na
 * entrada de mensagem, no envio e no cadastro de cliente — e responder
 * diferente em cada lugar foi o que criou conversa repetida e contato que
 * ninguém consegue atender.
 */

/**
 * Aceita? A faixa larga é a do padrão internacional; para o Brasil a regra é
 * mais apertada, porque o formato é conhecido: 55 + DDD de 2 + 8 ou 9.
 *
 * O CRM não confia no gateway: o gateway já confere, e o CRM confere de novo.
 * São processos diferentes, publicados em momentos diferentes, e um gateway
 * desatualizado não pode sujar o banco.
 */
export function telefoneValido(numero: string | null | undefined): boolean {
  const d = String(numero ?? "").replace(/\D/g, "");
  if (d.length < 8 || d.length > 15) return false;

  if (d.startsWith("55")) {
    if (d.length !== 12 && d.length !== 13) return false;
    const ddd = Number(d.slice(2, 4));
    if (!Number.isFinite(ddd) || ddd < 11 || ddd > 99) return false;
    const resto = d.slice(4);
    if (resto.length === 9 && !resto.startsWith("9")) return false;
    if (resto.length === 8 && /^[01]/.test(resto)) return false;
  }

  /* Número todo igual não existe em lugar nenhum. */
  if (/^(\d)\1+$/.test(d)) return false;

  return true;
}

/**
 * Os dois jeitos de escrever o mesmo celular brasileiro.
 *
 * Serve para procurar: o cadastro pode ter o nono dígito e a conversa não, e
 * tratar como pessoas diferentes cria duas fichas do mesmo cliente. Só vale
 * para o Brasil — em outro país, um dígito a mais é outra pessoa.
 */
export function variacoes(numero: string): string[] {
  const d = String(numero).replace(/\D/g, "");
  const saida = new Set<string>([d]);
  if (d.startsWith("55")) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    if (resto.length === 9 && resto.startsWith("9")) saida.add(`55${ddd}${resto.slice(1)}`);
    if (resto.length === 8) saida.add(`55${ddd}9${resto}`);
  }
  return [...saida];
}

/** São o mesmo contato, ignorando o nono dígito (só no Brasil)? */
export function mesmoContato(a: string, b: string): boolean {
  const x = variacoes(a);
  return variacoes(b).some((v) => x.includes(v));
}

/* ────────────────────────────────────────────────────────────────────────
 * A partir daqui, a regra que veio da documentação do chat que não quebra.
 * Ver _entrada/chat-maninho/docs/03-banco.md e 05-armadilhas.md.
 *
 * O que faltava aqui não era validação: era UMA FORMA CANÔNICA.
 * `variacoes` e `mesmoContato` ajudam a PROCURAR, mas nada impedia GRAVAR a
 * mesma pessoa duas vezes — uma com o nono dígito e outra sem. Foi assim que
 * nasceram as duas conversas do dono (559284078295 e 5592984078295) e os 25
 * contatos repetidos entre os 2.007.
 * ──────────────────────────────────────────────────────────────────────── */

/** DDDs que existem de verdade. Sem isto, "55" + lixo vira telefone válido. */
const DDDS = new Set(
  ("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 "
    + "51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99").split(" "),
);

/**
 * Os países que o CRM conhece, com o tamanho do número SEM o código do país.
 *
 * Não é lista de permissão: país de fora continua sendo aceito, só não ganha
 * tratamento próprio. Existe para NÃO reescrever a regra proibida pela
 * documentação — "se tem 10 ou 11 dígitos, ponha 55" — que transforma número
 * dos Estados Unidos (+1 e mais 10 = 11 dígitos) em brasileiro. A
 * documentação conta que essa regra já reapareceu duas vezes, em arquivos
 * diferentes, meses depois de corrigida.
 */
const PAISES = [
  { ddi: "55", iso: "BR", local: 11 },
  { ddi: "1", iso: "US", local: 10 },
  { ddi: "351", iso: "PT", local: 9 },
  { ddi: "54", iso: "AR", local: 11 },
  { ddi: "598", iso: "UY", local: 9 },
  { ddi: "595", iso: "PY", local: 9 },
  { ddi: "56", iso: "CL", local: 9 },
  { ddi: "57", iso: "CO", local: 10 },
  { ddi: "51", iso: "PE", local: 9 },
  { ddi: "52", iso: "MX", local: 10 },
  { ddi: "34", iso: "ES", local: 9 },
  { ddi: "39", iso: "IT", local: 10 },
  { ddi: "44", iso: "GB", local: 10 },
  { ddi: "33", iso: "FR", local: 9 },
  { ddi: "49", iso: "DE", local: 11 },
  { ddi: "31", iso: "NL", local: 9 },
  { ddi: "41", iso: "CH", local: 9 },
  { ddi: "353", iso: "IE", local: 9 },
  { ddi: "61", iso: "AU", local: 9 },
  { ddi: "81", iso: "JP", local: 10 },
  { ddi: "244", iso: "AO", local: 9 },
  { ddi: "258", iso: "MZ", local: 9 },
] as const;

export type Pais = (typeof PAISES)[number];

/* O DDI mais longo primeiro: senão "1" casaria antes de "351". */
const POR_DDI = [...PAISES].sort((a, b) => b.ddi.length - a.ddi.length);

export const soDigitos = (valor: unknown): string => String(valor ?? "").replace(/\D/g, "");

/** De que país é um número JÁ guardado. null quando o DDI não está na lista. */
export function paisDoTelefone(guardado: string | null | undefined): Pais | null {
  const d = soDigitos(guardado);
  return POR_DDI.find((p) => d.startsWith(p.ddi) && d.length > p.ddi.length) ?? null;
}

/**
 * Lê um valor que JÁ está guardado. Só limpa; nunca inventa código de país.
 *
 * É o que o miolo do sistema usa. Normalizar aqui transformaria 12125551234,
 * dos Estados Unidos, em 5512125551234.
 */
export function lerGuardado(valor: string | null | undefined): string {
  const d = soDigitos(valor);
  return d.length >= 8 && d.length <= 15 ? d : "";
}

/**
 * Deixa pronto para guardar, A PARTIR DO QUE A PESSOA DIGITOU.
 *
 * Não use em valor que saiu do banco: para isso existe `lerGuardado`. Com "+"
 * o número já vem completo e nada é inventado em cima.
 */
export function normalizarTelefone(valor: string | null | undefined, ddi = "55"): string {
  const bruto = String(valor ?? "").trim();
  if (!bruto || !/^\+?[\d\s().-]{6,30}$/.test(bruto)) return "";
  const d = soDigitos(bruto).replace(/^0+/, "");
  /* A E.164 não passa de 15 dígitos: acima disso não é telefone de lugar nenhum. */
  if (!d || d.length > 15) return "";
  if (bruto.startsWith("+")) return d;
  const pais = PAISES.find((p) => p.ddi === String(ddi)) ?? PAISES[0];
  /* Já traz o próprio DDI? Só se, tirando o DDI, ainda sobrar número demais
   * para ser local — é o que separa 5592... (com DDI) de 92... (sem). */
  const temDdi = d.startsWith(pais.ddi) && d.length > pais.local;
  return pais.ddi + (temDdi ? d.slice(pais.ddi.length) : d);
}

/**
 * Para quem recebe ora valor guardado, ora digitado (importação, webhook).
 *
 * Evita os dois erros de uma vez: inventar país em cima de quem já tem, e
 * deixar sem país quem não tem.
 */
export function lerTelefone(valor: string | null | undefined, ddi = "55"): string {
  const guardado = lerGuardado(valor);
  return guardado && paisDoTelefone(guardado) ? guardado : normalizarTelefone(valor, ddi);
}

/**
 * A CHAVE. Uma pessoa, uma linha.
 *
 * No Brasil o nono dígito aparece e some conforme a origem — o WhatsApp manda
 * de um jeito, a planilha de outro — então os dois viram a mesma chave, SEM o
 * nono. Fora do Brasil isso não vale: compara o número inteiro, senão dois
 * países colidiriam pelo final.
 *
 * É isto que faltava. Sem uma forma canônica, cada gravação escolhia a forma
 * que tinha chegado, e a mesma pessoa virava duas.
 */
export function chaveTelefone(valor: string | null | undefined): string {
  const d = lerGuardado(valor);
  if (!d) return "";
  const pais = paisDoTelefone(d);
  if (pais?.iso !== "BR") return d;
  const local = d.slice(2);
  return `55${local.length === 11 && local[2] === "9" ? local.slice(0, 2) + local.slice(3) : local}`;
}

/** Como o número aparece na tela. */
export function mascaraTelefone(guardado: string | null | undefined): string {
  const d = soDigitos(guardado);
  if (!d) return "";
  const pais = paisDoTelefone(d);
  if (!pais) return `+${d}`;
  const local = d.slice(pais.ddi.length);
  if (pais.iso === "BR" && (local.length === 10 || local.length === 11)) {
    const corte = local.length === 11 ? 7 : 6;
    return `+55 (${local.slice(0, 2)}) ${local.slice(2, corte)}-${local.slice(corte)}`;
  }
  if (pais.iso === "US" && local.length === 10) {
    return `+1 (${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
  }
  return `+${pais.ddi} ${local.replace(/(\d{3})(?=\d)/g, "$1 ")}`.trimEnd();
}

/** O DDD é de verdade? Só faz sentido no Brasil. */
export function dddValido(guardado: string | null | undefined): boolean {
  const d = lerGuardado(guardado);
  if (!d.startsWith("55")) return true;
  return DDDS.has(d.slice(2, 4));
}
