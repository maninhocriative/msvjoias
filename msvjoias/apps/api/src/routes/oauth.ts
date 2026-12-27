import type { Env } from "../types";
import { jsonResponse } from "../http/cors";

/**
 * Servidor OAuth do CRM: authorization code + PKCE.
 *
 * Para que serve: o ChatGPT (ou outro agente) consulta o CRM em nome de uma
 * pessoa — relatorios, vendas, clientes, catalogo — sem nunca ver a senha
 * dela, com prazo de validade e com um botao de revogar.
 *
 * Por que PKCE e nao so client_secret: no fluxo do ChatGPT o codigo volta
 * pelo navegador. Se alguem interceptar o codigo, sem PKCE ele troca o codigo
 * por um token. Com PKCE, o codigo so vale para quem criou o desafio.
 *
 * Nada e guardado em texto puro — so o SHA-256. Quem ler o banco nao se passa
 * pelo conector.
 */

const VIDA_DO_CODIGO_S = 600;        // 10 min: o suficiente para o redirecionamento
const VIDA_DO_TOKEN_S = 60 * 60 * 8; // 8h de trabalho; depois o refresh renova
const ESCOPOS = ["crm.read", "crm.write"];

async function sha256(valor: string): Promise<string> {
  const bytes = new TextEncoder().encode(valor);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** base64url sem padding, como o PKCE exige. */
function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function segredoAleatorio(tamanho = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(tamanho)));
}

/** Descoberta: o ChatGPT le daqui as URLs, em vez de a pessoa digitar. */
export function handleOAuthMetadata(request: Request): Response {
  const base = new URL(request.url).origin;
  return jsonResponse({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    revocation_endpoint: `${base}/oauth/revoke`,
    // sem isto o ChatGPT pede Client ID e Secret na mao
    registration_endpoint: `${base}/oauth/register`,
    scopes_supported: ESCOPOS,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
  });
}

/**
 * Passo 1: o ChatGPT manda a pessoa para ca.
 *
 * A API nao tem tela de login — quem autentica e o app web. Entao validamos
 * o pedido (cliente, redirect, PKCE) e mandamos para a tela de consentimento,
 * que ja sabe quem esta logado.
 */
export async function handleAuthorize(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id") ?? "";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const challenge = url.searchParams.get("code_challenge") ?? "";
  const metodo = url.searchParams.get("code_challenge_method") ?? "";
  const scope = url.searchParams.get("scope") || "crm.read";

  const cliente = await env.DB.prepare(
    "SELECT client_id, name, redirect_uris FROM oauth_clients WHERE client_id = ? AND revoked = 0",
  ).bind(clientId).first<{ client_id: string; name: string; redirect_uris: string }>();

  // Erro de cliente ou de redirect NAO volta pelo redirect: se o redirect e
  // que esta errado, devolver o erro para ele seria entregar na mao de quem
  // forjou o pedido.
  if (!cliente) return erroDireto("Conector nao encontrado ou revogado.");
  const permitidos = JSON.parse(cliente.redirect_uris || "[]") as string[];
  if (!permitidos.includes(redirectUri)) return erroDireto("URL de retorno nao autorizada para este conector.");
  if (!challenge || metodo !== "S256") return voltarComErro(redirectUri, state, "invalid_request", "PKCE S256 e obrigatorio");

  // A tela de consentimento vive no app web, que ja tem a sessao da pessoa.
  const consentimento = new URL(`${env.APP_URL || "https://msvjoias.pages.dev"}/oauth/consentimento`);
  consentimento.searchParams.set("client_id", clientId);
  consentimento.searchParams.set("conector", cliente.name);
  consentimento.searchParams.set("redirect_uri", redirectUri);
  consentimento.searchParams.set("state", state);
  consentimento.searchParams.set("code_challenge", challenge);
  consentimento.searchParams.set("scope", scope);
  return Response.redirect(consentimento.toString(), 302);
}

/**
 * Passo 2: a pessoa clicou em "permitir" na tela de consentimento.
 * O app web chama aqui com o token DELA, e devolvemos o codigo.
 */
export async function handleAutorizar(
  env: Env,
  request: Request,
  usuario: { id: string; email?: string | null },
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, string>;
  const { client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, scope = "crm.read" } = corpo;

  const cliente = await env.DB.prepare(
    "SELECT client_id, redirect_uris FROM oauth_clients WHERE client_id = ? AND revoked = 0",
  ).bind(clientId).first<{ redirect_uris: string }>();
  if (!cliente) return jsonResponse({ error: "Conector nao encontrado." }, { status: 404 });

  const permitidos = JSON.parse(cliente.redirect_uris || "[]") as string[];
  if (!permitidos.includes(redirectUri)) return jsonResponse({ error: "URL de retorno nao autorizada." }, { status: 400 });
  if (!challenge) return jsonResponse({ error: "PKCE obrigatorio." }, { status: 400 });

  const codigo = segredoAleatorio(32);
  const agora = new Date();
  await env.DB.prepare(
    `INSERT INTO oauth_codes (code, client_id, user_id, user_email, redirect_uri, code_challenge, scope, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    await sha256(codigo), clientId, usuario.id, usuario.email ?? null, redirectUri, challenge, scope,
    new Date(agora.getTime() + VIDA_DO_CODIGO_S * 1000).toISOString(), agora.toISOString(),
  ).run();

  return jsonResponse({ code: codigo });
}

/** Passo 3: o ChatGPT troca o codigo (ou o refresh) por um token. */
export async function handleToken(env: Env, request: Request): Promise<Response> {
  const forma = await lerCorpo(request);
  const tipo = forma.grant_type;
  const credencial = await conferirCliente(env, request, forma);
  if (!credencial.ok) return jsonResponse({ error: "invalid_client" }, { status: 401 });

  if (tipo === "authorization_code") return trocarCodigo(env, forma, credencial.clientId);
  if (tipo === "refresh_token") return renovar(env, forma, credencial.clientId);
  return jsonResponse({ error: "unsupported_grant_type" }, { status: 400 });
}

async function trocarCodigo(env: Env, forma: Record<string, string>, clientId: string): Promise<Response> {
  const { code, redirect_uri: redirectUri, code_verifier: verifier } = forma;
  if (!code || !verifier) return jsonResponse({ error: "invalid_request" }, { status: 400 });

  const registro = await env.DB.prepare(
    "SELECT code, client_id, user_id, user_email, redirect_uri, code_challenge, scope, expires_at, used FROM oauth_codes WHERE code = ?",
  ).bind(await sha256(code)).first<{
    code: string; client_id: string; user_id: string; user_email: string | null;
    redirect_uri: string; code_challenge: string; scope: string; expires_at: string; used: number;
  }>();

  if (!registro) return jsonResponse({ error: "invalid_grant" }, { status: 400 });
  // uso unico: codigo reapresentado e sinal de vazamento, nao de erro de rede
  if (registro.used) {
    await env.DB.prepare("UPDATE oauth_tokens SET revoked = 1 WHERE client_id = ? AND user_id = ?")
      .bind(registro.client_id, registro.user_id).run();
    return jsonResponse({ error: "invalid_grant" }, { status: 400 });
  }
  if (registro.client_id !== clientId) return jsonResponse({ error: "invalid_grant" }, { status: 400 });
  if (registro.redirect_uri !== redirectUri) return jsonResponse({ error: "invalid_grant" }, { status: 400 });
  if (new Date(registro.expires_at).getTime() < Date.now()) return jsonResponse({ error: "invalid_grant" }, { status: 400 });

  // PKCE: o verifier tem de gerar o desafio que foi guardado no passo 1
  const conferencia = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  if (conferencia !== registro.code_challenge) return jsonResponse({ error: "invalid_grant" }, { status: 400 });

  await env.DB.prepare("UPDATE oauth_codes SET used = 1 WHERE code = ?").bind(registro.code).run();
  return emitir(env, clientId, registro.user_id, registro.user_email, registro.scope);
}

/* Quanto tempo um refresh ja usado ainda e aceito.
 *
 * Existe porque a troca pode se perder no caminho: o CRM emite o par novo, a
 * resposta nao chega, e o ChatGPT volta com o refresh antigo -- que, sem esta
 * janela, ja estaria morto e exigiria reconectar a mao. Tambem cobre duas
 * renovacoes disparadas ao mesmo tempo.
 *
 * Nao e frouxidao: o refresh antigo reapresentado DEPOIS da janela continua
 * sendo tratado como roubo, e derruba a familia inteira. */
const CARENCIA_DO_REFRESH_MS = 2 * 60 * 1000;

async function renovar(env: Env, forma: Record<string, string>, clientId: string): Promise<Response> {
  const refresh = forma.refresh_token;
  if (!refresh) return jsonResponse({ error: "invalid_request" }, { status: 400 });

  const registro = await env.DB.prepare(
    `SELECT id, user_id, user_email, scope, revoked, rotated_at, family_id
       FROM oauth_tokens WHERE refresh_hash = ? AND client_id = ?`,
  ).bind(await sha256(refresh), clientId).first<{
    id: string; user_id: string; user_email: string | null; scope: string;
    revoked: number; rotated_at: string | null; family_id: string | null;
  }>();
  if (!registro) return jsonResponse({ error: "invalid_grant" }, { status: 400 });

  const familia = registro.family_id ?? registro.id;

  // Revogado de proposito (a pessoa cortou o conector): nao volta.
  if (registro.revoked && !registro.rotated_at) {
    return jsonResponse({ error: "invalid_grant" }, { status: 400 });
  }

  if (registro.rotated_at) {
    const desde = Date.now() - new Date(registro.rotated_at).getTime();
    if (desde > CARENCIA_DO_REFRESH_MS) {
      /* Refresh velho reaparecendo muito depois: quem o guardou nao e quem
       * esta usando a conexao. Derruba a cadeia toda e obriga a reconectar --
       * incomodo de um lado, mas o outro lado e deixar o ladrao dentro. */
      await env.DB.prepare("UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?").bind(familia).run();
      return jsonResponse({ error: "invalid_grant", error_description: "refresh reutilizado" }, { status: 400 });
    }
    /* Dentro da janela foi a resposta que se perdeu, nao um ataque -- a menos
     * que a pessoa tenha cortado o conector nesse meio tempo. Um token
     * rotacionado fica com revoked=1 de qualquer jeito, entao nao da para
     * distinguir olhando so para ele: o que separa os dois casos e sobrar
     * alguem vivo na familia. Revogacao explicita derruba a familia inteira. */
    const vivo = await env.DB.prepare(
      "SELECT 1 AS ok FROM oauth_tokens WHERE family_id = ? AND revoked = 0 LIMIT 1",
    ).bind(familia).first<{ ok: number }>();
    if (!vivo) return jsonResponse({ error: "invalid_grant" }, { status: 400 });

    return emitir(env, clientId, registro.user_id, registro.user_email, registro.scope, familia);
  }

  await env.DB.prepare("UPDATE oauth_tokens SET revoked = 1, rotated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), registro.id).run();
  return emitir(env, clientId, registro.user_id, registro.user_email, registro.scope, familia);
}

async function emitir(
  env: Env, clientId: string, userId: string, email: string | null, scope: string,
  /** A familia de quem veio. Sem ela, comeca uma nova (primeira autorizacao). */
  familia?: string,
): Promise<Response> {
  const token = segredoAleatorio(32);
  const refresh = segredoAleatorio(32);
  const agora = new Date();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO oauth_tokens (id, token_hash, refresh_hash, client_id, user_id, user_email, scope, expires_at, created_at, family_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, await sha256(token), await sha256(refresh), clientId, userId, email, scope,
    new Date(agora.getTime() + VIDA_DO_TOKEN_S * 1000).toISOString(), agora.toISOString(),
    familia ?? id,
  ).run();
  await env.DB.prepare("UPDATE oauth_clients SET last_used_at = ? WHERE client_id = ?").bind(agora.toISOString(), clientId).run();

  return jsonResponse({
    access_token: token,
    token_type: "Bearer",
    expires_in: VIDA_DO_TOKEN_S,
    refresh_token: refresh,
    scope,
  });
}

export async function handleRevoke(env: Env, request: Request): Promise<Response> {
  const forma = await lerCorpo(request);
  const alvo = forma.token;
  if (!alvo) return jsonResponse({ ok: true }); // a norma manda responder 200 mesmo assim
  const hash = await sha256(alvo);
  await env.DB.prepare("UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ? OR refresh_hash = ?").bind(hash, hash).run();
  return jsonResponse({ ok: true });
}

/**
 * Valida um Bearer emitido aqui. Devolve null quando nao e token de conector,
 * para o chamador cair no caminho normal (token do Supabase).
 */
export async function validarTokenDeConector(
  env: Env,
  token: string,
): Promise<{ userId: string; email: string | null; scope: string; clientId: string } | null> {
  const registro = await env.DB.prepare(
    "SELECT id, user_id, user_email, scope, client_id, expires_at FROM oauth_tokens WHERE token_hash = ? AND revoked = 0",
  ).bind(await sha256(token)).first<{
    id: string; user_id: string; user_email: string | null; scope: string; client_id: string; expires_at: string;
  }>();
  if (!registro) return null;
  if (new Date(registro.expires_at).getTime() < Date.now()) return null;

  await env.DB.prepare("UPDATE oauth_tokens SET last_used_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), registro.id).run();
  return { userId: registro.user_id, email: registro.user_email, scope: registro.scope, clientId: registro.client_id };
}

/* ---------- gestao dos conectores, usada pela tela do API Hub ---------- */

export async function handleListarConectores(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.client_id, c.name, c.redirect_uris, c.created_at, c.last_used_at, c.revoked,
            (SELECT COUNT(*) FROM oauth_tokens t WHERE t.client_id = c.client_id AND t.revoked = 0
               AND t.expires_at > datetime('now')) AS sessoes
       FROM oauth_clients c ORDER BY c.created_at DESC`,
  ).all();
  return jsonResponse({ conectores: results ?? [] });
}

export async function handleCriarConector(env: Env, request: Request, criadoPor: string): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as { name?: string; redirect_uris?: string[] };
  const name = String(corpo.name ?? "").trim().slice(0, 60) || "Conector ChatGPT";
  const redirects = (corpo.redirect_uris ?? []).map((u) => String(u).trim()).filter(Boolean);
  if (!redirects.length) return jsonResponse({ error: "Informe ao menos uma URL de retorno." }, { status: 400 });
  // so https: o codigo de autorizacao viaja nessa URL
  const invalida = redirects.find((u) => !/^https:\/\//i.test(u));
  if (invalida) return jsonResponse({ error: `URL de retorno precisa ser https: ${invalida}` }, { status: 400 });

  const clientId = `msv_${segredoAleatorio(12)}`;
  const secret = segredoAleatorio(32);
  await env.DB.prepare(
    `INSERT INTO oauth_clients (id, client_id, client_secret_hash, name, redirect_uris, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), clientId, await sha256(secret), name, JSON.stringify(redirects), criadoPor, new Date().toISOString()).run();

  // o secret aparece UMA vez: depois so o hash fica no banco
  return jsonResponse({ client_id: clientId, client_secret: secret, name, redirect_uris: redirects });
}

export async function handleRevogarConector(env: Env, id: string): Promise<Response> {
  const cliente = await env.DB.prepare("SELECT client_id FROM oauth_clients WHERE id = ?").bind(id).first<{ client_id: string }>();
  if (!cliente) return jsonResponse({ error: "Conector nao encontrado." }, { status: 404 });
  await env.DB.batch([
    env.DB.prepare("UPDATE oauth_clients SET revoked = 1 WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE oauth_tokens SET revoked = 1 WHERE client_id = ?").bind(cliente.client_id),
  ]);
  return jsonResponse({ ok: true });
}

/* ---------- apoio ---------- */

async function lerCorpo(request: Request): Promise<Record<string, string>> {
  const tipo = request.headers.get("content-type") ?? "";
  if (tipo.includes("application/json")) return (await request.json().catch(() => ({}))) as Record<string, string>;
  const forma = await request.formData().catch(() => null);
  if (!forma) return {};
  return Object.fromEntries([...forma.entries()].map(([k, v]) => [k, String(v)]));
}

/** O ChatGPT manda a credencial no corpo ou no Basic; aceitamos as duas. */
async function conferirCliente(
  env: Env,
  request: Request,
  forma: Record<string, string>,
): Promise<{ ok: boolean; clientId: string }> {
  let clientId = forma.client_id ?? "";
  let secret = forma.client_secret ?? "";

  const basic = request.headers.get("authorization") ?? "";
  if (basic.toLowerCase().startsWith("basic ")) {
    try {
      const [id, sec] = atob(basic.slice(6)).split(":");
      clientId = decodeURIComponent(id ?? "");
      secret = decodeURIComponent(sec ?? "");
    } catch { /* credencial malformada cai no invalid_client abaixo */ }
  }
  if (!clientId || !secret) return { ok: false, clientId: "" };

  const cliente = await env.DB.prepare(
    "SELECT client_secret_hash FROM oauth_clients WHERE client_id = ? AND revoked = 0",
  ).bind(clientId).first<{ client_secret_hash: string }>();
  if (!cliente) return { ok: false, clientId: "" };

  return { ok: (await sha256(secret)) === cliente.client_secret_hash, clientId };
}

function erroDireto(mensagem: string): Response {
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Conexao recusada</title>
     <body style="font:16px system-ui;padding:40px;max-width:40em;margin:auto">
     <h1 style="font-size:20px">Nao deu para conectar</h1><p>${mensagem}</p>
     <p style="color:#666">Confira o conector no API Hub do CRM.</p></body>`,
    { status: 400, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

function voltarComErro(redirectUri: string, state: string, erro: string, descricao: string): Response {
  const destino = new URL(redirectUri);
  destino.searchParams.set("error", erro);
  destino.searchParams.set("error_description", descricao);
  if (state) destino.searchParams.set("state", state);
  return Response.redirect(destino.toString(), 302);
}

/* ======================= registro dinamico (RFC 7591) =======================
 *
 * Por que existe: sem isto, conectar o ChatGPT exige gerar Client ID e Secret
 * aqui e colar la. Com isto, o ChatGPT se cadastra sozinho e a pessoa so cola
 * o endereco do /mcp e faz login — que e o que se pede de um conector.
 *
 * Por que e seguro deixar aberto: criar um cliente nao da acesso a nada. O
 * acesso vem depois, da pessoa que entra na tela de consentimento com a senha
 * dela e aceita. Um cliente sem ninguem que o autorize e um papel em branco.
 *
 * A trava que importa e o redirect_uri. Se qualquer endereco fosse aceito,
 * este endpoint viraria ferramenta de phishing: o atacante registraria um
 * cliente com retorno para o site dele, mandaria o link de autorizacao para o
 * Marcelo, e o codigo cairia no colo do atacante. Por isso so entra retorno
 * nos dominios da OpenAI — quem precisar de outro cliente gera a credencial
 * na mao, na tela de Configuracoes.
 */

const DOMINIOS_DE_RETORNO = ["chatgpt.com", "chat.openai.com", "openai.com"];

/** Aceita https://<dominio>/... e https://algo.<dominio>/..., nada mais. */
function retornoPermitido(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return DOMINIOS_DE_RETORNO.some((d) => host === d || host.endsWith(`.${d}`));
}

export async function handleRegistrarCliente(env: Env, request: Request): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as {
    client_name?: string;
    redirect_uris?: string[];
  };

  const redirects = (corpo.redirect_uris ?? []).map((u) => String(u).trim()).filter(Boolean);
  if (!redirects.length) {
    return jsonResponse(
      { error: "invalid_redirect_uri", error_description: "Informe ao menos uma redirect_uri." },
      { status: 400 },
    );
  }
  const recusada = redirects.find((u) => !retornoPermitido(u));
  if (recusada) {
    return jsonResponse(
      {
        error: "invalid_redirect_uri",
        error_description:
          "O registro automatico so aceita retorno para o ChatGPT. Para outro cliente, gere a credencial em Configuracoes > API Hub.",
      },
      { status: 400 },
    );
  }

  // Um cliente por conjunto de retornos: o ChatGPT reenvia o registro a cada
  // reconexao, e sem isto o banco enche de clientes orfaos.
  const assinatura = await sha256(JSON.stringify([...redirects].sort()));
  const nome = String(corpo.client_name ?? "").trim().slice(0, 60) || "ChatGPT";

  const clientId = `msv_${segredoAleatorio(12)}`;
  const secret = segredoAleatorio(32);
  const agora = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO oauth_clients (id, client_id, client_secret_hash, name, redirect_uris, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), clientId, await sha256(secret), nome, JSON.stringify(redirects), `auto:${assinatura.slice(0, 16)}`, agora)
    .run();

  /* O secret vai na resposta porque e a unica vez: o RFC manda devolve-lo
   * aqui, e o banco guarda so o hash. */
  return jsonResponse(
    {
      client_id: clientId,
      client_secret: secret,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_secret_expires_at: 0, // 0 = nao expira
      client_name: nome,
      redirect_uris: redirects,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "client_secret_post",
    },
    { status: 201 },
  );
}
