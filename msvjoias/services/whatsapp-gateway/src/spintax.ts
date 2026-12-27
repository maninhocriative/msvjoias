/**
 * Spintax: pequenas variações no texto.
 *
 * Mandar a MESMA frase para cem pessoas é um padrão fácil de ver de fora.
 * `{Olá|Oi|Bom dia}` vira uma das três a cada envio.
 *
 * Cuidado embutido: nunca varia número. "R$ {100|200}" seria um preço
 * diferente para cada cliente — por isso `conferirSpintax` recusa isso antes
 * de a mensagem sair.
 */

export function girar(texto: string, sortear: () => number = Math.random): string {
  // de dentro para fora, para spintax aninhado funcionar
  let resultado = texto;
  let seguranca = 0;
  while (resultado.includes("{") && seguranca < 50) {
    seguranca += 1;
    resultado = resultado.replace(/\{([^{}]*)\}/g, (inteiro, miolo: string) => {
      const opcoes = miolo.split("|");
      if (opcoes.length < 2) return inteiro; // `{x}` sozinho não é spintax
      return opcoes[Math.floor(sortear() * opcoes.length)] ?? opcoes[0]!;
    });
  }
  return resultado;
}

/**
 * Recusa spintax perigoso antes do envio.
 * Devolve a lista de problemas; vazia significa que pode enviar.
 */
export function conferirSpintax(texto: string): string[] {
  const problemas: string[] = [];
  for (const [, miolo] of texto.matchAll(/\{([^{}]*)\}/g)) {
    const opcoes = miolo.split("|");
    if (opcoes.length < 2) continue;
    // número dentro de spintax vira preço ou prazo sorteado: nunca.
    if (opcoes.some((o) => /\d/.test(o))) {
      problemas.push(`"{${miolo}}" tem número: preço e prazo não podem variar.`);
    }
    if (opcoes.some((o) => o.trim() === "")) {
      problemas.push(`"{${miolo}}" tem opção vazia.`);
    }
  }
  const abertas = (texto.match(/\{/g) ?? []).length;
  const fechadas = (texto.match(/\}/g) ?? []).length;
  if (abertas !== fechadas) problemas.push("Chaves desbalanceadas no spintax.");
  return problemas;
}
