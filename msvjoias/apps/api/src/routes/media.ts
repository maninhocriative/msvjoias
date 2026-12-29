import { jsonResponse } from "../http/cors";
import { extensionForContentType } from "../services/media-storage";
import type { Env } from "../types";

export async function handleMediaUpload(env: Env, request: Request): Promise<Response> {
  const form = await request.formData();
  const file = form.get("file");
  const conversationId = String(form.get("conversation_id") ?? "manual");
  const kind = String(form.get("kind") ?? "attachment");

  if (!(file instanceof File)) return jsonResponse({ error: "file is required" }, { status: 400 });

  const contentType = file.type || "application/octet-stream";
  const extension = extensionForContentType(contentType);
  const safeConversationId = conversationId.replace(/[^a-zA-Z0-9:_-]/g, "_");
  const key = `outbound/${safeConversationId}/${Date.now()}-${crypto.randomUUID()}${extension}`;

  await env.MEDIA_BUCKET.put(key, file.stream(), {
    httpMetadata: { contentType },
    customMetadata: {
      conversationId,
      kind,
      originalName: file.name
    }
  });

  const url = new URL(request.url);
  return jsonResponse({
    key,
    url: `${url.origin}/media/${encodeURIComponent(key)}`,
    contentType,
    name: file.name,
    size: file.size
  });
}

/* Tipos que o navegador executa na nossa origem se forem abertos direto.
 *
 * O cliente escolhe o que manda pelo WhatsApp. Se mandar um .html ou um .svg
 * com <script>, abrir o anexo rodaria o script na origem do worker — a mesma
 * origem da API. Esses tipos saem como download, nunca como página. */
const EXECUTAVEIS = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|application\/xhtml\+xml|text\/javascript|application\/javascript|application\/ecmascript)/i;

/* Imagem que a tela precisa ler em canvas (recorte do avatar, por exemplo). */
const IMAGEM_SEGURA = /^image\/(jpeg|png|gif|webp|avif|bmp)$/i;

export async function handleMediaGet(env: Env, key: string): Promise<Response> {
  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");

  /* O navegador respeita o tipo declarado e não tenta adivinhar outro.
   * Sem isto, um .txt com HTML dentro vira página. */
  headers.set("x-content-type-options", "nosniff");

  /* Se o arquivo escapar como documento, ele não carrega nada nem roda nada. */
  headers.set("content-security-policy", "default-src 'none'; sandbox");

  const tipo = headers.get("content-type") ?? "application/octet-stream";

  if (EXECUTAVEIS.test(tipo)) {
    /* Arquivo do cliente que o navegador executaria: entrega como download,
     * com o tipo trocado, para não abrir em aba nenhuma. */
    /* Só letras, números, ponto, traço e espaço entram no nome. É lista do
     * que passa, não do que barra: nome de arquivo vem do cliente. */
    const nome = (object.customMetadata?.originalName ?? key.split("/").pop() ?? "arquivo")
      .replace(/[^a-zA-Z0-9._ -]/g, "_")
      .slice(0, 120) || "arquivo";
    headers.set("content-type", "application/octet-stream");
    headers.set("content-disposition", `attachment; filename="${nome}"`);
  }

  /* Liberado para leitura de outra origem.
   *
   * A tela roda em pages.dev e as imagens vêm do worker: sem isto, o
   * navegador entrega a foto para uma tag <img> mas recusa lê-la em canvas,
   * o que impede recortar ou redimensionar no lado do cliente. É leitura de
   * arquivo que já é público — não abre nada que não estivesse aberto. */
  if (IMAGEM_SEGURA.test(tipo)) headers.set("access-control-allow-origin", "*");

  return new Response(object.body, { headers });
}
