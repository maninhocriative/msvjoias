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
