import { downloadContentFromMessage, type MediaType, type WAMessage } from "@whiskeysockets/baileys";
import { config } from "./config.js";

/**
 * Anexos: baixar do WhatsApp e guardar no CRM.
 *
 * Por que baixar logo, e não só guardar o endereço: **o WhatsApp apaga o
 * arquivo do servidor dele em algumas semanas.** Guardar a URL é guardar um
 * link que vai morrer — e aí a foto que o cliente mandou some do histórico,
 * justamente quando alguém precisa conferir o que foi combinado.
 *
 * O arquivo vai cru no corpo da requisição; os dados dele vão no cabeçalho.
 * Base64 inflaria 33% um vídeo de 15 MB sem necessidade.
 */

const NO_WHATSAPP: Record<string, MediaType> = {
  image: "image",
  video: "video",
  audio: "audio",
  ptt: "audio",
  sticker: "sticker",
  document: "document",
};

/** Acima disso não vale a pena: o Worker tem limite de corpo e o R2, custo. */
const LIMITE_BYTES = 16 * 1024 * 1024;

export type Anexo = { tipo: string; mime: string; nome: string | null; bytes: number };

/** Devolve o conteúdo do anexo, ou null quando não há o que baixar. */
export async function baixarAnexo(m: WAMessage, tipo: string): Promise<Buffer | null> {
  const conteudo = m.message;
  const emWhatsApp = NO_WHATSAPP[tipo];
  if (!conteudo || !emWhatsApp) return null;

  const parte =
    conteudo.imageMessage ?? conteudo.videoMessage ?? conteudo.audioMessage ??
    conteudo.stickerMessage ?? conteudo.documentMessage;
  if (!parte) return null;

  const declarado = Number((parte as { fileLength?: number | Long }).fileLength ?? 0);
  if (declarado > LIMITE_BYTES) {
    console.warn(`[midia] ${tipo} de ${Math.round(declarado / 1024 / 1024)} MB passa do limite; não baixado`);
    return null;
  }

  try {
    const fluxo = await downloadContentFromMessage(parte as never, emWhatsApp);
    const pedacos: Buffer[] = [];
    let total = 0;
    for await (const pedaco of fluxo) {
      total += pedaco.length;
      // o tamanho declarado pode mentir; o corte de verdade é no que chega
      if (total > LIMITE_BYTES) {
        console.warn(`[midia] ${tipo} passou de ${LIMITE_BYTES} bytes durante o download; descartado`);
        return null;
      }
      pedacos.push(pedaco as Buffer);
    }
    return Buffer.concat(pedacos);
  } catch (erro) {
    // anexo já apagado do servidor do WhatsApp, ou chave inválida
    console.warn(`[midia] não consegui baixar ${tipo}:`, String(erro).slice(0, 120));
    return null;
  }
}

/** Entrega o arquivo ao CRM, que o guarda no R2. Devolve a chave guardada. */
export async function guardarNoCrm(
  externalId: string,
  anexo: Anexo,
  conteudo: Buffer,
): Promise<string | null> {
  try {
    const resposta = await fetch(`${config.crmUrl}/whatsapp/midia`, {
      method: "POST",
      headers: {
        "content-type": anexo.mime || "application/octet-stream",
        authorization: `Bearer ${config.crmToken}`,
        // os dados vão no cabeçalho para o corpo ficar só com o arquivo
        "x-mensagem-id": externalId,
        "x-tipo": anexo.tipo,
        "x-nome": encodeURIComponent(anexo.nome ?? ""),
      },
      body: new Uint8Array(conteudo),
      signal: AbortSignal.timeout(60_000),
    });
    if (!resposta.ok) {
      console.error(`[midia] CRM recusou o anexo: HTTP ${resposta.status}`);
      return null;
    }
    const corpo = (await resposta.json()) as { chave?: string };
    return corpo.chave ?? null;
  } catch (erro) {
    console.error("[midia] falha ao guardar:", String(erro).slice(0, 120));
    return null;
  }
}
