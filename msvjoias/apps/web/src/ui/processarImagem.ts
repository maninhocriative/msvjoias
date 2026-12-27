/**
 * Prepara a foto do produto antes de subir.
 *
 * Por que no navegador e nao no servidor: o Worker da Cloudflare nao tem
 * canvas, e redimensionar la exigiria um serviço pago. Aqui o navegador ja
 * tem tudo, a conversao e instantanea e sobe 150 KB em vez de 5 MB — o que
 * importa de verdade no celular da loja, com internet de Manaus.
 *
 * Decisoes de enquadramento:
 *
 *   QUADRADO 1080x1080 — e o formato que o WhatsApp mostra inteiro no card.
 *   Foto retangular vira quadrada com margem, nunca cortada.
 *
 *   `contain`, nao `cover` — cortar a foto de uma aliança pode tirar
 *   justamente o detalhe que o cliente quer ver. Joia cortada nao vende.
 *
 *   FUNDO BRANCO na margem — as fotos do catalogo ja sao em fundo branco;
 *   margem branca some, margem transparente vira cinza no WhatsApp.
 *
 *   WebP com qualidade decrescente ate caber no peso alvo. Mais rapido de
 *   carregar significa o cliente vendo o produto antes de desistir.
 */

export type FotoPronta = {
  blob: Blob;
  largura: number;
  altura: number;
  bytes: number;
  qualidade: number;
  tipo: string;
};

export type OpcoesFoto = {
  /** lado do quadrado final */
  lado?: number;
  /** peso alvo em bytes; a qualidade cai até caber */
  alvoBytes?: number;
  /** qualidade inicial, 0 a 1 */
  qualidadeInicial?: number;
  /** não desce abaixo disto, mesmo sem atingir o alvo */
  qualidadeMinima?: number;
};

export const FOTO_PRINCIPAL: Required<OpcoesFoto> = {
  lado: 1080,
  alvoBytes: 180 * 1024,
  qualidadeInicial: 0.9,
  qualidadeMinima: 0.6,
};

export const FOTO_MINIATURA: Required<OpcoesFoto> = {
  lado: 400,
  alvoBytes: 40 * 1024,
  qualidadeInicial: 0.82,
  qualidadeMinima: 0.55,
};

/** Formatos que o navegador abre e que fazem sentido num catálogo. */
const ACEITOS = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/bmp"];

export function arquivoEhImagem(arquivo: File): boolean {
  return ACEITOS.includes(arquivo.type) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(arquivo.name);
}

/**
 * Converte a foto para o quadrado do catálogo.
 *
 * Lança quando o arquivo não é imagem ou está corrompido — melhor falhar com
 * mensagem clara do que subir um arquivo que o WhatsApp não vai conseguir ler.
 */
export async function prepararFoto(arquivo: File, opcoes: OpcoesFoto = {}): Promise<FotoPronta> {
  const cfg = { ...FOTO_PRINCIPAL, ...opcoes };
  if (!arquivoEhImagem(arquivo)) {
    throw new Error(`"${arquivo.name}" não é uma imagem que o navegador consiga abrir.`);
  }

  const imagem = await carregarImagem(arquivo);
  const tela = document.createElement("canvas");
  tela.width = cfg.lado;
  tela.height = cfg.lado;

  const ctx = tela.getContext("2d");
  if (!ctx) throw new Error("O navegador não permitiu processar a imagem.");

  // fundo branco: a margem do `contain` precisa somar com a foto do produto
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, cfg.lado, cfg.lado);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const { x, y, largura, altura } = encaixar(imagem.width, imagem.height, cfg.lado);
  ctx.drawImage(imagem, x, y, largura, altura);
  if ("close" in imagem && typeof imagem.close === "function") imagem.close();

  const { blob, qualidade, tipo } = await comprimirAteCaber(tela, cfg);
  return { blob, largura: cfg.lado, altura: cfg.lado, bytes: blob.size, qualidade, tipo };
}

/**
 * Calcula onde a foto entra no quadrado, mantendo a proporção.
 * Imagem menor que o quadrado NÃO é ampliada: esticar 300px para 1080
 * só deixa a joia borrada; melhor centralizar no tamanho real.
 */
export function encaixar(
  larguraOriginal: number,
  alturaOriginal: number,
  lado: number,
): { x: number; y: number; largura: number; altura: number } {
  const escala = Math.min(lado / larguraOriginal, lado / alturaOriginal, 1);
  const largura = Math.round(larguraOriginal * escala);
  const altura = Math.round(alturaOriginal * escala);
  return {
    x: Math.round((lado - largura) / 2),
    y: Math.round((lado - altura) / 2),
    largura,
    altura,
  };
}

/**
 * Baixa a qualidade por degraus até o arquivo caber no alvo.
 *
 * Parar na qualidade mínima é proposital: abaixo disso a joia ganha aquele
 * borrão em volta do metal, e aí o problema deixa de ser o peso.
 */
async function comprimirAteCaber(
  tela: HTMLCanvasElement,
  cfg: Required<OpcoesFoto>,
): Promise<{ blob: Blob; qualidade: number; tipo: string }> {
  const tipo = (await suportaWebp()) ? "image/webp" : "image/jpeg";
  let qualidade = cfg.qualidadeInicial;
  let blob = await paraBlob(tela, tipo, qualidade);

  while (blob.size > cfg.alvoBytes && qualidade > cfg.qualidadeMinima) {
    qualidade = Math.max(cfg.qualidadeMinima, Number((qualidade - 0.08).toFixed(2)));
    blob = await paraBlob(tela, tipo, qualidade);
  }

  return { blob, qualidade, tipo };
}

function paraBlob(tela: HTMLCanvasElement, tipo: string, qualidade: number): Promise<Blob> {
  return new Promise((resolver, rejeitar) => {
    tela.toBlob(
      (blob) => (blob ? resolver(blob) : rejeitar(new Error("Falha ao converter a imagem."))),
      tipo,
      qualidade,
    );
  });
}

let webpSuportado: boolean | null = null;
/** Safari antigo não escreve WebP; nesse caso caímos para JPEG. */
async function suportaWebp(): Promise<boolean> {
  if (webpSuportado !== null) return webpSuportado;
  const tela = document.createElement("canvas");
  tela.width = 1;
  tela.height = 1;
  webpSuportado = tela.toDataURL("image/webp").startsWith("data:image/webp");
  return webpSuportado;
}

async function carregarImagem(arquivo: File): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap respeita a orientação EXIF: sem isso, foto tirada de
  // lado no celular sobe deitada
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    } catch {
      /* formato que o bitmap não abre: tenta pelo <img> abaixo */
    }
  }
  return new Promise((resolver, rejeitar) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolver(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rejeitar(new Error(`Não foi possível abrir "${arquivo.name}".`)); };
    img.src = url;
  });
}

/** "182 KB" — para a tela dizer quanto ficou, sem o usuário fazer conta. */
export function pesoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
