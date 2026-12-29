/**
 * O GitHub avisa aqui quando alguém envia código.
 *
 * Caminho mais curto que existe para publicar o gateway: o GitHub chama esta
 * rota no instante do push, ela confere que o gateway mudou e manda publicar.
 * Sem app instalada, sem OAuth — basta um webhook, que quem tem admin no
 * repositório cria pela tela do GitHub em um minuto.
 *
 * O cron de 5 minutos continua existindo como rede: se o webhook falhar ou
 * nunca for criado, ele percebe do mesmo jeito, só que mais devagar.
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { decifrar } from "../services/secret-crypto";

/** O que, mudando, justifica reiniciar o gateway. */
const CAMINHO_DO_GATEWAY = "msvjoias/services/whatsapp-gateway";
const RAMO = "refs/heads/main";

/**
 * Compara duas assinaturas sem deixar o tempo entregar o segredo.
 *
 * `===` para em cima do primeiro caractere diferente. Medindo quanto demora,
 * dá para descobrir o segredo caractere a caractere.
 */
function igualSemVazar(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i += 1) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

/** A assinatura que o GitHub manda em `x-hub-signature-256`. */
async function assinaturaConfere(segredo: string, corpo: string, cabecalho: string): Promise<boolean> {
  if (!cabecalho.startsWith("sha256=")) return false;

  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const assinado = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo));
  const esperado = `sha256=${[...new Uint8Array(assinado)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;

  return igualSemVazar(esperado, cabecalho);
}

/** O segredo combinado com o GitHub, guardado no card. */
async function segredoDoWebhook(env: Env): Promise<string | null> {
  const masterKey = (env as any).SECRETS_MASTER_KEY as string | undefined;
  if (!masterKey) return null;
  try {
    const linha = await env.DB.prepare(
      `SELECT value_encrypted FROM integration_secrets
        WHERE provider = 'github' AND field_key = 'GITHUB_WEBHOOK_SECRET'`,
    ).first<{ value_encrypted: string | null }>();
    if (!linha?.value_encrypted) return null;
    return (await decifrar(masterKey, linha.value_encrypted)).trim() || null;
  } catch {
    return null;
  }
}

export async function handleWebhookGitHub(
  env: Env,
  request: Request,
  publicar: (commit: string) => Promise<void>,
): Promise<Response> {
  const segredo = await segredoDoWebhook(env);
  /* Sem segredo cadastrado a porta fica fechada. Falta de configuração não
   * pode virar porta aberta: qualquer um poderia mandar o gateway reiniciar. */
  if (!segredo) {
    console.warn("[webhook-github] chegou aviso, mas não há segredo cadastrado no card");
    return jsonResponse({ error: "webhook do GitHub não configurado" }, { status: 503 });
  }

  const corpo = await request.text();
  const assinatura = request.headers.get("x-hub-signature-256") ?? "";
  if (!(await assinaturaConfere(segredo, corpo, assinatura))) {
    console.warn("[webhook-github] assinatura não confere; recusado");
    return jsonResponse({ error: "assinatura inválida" }, { status: 401 });
  }

  const evento = request.headers.get("x-github-event") ?? "";
  /* O GitHub manda um "ping" ao criar o webhook, para provar que chega. */
  if (evento === "ping") {
    console.log("[webhook-github] ping do GitHub: a ligação está de pé");
    return jsonResponse({ ok: true, pong: true });
  }
  if (evento !== "push") return jsonResponse({ ok: true, ignorado: evento });

  let dados: { ref?: string; after?: string; commits?: Array<{ added?: string[]; removed?: string[]; modified?: string[] }> };
  try {
    dados = JSON.parse(corpo);
  } catch {
    return jsonResponse({ error: "corpo inválido" }, { status: 400 });
  }

  if (dados.ref !== RAMO) {
    console.log(`[webhook-github] push em ${dados.ref}; só publico de ${RAMO}`);
    return jsonResponse({ ok: true, motivo: `ramo ${dados.ref}` });
  }

  /* O filtro de caminho não é detalhe: este é um monorepo, e a maioria dos
   * envios não toca o gateway. Publicar a cada push reiniciaria o gateway —
   * e derrubaria o WhatsApp junto — quase sempre à toa. */
  const mexidos = (dados.commits ?? []).flatMap((c) => [
    ...(c.added ?? []), ...(c.removed ?? []), ...(c.modified ?? []),
  ]);
  const tocaOGateway = mexidos.some((a) => a.startsWith(CAMINHO_DO_GATEWAY));

  if (!tocaOGateway) {
    /* O caso comum, e por isso vale registrar: a maioria dos envios é assim,
     * e cada publicação evitada é uma queda do WhatsApp que não aconteceu. */
    console.log(`[webhook-github] push com ${mexidos.length} arquivo(s), nenhum do gateway; não publico`);
    return jsonResponse({ ok: true, motivo: "nenhum arquivo do gateway mudou" });
  }

  const commit = dados.after;
  if (!commit) return jsonResponse({ ok: true, motivo: "push sem commit" });

  console.log(`[webhook-github] o gateway mudou em ${commit.slice(0, 7)}; mandando publicar`);
  await publicar(commit);
  return jsonResponse({ ok: true, publicando: commit.slice(0, 7) });
}
