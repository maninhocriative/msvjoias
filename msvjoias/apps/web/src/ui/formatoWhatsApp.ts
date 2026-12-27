/**
 * Formatação de texto do WhatsApp, nos dois sentidos.
 *
 * Saída: o que o cliente vê na bolha. O WhatsApp não mostra `*assim*`, mostra
 * negrito. Antes a bolha exibia os asteriscos crus, o que denunciava que a
 * mensagem passou por um sistema.
 *
 * Entrada: o que a pessoa cola no campo de digitação. Copiar de um documento e
 * colar aqui perdia negrito, itálico e listas, porque <textarea> só guarda
 * texto puro. Convertemos o HTML da área de transferência para a marcação do
 * WhatsApp, que é o formato que o cliente vai receber de verdade.
 */

export type Trecho =
  | { tipo: "texto"; valor: string }
  | { tipo: "negrito" | "italico" | "riscado" | "mono"; valor: string };

const MARCAS: Array<{ marca: string; tipo: Trecho["tipo"] }> = [
  { marca: "```", tipo: "mono" },
  { marca: "*", tipo: "negrito" },
  { marca: "_", tipo: "italico" },
  { marca: "~", tipo: "riscado" },
];

/**
 * Quebra o texto nos trechos formatados.
 *
 * Regras copiadas do WhatsApp, porque é onde a mensagem vai cair:
 *   - a marca não vale se estiver colada em letra ou número (R$ 2*3 não é negrito)
 *   - o conteúdo não pode começar nem terminar em espaço
 *   - o conteúdo não pode ser vazio (`**` fica literal)
 *   - não atravessa quebra de linha
 */
export function separarFormatacao(texto: string): Trecho[] {
  const saida: Trecho[] = [];
  let buffer = "";
  let i = 0;

  const despejar = () => {
    if (buffer) saida.push({ tipo: "texto", valor: buffer });
    buffer = "";
  };

  while (i < texto.length) {
    const achado = MARCAS.find((m) => texto.startsWith(m.marca, i));
    if (!achado) {
      buffer += texto[i];
      i += 1;
      continue;
    }

    const anterior = texto[i - 1];
    // marca colada em letra/número não abre formatação
    if (anterior && /[\p{L}\p{N}]/u.test(anterior)) {
      buffer += texto[i];
      i += 1;
      continue;
    }

    const inicio = i + achado.marca.length;
    const fim = acharFechamento(texto, inicio, achado.marca);
    if (fim === -1) {
      buffer += texto[i];
      i += 1;
      continue;
    }

    const conteudo = texto.slice(inicio, fim);
    if (!conteudo || /^\s|\s$/.test(conteudo)) {
      buffer += texto[i];
      i += 1;
      continue;
    }

    despejar();
    saida.push({ tipo: achado.tipo, valor: conteudo });
    i = fim + achado.marca.length;
  }

  despejar();
  return saida;
}

function acharFechamento(texto: string, desde: number, marca: string): number {
  for (let i = desde; i < texto.length; i += 1) {
    if (texto[i] === "\n") return -1; // formatação não atravessa linha
    if (!texto.startsWith(marca, i)) continue;
    const seguinte = texto[i + marca.length];
    // marca colada em letra/número não fecha
    if (seguinte && /[\p{L}\p{N}]/u.test(seguinte)) continue;
    return i;
  }
  return -1;
}

/** HTML da área de transferência -> marcação do WhatsApp. */
export function htmlParaWhatsApp(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const texto = percorrer(doc.body);
  return texto
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const BLOCOS = new Set(["P", "DIV", "LI", "TR", "SECTION", "ARTICLE", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE"]);

function percorrer(no: Node): string {
  if (no.nodeType === Node.TEXT_NODE) return (no.textContent || "").replace(/\s+/g, " ");
  if (no.nodeType !== Node.ELEMENT_NODE) return "";

  const el = no as HTMLElement;
  const tag = el.tagName;
  if (tag === "BR") return "\n";
  if (tag === "SCRIPT" || tag === "STYLE") return "";

  let dentro = Array.from(el.childNodes).map(percorrer).join("");

  const estilo = el.getAttribute("style") || "";
  const negrito = tag === "B" || tag === "STRONG" || /font-weight:\s*(bold|[6-9]00)/i.test(estilo);
  const italico = tag === "I" || tag === "EM" || /font-style:\s*italic/i.test(estilo);
  const riscado = tag === "S" || tag === "STRIKE" || tag === "DEL" || /line-through/i.test(estilo);
  const mono = tag === "CODE" || tag === "PRE" || tag === "TT";

  if (mono) dentro = envolver(dentro, "```");
  if (negrito) dentro = envolver(dentro, "*");
  if (italico) dentro = envolver(dentro, "_");
  if (riscado) dentro = envolver(dentro, "~");

  if (tag === "LI") dentro = `- ${dentro.trim()}`;
  if (BLOCOS.has(tag)) dentro = `${dentro}\n`;

  return dentro;
}

/** Não marca espaço em branco: `* *` no WhatsApp fica literal, não negrito. */
function envolver(valor: string, marca: string): string {
  const miolo = valor.trim();
  if (!miolo) return valor;
  if (miolo.startsWith(marca) && miolo.endsWith(marca)) return valor;
  const antes = valor.slice(0, valor.length - valor.trimStart().length);
  const depois = valor.slice(valor.trimEnd().length);
  return `${antes}${marca}${miolo}${marca}${depois}`;
}
