/**
 * Conexao do numero de WhatsApp, pelo gateway Baileys.
 *
 * O QR Code mora aqui, no API Hub — nao dentro do chat. Quem opera o chat
 * nao deveria precisar parear numero; isso e tarefa de configuracao.
 *
 * O token do gateway NUNCA vai para o navegador: a tela fala com esta API,
 * e esta API fala com o gateway.
 */
import { jsonResponse } from "../http/cors";
import { decifrar } from "../services/secret-crypto";
import type { Env } from "../types";

type Gateway = { url: string; token: string };

async function lerGateway(env: Env): Promise<Gateway | null> {
  const masterKey = (env as any).SECRETS_MASTER_KEY as string | undefined;
  if (!masterKey) return null;

  const r = await env.DB.prepare(
    `SELECT field_key, value_encrypted FROM integration_secrets
      WHERE provider = 'whatsapp' AND field_key IN ('WHATSAPP_GATEWAY_URL','WHATSAPP_GATEWAY_TOKEN')`,
  ).all<any>();

  const v: Record<string, string> = {};
  for (const l of r.results ?? []) {
    if (!l.value_encrypted) continue;
    try { v[l.field_key] = await decifrar(masterKey, l.value_encrypted); } catch { /* campo ilegivel */ }
  }

  const url = (v.WHATSAPP_GATEWAY_URL ?? "").replace(/\/+$/, "");
  const token = v.WHATSAPP_GATEWAY_TOKEN ?? "";
  if (!url || !token) return null;
  return { url, token };
}

/**
 * `esperaMs`: 25s é o tempo de acordar o Render quando ele dormiu, e vale
 * para consultar estado ou pedir QR. Mas para DESCONECTAR não: o gateway
 * responde na hora e faz a faxina depois, então esperar 25s ali só deixaria
 * a tela parada à toa.
 */
async function chamarGateway(gw: Gateway, caminho: string, init: RequestInit = {}, esperaMs = 25_000) {
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), esperaMs);
  try {
    const r = await fetch(`${gw.url}${caminho}`, {
      ...init,
      headers: { ...(init.headers ?? {}), authorization: `Bearer ${gw.token}` },
      signal: controle.signal,
    });
    const texto = await r.text();
    let corpo: unknown = null;
    try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = { raw: texto.slice(0, 300) }; }
    return { ok: r.ok, status: r.status, corpo };
  } finally {
    clearTimeout(limite);
  }
}

const SEM_GATEWAY = {
  error: "Gateway do WhatsApp não configurado. Preencha e publique o card do WhatsApp no API Hub.",
};

/** GET /whatsapp/connection — situacao da conexao do numero. */
export async function handleWhatsAppStatus(env: Env): Promise<Response> {
  const gw = await lerGateway(env);
  if (!gw) return jsonResponse({ ...SEM_GATEWAY, configurado: false }, { status: 503 });

  try {
    const r = await chamarGateway(gw, "/status");
    if (!r.ok) {
      return jsonResponse({
        configurado: true,
        alcancavel: false,
        status: "erro",
        mensagem: `Gateway respondeu HTTP ${r.status}`,
      });
    }
    const s = r.corpo as { status?: string; error?: string | null; qrReady?: boolean };
    return jsonResponse({
      configurado: true,
      alcancavel: true,
      status: s?.status ?? "desconhecido",
      erro: s?.error ?? null,
      qrPronto: Boolean(s?.qrReady),
      conectado: s?.status === "conectado",
      precisaQr: s?.status === "aguardando_qr" || s?.status === "desconectado",
    });
  } catch (e) {
    const abortou = String(e).includes("abort");
    return jsonResponse({
      configurado: true,
      alcancavel: false,
      status: "erro",
      mensagem: abortou
        ? "O gateway não respondeu em 25s. No plano gratuito do Render ele hiberna: tente de novo em alguns segundos."
        : `Não foi possível falar com o gateway: ${String(e).slice(0, 140)}`,
    });
  }
}

/** GET /whatsapp/connection/qr — QR Code para parear o numero. */
export async function handleWhatsAppQr(env: Env): Promise<Response> {
  const gw = await lerGateway(env);
  if (!gw) return jsonResponse(SEM_GATEWAY, { status: 503 });

  try {
    const r = await chamarGateway(gw, "/qr");
    const c = r.corpo as { qrDataUrl?: string | null; status?: string; idadeMs?: number | null; restaS?: number | null };
    if (!r.ok) return jsonResponse({ error: `Gateway respondeu HTTP ${r.status}`, detalhe: c }, { status: 502 });

    /* Quanto resta DESTE código, dito pelo gateway.
     *
     * O CRM calculava com uma constante própria de 20 segundos, enquanto o
     * gateway trabalha com 25 — dois números para a mesma coisa, e um deles
     * sempre errado. Agora quem conta é quem sabe; aqui só repassa.
     *
     * O `idadeMs` continua servindo de reserva para um gateway antigo, que
     * ainda não manda `restaS`. */
    const idadeS = typeof c?.idadeMs === "number" ? Math.floor(c.idadeMs / 1000) : null;
    const restante = typeof c?.restaS === "number"
      ? c.restaS
      : c?.qrDataUrl
        ? (idadeS === null ? null : Math.max(0, 25 - idadeS))
        : null;

    return jsonResponse({
      qrDataUrl: c?.qrDataUrl ?? null,
      status: c?.status ?? "desconhecido",
      conectado: c?.status === "conectado",
      expiraEmSegundos: restante,
      idadeSegundos: idadeS,
    });
  } catch (e) {
    return jsonResponse({ error: `Falha ao buscar o QR: ${String(e).slice(0, 160)}` }, { status: 502 });
  }
}

/** POST /whatsapp/connection/disconnect — encerra a sessao do numero. */
export async function handleWhatsAppDisconnect(env: Env): Promise<Response> {
  const gw = await lerGateway(env);
  if (!gw) return jsonResponse(SEM_GATEWAY, { status: 503 });

  try {
    const r = await chamarGateway(gw, "/disconnect", { method: "POST" }, 8_000);
    return jsonResponse({ ok: r.ok, status: r.status, detalhe: r.corpo }, { status: r.ok ? 200 : 502 });
  } catch (e) {
    return jsonResponse({ error: `Falha ao desconectar: ${String(e).slice(0, 160)}` }, { status: 502 });
  }
}

/**
 * GET /whatsapp/foto/:telefone — a foto de perfil do contato.
 *
 * Guardamos o ARQUIVO no R2, não o endereço: a URL que o WhatsApp devolve
 * expira, e guardar o endereço faz a foto sumir da tela horas depois sem
 * ninguém entender o porquê. Está na documentação do sistema que já roda,
 * entre as armadilhas que mais custaram lá.
 *
 * 404 quer dizer "não tem foto ou escondeu", não "deu errado" — e a tela
 * precisa saber a diferença para não parecer defeito.
 */
export async function handleFotoDoContato(env: Env, telefone: string): Promise<Response> {
  const numero = telefone.replace(/\D/g, "");
  if (!numero) return jsonResponse({ error: "Telefone inválido" }, { status: 400 });

  const chave = `contatos/${numero}/perfil.jpg`;

  /* Já temos o arquivo? Serve dali. A foto de perfil muda pouco, e ir ao
   * WhatsApp a cada abertura de conversa é pedir para ser bloqueado. */
  const guardada = await env.MEDIA_BUCKET.get(chave).catch(() => null);
  if (guardada) {
    const headers = new Headers();
    guardada.writeHttpMetadata(headers);
    headers.set("cache-control", "public, max-age=86400");
    headers.set("access-control-allow-origin", "*");
    return new Response(guardada.body, { headers });
  }

  const gw = await lerGateway(env);
  if (!gw) return jsonResponse(SEM_GATEWAY, { status: 503 });

  try {
    const r = await fetch(`${gw.url}/foto/${numero}`, {
      headers: { authorization: `Bearer ${gw.token}` },
      signal: AbortSignal.timeout(20_000),
    });

    if (!r.ok) return jsonResponse({ error: "sem foto" }, { status: 404 });

    const bytes = new Uint8Array(await r.arrayBuffer());
    const mime = r.headers.get("content-type") || "image/jpeg";

    await env.MEDIA_BUCKET.put(chave, bytes, { httpMetadata: { contentType: mime } })
      .catch(() => { /* servir agora vale mais do que guardar */ });

    return new Response(bytes, {
      headers: {
        "content-type": mime,
        "cache-control": "public, max-age=86400",
        "access-control-allow-origin": "*",
      },
    });
  } catch {
    return jsonResponse({ error: "não consegui buscar a foto" }, { status: 502 });
  }
}

/**
 * Desconecta o número sem passar por rota de usuário.
 *
 * Existe para o vigia: quando o padrão de risco aparece, desligar não pode
 * depender de alguém clicar. Não desloga — só encerra a conexão, então o
 * número volta sozinho quando alguém pedir o QR, sem perder o pareamento no
 * celular.
 */
export async function desconectarNumero(env: Env): Promise<void> {
  const gw = await lerGateway(env);
  if (!gw) throw new Error("gateway não configurado");

  const r = await chamarGateway(gw, "/disconnect", { method: "POST" }, 8_000);
  if (!r.ok) throw new Error(`gateway respondeu ${r.status}`);
}
