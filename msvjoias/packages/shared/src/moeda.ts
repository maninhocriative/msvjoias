/**
 * Leitura de valor em dinheiro digitado por gente.
 *
 * O bug que originou isto: o campo mostrava "218.00" (vindo de `toFixed`) e,
 * ao salvar, o ponto era tratado como separador de milhar. R$ 218,00 virou
 * R$ 21.800,00 — num pedido, isso é dinheiro errado na mão do vendedor.
 *
 * Aqui o texto é lido como a pessoa escreveu, nos dois formatos, porque na
 * prática aparecem os dois: o do teclado numérico do celular (ponto) e o
 * brasileiro (vírgula).
 */

/**
 * Texto -> centavos inteiros. Devolve null quando não dá para ler um número.
 *
 * Centavos INTEIROS porque centavo em ponto flutuante acumula diferença: três
 * parcelas de R$ 33,33 têm de somar R$ 99,99, não R$ 99,98999999.
 */
export function lerCentavos(texto: string | number | null | undefined): number | null {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === "number") {
    return Number.isFinite(texto) ? Math.round(texto * 100) : null;
  }

  const limpo = String(texto).trim().replace(/\s/g, "").replace(/^R\$/i, "").trim();
  if (!limpo) return null;
  if (!/^-?[\d.,]+$/.test(limpo)) return null;

  const negativo = limpo.startsWith("-");
  const corpo = negativo ? limpo.slice(1) : limpo;
  if (!corpo) return null;

  const temVirgula = corpo.includes(",");
  const pontos = (corpo.match(/\./g) ?? []).length;

  let normalizado: string;

  if (temVirgula) {
    // formato brasileiro: ponto é milhar, vírgula é decimal — "1.234,56"
    normalizado = corpo.replace(/\./g, "").replace(",", ".");
  } else if (pontos === 0) {
    normalizado = corpo;
  } else if (pontos === 1) {
    const [inteiro, decimal] = corpo.split(".");
    // "1.234" com três casas é milhar no Brasil; "218.00" e "0.5" são decimais
    normalizado = decimal.length === 3 && inteiro.length > 0 ? `${inteiro}${decimal}` : corpo;
  } else {
    // vários pontos só fazem sentido como milhar: "1.234.567"
    normalizado = corpo.replace(/\./g, "");
  }

  if (!/^\d*\.?\d*$/.test(normalizado) || normalizado === "." || normalizado === "") return null;

  // Conta em texto, sem passar por float em momento nenhum.
  // `Math.round(1.005 * 100)` devolve 100, não 101, porque 1.005 em binário é
  // 1.00499...; em dinheiro isso vira centavo sumido.
  const [inteiro = "0", decimal = ""] = normalizado.split(".");
  const doisPrimeiros = (decimal + "00").slice(0, 2);
  let cents = Number(inteiro || "0") * 100 + Number(doisPrimeiros);
  if (!Number.isFinite(cents)) return null;

  // terceira casa decide o arredondamento do último centavo
  const terceira = decimal[2];
  if (terceira && Number(terceira) >= 5) cents += 1;

  return negativo ? -cents : cents;
}

/** Centavos -> "1.234,56", para preencher o campo em formato brasileiro. */
export function centavosParaCampo(cents: number | null | undefined): string {
  const n = Number(cents ?? 0);
  if (!Number.isFinite(n)) return "";
  return (n / 100)
    .toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .replace(/\u00a0/g, " ");
}

/** Centavos -> "R$ 1.234,56", para exibição. */
export function centavosParaReais(cents: number | null | undefined): string {
  const n = Number(cents ?? 0);
  if (!Number.isFinite(n)) return "R$ 0,00";
  // toLocaleString usa espaço não separável (U+00A0) depois do "R$"; trocamos
  // por espaço comum, senão qualquer comparação ou busca de texto falha
  return (n / 100)
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/\u00a0/g, " ");
}
