/**
 * API Hub: cadastro dos segredos das integracoes.
 *
 * Fluxo de um card:
 *   1. o usuario preenche os campos  -> PUT /integrations/:provider
 *   2. o valor e cifrado e gravado no D1
 *   3. "Publicar no servidor"        -> POST /integrations/:provider/push
 *      grava os campos marcados como workerSecret como secret do Worker,
 *      que e o que faz o valor passar a valer no servidor da Cloudflare
 *   4. "Testar conexao"              -> POST /integrations/:provider/test
 *
 * O olhinho (ver o valor) e so para master_admin e fica registrado na auditoria.
 */
import { INTEGRACOES, acharIntegracao, validarCampo } from "@msvjoias/shared";
import { jsonResponse } from "../http/cors";
import { cifrar, decifrar, dica } from "../services/secret-crypto";
import type { AuthPrincipal } from "../middleware/auth";
import type { Env } from "../types";

const WORKER_NAME = "msvjoias-api";

function agora() {
  return new Date().toISOString();
}

async function auditar(
  env: Env, provider: string, fieldKey: string | null,
  action: string, p: AuthPrincipal, detail?: string,
) {
  await env.DB.prepare(
    `INSERT INTO integration_audit (id, provider, field_key, action, actor_id, actor_email, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), provider, fieldKey, action, p.id, p.email ?? null, detail ?? null, agora()).run();
}

function exigirChaveMestra(env: Env): string | null {
  const k = (env as any).SECRETS_MASTER_KEY as string | undefined;
  return k && k.length >= 16 ? k : null;
}

/** GET /integrations — todos os cards, com valores mascarados. */
export async function handleIntegrations(env: Env): Promise<Response> {
  const [secrets, status, conectores] = await Promise.all([
    env.DB.prepare("SELECT provider, field_key, value_hint, value_length, updated_at, updated_by FROM integration_secrets").all<any>(),
    env.DB.prepare("SELECT * FROM integration_status").all<any>(),
    /* O card do ChatGPT nao tem campo para preencher: quem diz se ele esta
     * conectado e haver alguem autorizado de verdade. */
    env.DB.prepare(
      `SELECT COUNT(*) AS vivos FROM oauth_tokens
        WHERE revoked = 0 AND expires_at > ?`,
    ).bind(agora()).first<{ vivos: number }>(),
  ]);
  const temConector = Number(conectores?.vivos ?? 0) > 0;

  const porProvider = new Map<string, any[]>();
  for (const s of secrets.results ?? []) {
    if (!porProvider.has(s.provider)) porProvider.set(s.provider, []);
    porProvider.get(s.provider)!.push(s);
  }
  const statusPor = new Map((status.results ?? []).map((s: any) => [s.provider, s]));

  const cards = INTEGRACOES.map((integ) => {
    const salvos = porProvider.get(integ.provider) ?? [];
    const st = statusPor.get(integ.provider);
    const campos = integ.fields.map((f) => {
      const salvo = salvos.find((s) => s.field_key === f.key);
      return {
        ...f,
        preenchido: Boolean(salvo?.value_length),
        hint: salvo?.value_hint ?? null,
        length: salvo?.value_length ?? null,
        updatedAt: salvo?.updated_at ?? null,
      };
    });
    /* Cuidado: `every` sobre lista vazia da true. Um card sem campos diria
     * "Configurado" sem ninguem ter conectado nada — mentira na tela. */
    const obrigatoriosOk = integ.connection === "oauth-gpt"
      ? temConector
      : campos.filter((c) => c.required).every((c) => c.preenchido);
    return {
      provider: integ.provider,
      label: integ.label,
      description: integ.description,
      group: integ.group,
      docsUrl: integ.docsUrl,
      testable: integ.testable,
      connection: integ.connection ?? null,
      campos,
      configurado: obrigatoriosOk,
      enabled: Boolean(st?.enabled),
      /* Só conta como teste se um teste aconteceu.
       *
       * A linha de status nasce ao salvar o card, com last_check_* vazio, e
       * `Boolean(null)` é false — então "nunca testado" virava "testou e
       * reprovou", e o card do Render apareceu "Com erro" estando correto.
       * Ausência de resposta não é resposta negativa. */
      ultimoTeste: st?.last_check_at
        ? { em: st.last_check_at, ok: Boolean(st.last_check_ok), mensagem: st.last_check_message }
        : null,
      ultimaPublicacao: st ? { em: st.last_push_at, ok: Boolean(st.last_push_ok), mensagem: st.last_push_message } : null,
    };
  });

  return jsonResponse({ integracoes: cards, chaveMestraConfigurada: Boolean(exigirChaveMestra(env)) });
}

/** PUT /integrations/:provider — grava os campos do card (cifrados). */
export async function handleSaveIntegration(
  env: Env, provider: string, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  const integ = acharIntegracao(provider);
  if (!integ) return jsonResponse({ error: "Integração desconhecida" }, { status: 404 });

  const masterKey = exigirChaveMestra(env);
  if (!masterKey) {
    return jsonResponse({
      error: "SECRETS_MASTER_KEY não configurada no Worker. Rode: npx wrangler secret put SECRETS_MASTER_KEY",
    }, { status: 503 });
  }

  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }
  const valores: Record<string, string> = corpo?.valores ?? {};

  // valida tudo antes de gravar qualquer coisa
  const erros: Record<string, string> = {};
  for (const campo of integ.fields) {
    const bruto = valores[campo.key];
    if (bruto === undefined) continue;        // campo nao enviado = nao mexer
    const erro = validarCampo(campo, String(bruto));
    if (erro) erros[campo.key] = erro;
  }
  if (Object.keys(erros).length) return jsonResponse({ error: "Campos inválidos", erros }, { status: 422 });

  const statements = [];
  const tocados: string[] = [];
  for (const campo of integ.fields) {
    const bruto = valores[campo.key];
    if (bruto === undefined) continue;
    const valor = String(bruto).trim();

    if (!valor) {
      statements.push(env.DB.prepare("DELETE FROM integration_secrets WHERE provider = ? AND field_key = ?").bind(provider, campo.key));
      tocados.push(`${campo.key}=limpo`);
      continue;
    }

    const cifrado = await cifrar(masterKey, valor);
    statements.push(env.DB.prepare(
      `INSERT INTO integration_secrets (id, provider, field_key, value_encrypted, value_hint, value_length, updated_by, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider, field_key) DO UPDATE SET
         value_encrypted = excluded.value_encrypted,
         value_hint = excluded.value_hint,
         value_length = excluded.value_length,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    ).bind(crypto.randomUUID(), provider, campo.key, cifrado, dica(valor), valor.length, principal.id, agora(), agora()));
    tocados.push(campo.key);
  }

  if (!statements.length) return jsonResponse({ error: "Nenhum campo enviado" }, { status: 400 });

  statements.push(env.DB.prepare(
    `INSERT INTO integration_status (provider, enabled, created_at, updated_at)
     VALUES (?, 0, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET updated_at = excluded.updated_at`,
  ).bind(provider, agora(), agora()));

  await env.DB.batch(statements);
  await auditar(env, provider, null, "save", principal, tocados.join(", "));

  return jsonResponse({ ok: true, provider, camposAtualizados: tocados });
}

/** GET /integrations/:provider/reveal — o olhinho. Só master_admin. */
export async function handleRevealIntegration(
  env: Env, provider: string, principal: AuthPrincipal,
): Promise<Response> {
  if (principal.role !== "master_admin") {
    return jsonResponse({ error: "Apenas o administrador master pode ver os valores" }, { status: 403 });
  }
  const masterKey = exigirChaveMestra(env);
  if (!masterKey) return jsonResponse({ error: "SECRETS_MASTER_KEY não configurada" }, { status: 503 });

  const integ = acharIntegracao(provider);
  if (!integ) return jsonResponse({ error: "Integração desconhecida" }, { status: 404 });

  const r = await env.DB.prepare(
    "SELECT field_key, value_encrypted FROM integration_secrets WHERE provider = ?",
  ).bind(provider).all<any>();

  const valores: Record<string, string> = {};
  for (const linha of r.results ?? []) {
    if (!linha.value_encrypted) continue;
    try {
      valores[linha.field_key] = await decifrar(masterKey, linha.value_encrypted);
    } catch {
      valores[linha.field_key] = "";
    }
  }

  await auditar(env, provider, null, "reveal", principal, `campos: ${Object.keys(valores).join(", ")}`);
  return jsonResponse({ provider, valores });
}

/**
 * POST /integrations/:provider/push — publica os segredos no Worker.
 * E isto que faz o valor passar a valer no servidor da Cloudflare.
 */
export async function handlePushIntegration(
  env: Env, provider: string, principal: AuthPrincipal,
): Promise<Response> {
  if (principal.role !== "master_admin") {
    return jsonResponse({ error: "Apenas o administrador master pode publicar no servidor" }, { status: 403 });
  }
  const masterKey = exigirChaveMestra(env);
  if (!masterKey) return jsonResponse({ error: "SECRETS_MASTER_KEY não configurada" }, { status: 503 });

  const integ = acharIntegracao(provider);
  if (!integ) return jsonResponse({ error: "Integração desconhecida" }, { status: 404 });

  // o token e a conta da Cloudflare vem do proprio cofre
  const credenciais = await lerSegredos(env, masterKey, "cloudflare");
  const cfToken = credenciais.CLOUDFLARE_API_TOKEN;
  const cfAccount = credenciais.CLOUDFLARE_ACCOUNT_ID;
  if (!cfToken || !cfAccount) {
    return jsonResponse({
      error: "Cadastre e publique primeiro o card da Cloudflare (API Token e Account ID).",
    }, { status: 409 });
  }

  const valores = await lerSegredos(env, masterKey, provider);
  const publicar = integ.fields.filter((f) => f.workerSecret && valores[f.key]);
  if (!publicar.length) return jsonResponse({ error: "Nenhum campo preenchido para publicar" }, { status: 409 });

  const enviados: string[] = [];
  const falhas: Array<{ campo: string; erro: string }> = [];
  for (const campo of publicar) {
    const r = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cfAccount}/workers/scripts/${WORKER_NAME}/secrets`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: campo.key, text: valores[campo.key], type: "secret_text" }),
      },
    );
    if (r.ok) enviados.push(campo.key);
    else falhas.push({ campo: campo.key, erro: (await r.text()).slice(0, 200) });
  }

  const ok = falhas.length === 0;
  const mensagem = ok
    ? `${enviados.length} segredo(s) publicado(s)`
    : `${enviados.length} publicado(s), ${falhas.length} falhou(aram)`;

  await env.DB.prepare(
    `INSERT INTO integration_status (provider, enabled, last_push_at, last_push_ok, last_push_message, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       last_push_at = excluded.last_push_at,
       last_push_ok = excluded.last_push_ok,
       last_push_message = excluded.last_push_message,
       updated_at = excluded.updated_at`,
  ).bind(provider, agora(), ok ? 1 : 0, mensagem, agora(), agora()).run();

  await auditar(env, provider, null, "push", principal, mensagem);
  return jsonResponse({ ok, enviados, falhas, mensagem }, { status: ok ? 200 : 207 });
}

/** POST /integrations/:provider/test — testa a conexao de verdade. */
export async function handleTestIntegration(
  env: Env, provider: string, principal: AuthPrincipal,
): Promise<Response> {
  const masterKey = exigirChaveMestra(env);
  if (!masterKey) return jsonResponse({ error: "SECRETS_MASTER_KEY não configurada" }, { status: 503 });

  const integ = acharIntegracao(provider);
  if (!integ) return jsonResponse({ error: "Integração desconhecida" }, { status: 404 });

  const v = await lerSegredos(env, masterKey, provider);
  const resultado = await testarProvedor(provider, v);

  await env.DB.prepare(
    `INSERT INTO integration_status (provider, enabled, last_check_at, last_check_ok, last_check_message, created_at, updated_at)
     VALUES (?, 0, ?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       last_check_at = excluded.last_check_at,
       last_check_ok = excluded.last_check_ok,
       last_check_message = excluded.last_check_message,
       updated_at = excluded.updated_at`,
  ).bind(provider, agora(), resultado.ok ? 1 : 0, resultado.mensagem, agora(), agora()).run();

  await auditar(env, provider, null, "test", principal, resultado.mensagem);
  return jsonResponse(resultado);
}

async function lerSegredos(env: Env, masterKey: string, provider: string): Promise<Record<string, string>> {
  const r = await env.DB.prepare(
    "SELECT field_key, value_encrypted FROM integration_secrets WHERE provider = ?",
  ).bind(provider).all<any>();
  const out: Record<string, string> = {};
  for (const l of r.results ?? []) {
    if (!l.value_encrypted) continue;
    try { out[l.field_key] = await decifrar(masterKey, l.value_encrypted); } catch { /* ignora campo corrompido */ }
  }
  return out;
}

async function testarProvedor(provider: string, v: Record<string, string>): Promise<{ ok: boolean; mensagem: string }> {
  try {
    switch (provider) {
      case "cloudflare": {
        if (!v.CLOUDFLARE_API_TOKEN || !v.CLOUDFLARE_ACCOUNT_ID) return { ok: false, mensagem: "Token ou Account ID em falta" };
        const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${v.CLOUDFLARE_ACCOUNT_ID}/d1/database?per_page=1`, {
          headers: { Authorization: `Bearer ${v.CLOUDFLARE_API_TOKEN}` },
        });
        const j: any = await r.json();
        return j?.success ? { ok: true, mensagem: "Conexão com a Cloudflare ok" } : { ok: false, mensagem: resumoErro(j) };
      }
      case "render": {
        if (!v.RENDER_API_KEY || !v.RENDER_SERVICE_ID) return { ok: false, mensagem: "API Key ou Service ID em falta" };
        const r = await fetch(`https://api.render.com/v1/services/${v.RENDER_SERVICE_ID}`, {
          headers: { accept: "application/json", Authorization: `Bearer ${v.RENDER_API_KEY}` },
        });
        /* Separar 401 de 404 poupa a busca errada: chave recusada e um
         * problema, Service ID de outra conta e outro bem diferente. */
        if (r.status === 401) return { ok: false, mensagem: "API Key recusada pelo Render" };
        if (r.status === 404) return { ok: false, mensagem: "Service ID não existe nesta conta" };
        if (!r.ok) return { ok: false, mensagem: `HTTP ${r.status}` };
        const svc: any = await r.json().catch(() => ({}));
        return { ok: true, mensagem: `Conectado a "${svc?.name ?? v.RENDER_SERVICE_ID}"` };
      }
      case "supabase": {
        if (!v.SUPABASE_URL || !v.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, mensagem: "URL ou Service Role Key em falta" };
        const r = await fetch(`${v.SUPABASE_URL}/rest/v1/`, {
          headers: { apikey: v.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${v.SUPABASE_SERVICE_ROLE_KEY}` },
        });
        return r.ok ? { ok: true, mensagem: "Conexão com o Supabase ok" } : { ok: false, mensagem: `HTTP ${r.status}` };
      }
      case "openai": {
        if (!v.OPENAI_API_KEY) return { ok: false, mensagem: "API Key em falta" };
        const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${v.OPENAI_API_KEY}` } });
        return r.ok ? { ok: true, mensagem: "Chave da OpenAI válida" } : { ok: false, mensagem: `HTTP ${r.status}` };
      }
      case "anthropic": {
        if (!v.ANTHROPIC_API_KEY) return { ok: false, mensagem: "API Key em falta" };
        const r = await fetch("https://api.anthropic.com/v1/models", {
          headers: { "x-api-key": v.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        });
        return r.ok ? { ok: true, mensagem: "Chave da Anthropic válida" } : { ok: false, mensagem: `HTTP ${r.status}` };
      }
      case "resend": {
        if (!v.RESEND_API_KEY) return { ok: false, mensagem: "API Key em falta" };
        const r = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${v.RESEND_API_KEY}` } });
        return r.ok ? { ok: true, mensagem: "Chave do Resend válida" } : { ok: false, mensagem: `HTTP ${r.status}` };
      }
      case "whatsapp": {
        const base = (v.WHATSAPP_GATEWAY_URL ?? "").replace(/\/+$/, "");
        if (!base || !v.WHATSAPP_GATEWAY_TOKEN) return { ok: false, mensagem: "URL ou token do gateway em falta" };
        const r = await fetch(`${base}/status`, { headers: { Authorization: `Bearer ${v.WHATSAPP_GATEWAY_TOKEN}` } });
        if (!r.ok) return { ok: false, mensagem: `Gateway respondeu HTTP ${r.status}` };
        const j: any = await r.json();
        const conectado = j?.status === "conectado";
        return {
          ok: conectado,
          mensagem: conectado
            ? "Número conectado ao WhatsApp"
            : `Gateway no ar, número: ${j?.status ?? "desconhecido"}`,
        };
      }
      case "zapi": {
        if (!v.ZAPI_INSTANCE_ID || !v.ZAPI_TOKEN) return { ok: false, mensagem: "Instance ID ou token em falta" };
        const r = await fetch(
          `https://api.z-api.io/instances/${v.ZAPI_INSTANCE_ID}/token/${v.ZAPI_TOKEN}/status`,
          { headers: v.ZAPI_CLIENT_TOKEN ? { "Client-Token": v.ZAPI_CLIENT_TOKEN } : {} },
        );
        const j: any = await r.json().catch(() => null);
        if (!r.ok) return { ok: false, mensagem: `Z-API respondeu HTTP ${r.status}` };
        // a Z-API devolve o erro de assinatura dentro de 200
        if (j?.error) return { ok: false, mensagem: String(j.error).slice(0, 180) };
        const conectado = j?.connected === true;
        return {
          ok: conectado,
          mensagem: conectado
            ? "Instância Z-API conectada"
            : `Instância responde, mas não está conectada${j?.smartphoneConnected === false ? " (celular desconectado)" : ""}`,
        };
      }
      case "asaas": {
        if (!v.ASAAS_API_KEY) return { ok: false, mensagem: "API Key em falta" };
        const base = v.ASAAS_ENV === "sandbox" ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";
        const r = await fetch(`${base}/v3/myAccount`, { headers: { access_token: v.ASAAS_API_KEY } });
        return r.ok ? { ok: true, mensagem: "Conta Asaas acessível" } : { ok: false, mensagem: `HTTP ${r.status}` };
      }
      default:
        return { ok: false, mensagem: "Teste não implementado para esta integração" };
    }
  } catch (e) {
    return { ok: false, mensagem: `Falha de rede: ${String(e).slice(0, 160)}` };
  }
}

function resumoErro(j: any): string {
  const e = j?.errors?.[0];
  return e ? `${e.code}: ${e.message}`.slice(0, 180) : "Erro desconhecido";
}

/** GET /integrations/audit — trilha de auditoria do API Hub. */
export async function handleIntegrationAudit(env: Env): Promise<Response> {
  const r = await env.DB.prepare(
    `SELECT provider, field_key, action, actor_email, detail, created_at
       FROM integration_audit ORDER BY created_at DESC LIMIT 100`,
  ).all();
  return jsonResponse({ eventos: r.results ?? [] });
}

/** GET /integrations/webhooks — aba de webhooks. */
export async function handleIntegrationWebhooks(env: Env, request: Request): Promise<Response> {
  const base = new URL(request.url).origin;
  const r = await env.DB.prepare(
    `SELECT id, provider, label, direction, url, events, active, last_event_at, last_status, updated_at
       FROM integration_webhooks ORDER BY provider, label`,
  ).all();

  // endpoints que o proprio sistema expoe, para o usuario copiar no painel da Meta
  const endpointsDoSistema = [
    {
      provider: "whatsapp",
      label: "Webhook do WhatsApp (Meta)",
      direction: "inbound",
      url: `${base}/webhooks/meta`,
      descricao: "Cole esta URL no painel da Meta, em Webhooks. O Verify Token é o que você cadastrou no card do WhatsApp.",
      metodo: "GET para verificação, POST para eventos",
    },
  ];

  return jsonResponse({ webhooks: r.results ?? [], endpointsDoSistema });
}
