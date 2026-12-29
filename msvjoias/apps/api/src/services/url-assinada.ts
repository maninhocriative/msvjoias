/**
 * Endereços de arquivo que expiram.
 *
 * O `/media/:key` era aberto: quem tivesse a URL abria a mídia de qualquer
 * conversa, sem login. A chave é um UUID, difícil de adivinhar — mas URL
 * vaza por histórico de navegador, por print, por link copiado num grupo, e
 * uma vez vazada valia para sempre.
 *
 * Login puro não resolve, porque a tag `<img>` não manda cabeçalho de
 * autenticação: é por isso que o endereço era público. A assinatura na URL
 * resolve os dois lados — o navegador carrega direto, e o endereço morre
 * sozinho depois do prazo.
 */

/** Quanto tempo um endereço vale. Uma hora cobre uma sessão de atendimento. */
const VALIDADE_PADRAO_S = 60 * 60;

/** Em hex, para caber na URL sem escape. */
function paraHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function assinar(segredo: string, texto: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return paraHex(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto)));
}

/**
 * Compara sem deixar o tempo entregar a assinatura.
 *
 * `===` para no primeiro caractere diferente; medindo quanto demora, dá para
 * descobrir a assinatura certa caractere a caractere.
 */
function igualSemVazar(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i += 1) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

/** O endereço assinado de um arquivo. */
export async function urlDeMidia(
  segredo: string, base: string, key: string, validadeS = VALIDADE_PADRAO_S,
): Promise<string> {
  const caminho = key.split("/").map(encodeURIComponent).join("/");
  const expira = Math.floor(Date.now() / 1000) + validadeS;
  /* A chave entra na assinatura: sem isso, uma assinatura válida para um
   * arquivo valeria para qualquer outro. */
  const sig = await assinar(segredo, `${key}:${expira}`);
  return `${base.replace(/\/+$/, "")}/media/${caminho}?e=${expira}&s=${sig}`;
}

export type Confere = { ok: true } | { ok: false; motivo: "sem-assinatura" | "vencido" | "invalido" };

/** A assinatura confere, e ainda está no prazo? */
export async function conferirAssinatura(
  segredo: string, key: string, expira: string | null, sig: string | null,
): Promise<Confere> {
  if (!expira || !sig) return { ok: false, motivo: "sem-assinatura" };

  const quando = Number(expira);
  if (!Number.isFinite(quando)) return { ok: false, motivo: "invalido" };

  /* O prazo é conferido ANTES da assinatura de propósito: uma assinatura
   * vencida é inválida mesmo sendo autêntica, e dizer "vencido" em vez de
   * "inválido" é o que permite a tela pedir outro endereço em vez de
   * mostrar erro de permissão para quem tem permissão. */
  if (quando < Math.floor(Date.now() / 1000)) return { ok: false, motivo: "vencido" };

  const esperada = await assinar(segredo, `${key}:${quando}`);
  return igualSemVazar(esperada, sig) ? { ok: true } : { ok: false, motivo: "invalido" };
}
