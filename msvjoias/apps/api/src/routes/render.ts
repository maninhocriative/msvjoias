import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { decifrar } from "../services/secret-crypto";

/**
 * A API do Render, de dentro do CRM.
 *
 * Por que existe: o gateway do WhatsApp roda no Render, e até agora a única
 * forma de saber se uma correção subiu era abrir o painel do Render e olhar.
 * Pior: o deploy automático está ligado lá, mas nunca dispara — o
 * repositório foi adicionado por URL pública, sem a integração do GitHub,
 * então o Render não recebe aviso de push e fica esperando um clique que
 * ninguém dá. Um gateway desatualizado não avisa; só aparece como "o
 * WhatsApp está estranho".
 *
 * Com a chave aqui, o CRM pergunta e publica sozinho.
 */

const BASE = "https://api.render.com/v1";

export type Credenciais = { apiKey: string; serviceId: string; deployHook: string | null };

/* Os segredos saem cifrados do banco e são abertos aqui, no Worker.
 * A API Key do Render nunca vai para o navegador: a tela fala com esta API,
 * e esta API fala com o Render — o mesmo desenho do gateway do WhatsApp. */
export async function credenciais(env: Env): Promise<Credenciais | null> {
  const masterKey = (env as any).SECRETS_MASTER_KEY as string | undefined;
  if (!masterKey) return null;

  const r = await env.DB.prepare(
    `SELECT field_key, value_encrypted FROM integration_secrets
      WHERE provider = 'render'
        AND field_key IN ('RENDER_API_KEY','RENDER_SERVICE_ID','RENDER_DEPLOY_HOOK')`,
  ).all<any>();

  const v: Record<string, string> = {};
  for (const l of r.results ?? []) {
    if (!l.value_encrypted) continue;
    try { v[l.field_key] = await decifrar(masterKey, l.value_encrypted); } catch { /* campo ilegível */ }
  }

  const apiKey = (v.RENDER_API_KEY ?? "").trim();
  const serviceId = (v.RENDER_SERVICE_ID ?? "").trim();
  if (!apiKey || !serviceId) return null;
  return { apiKey, serviceId, deployHook: (v.RENDER_DEPLOY_HOOK ?? "").trim() || null };
}

const semCartao = {
  error: "Card do Render não configurado. Preencha API Key e Service ID em Configurações > API Hub.",
};

export async function chamar(
  cred: Credenciais, caminho: string, init?: RequestInit,
): Promise<{ ok: boolean; status: number; corpo: unknown }> {
  const r = await fetch(`${BASE}${caminho}`, {
    ...init,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${cred.apiKey}`,
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const texto = await r.text();
  let corpo: unknown = texto;
  try { corpo = JSON.parse(texto); } catch { /* o Render às vezes responde texto puro */ }
  return { ok: r.ok, status: r.status, corpo };
}

/** Traduz o estado do deploy para o que a pessoa precisa saber. */
function emPortugues(status: string): string {
  const mapa: Record<string, string> = {
    created: "na fila",
    build_in_progress: "compilando",
    update_in_progress: "subindo",
    live: "no ar",
    deactivated: "desativado",
    build_failed: "falhou ao compilar",
    update_failed: "falhou ao subir",
    canceled: "cancelado",
    pre_deploy_in_progress: "preparando",
    pre_deploy_failed: "falhou ao preparar",
  };
  return mapa[status] ?? status;
}

/**
 * GET /render/status — o serviço e o último deploy.
 *
 * Responde a pergunta que importa: a versão que está no ar é a que
 * publicamos? Por isso devolve o commit, e não só "live".
 */
export async function handleRenderStatus(env: Env): Promise<Response> {
  const cred = await credenciais(env);
  if (!cred) return jsonResponse(semCartao, { status: 503 });

  const servico = await chamar(cred, `/services/${cred.serviceId}`);
  if (!servico.ok) {
    return jsonResponse(
      { error: `Render respondeu HTTP ${servico.status}`, detalhe: servico.corpo },
      { status: 502 },
    );
  }

  const deploys = await chamar(cred, `/services/${cred.serviceId}/deploys?limit=5`);
  const lista = Array.isArray(deploys.corpo) ? (deploys.corpo as any[]) : [];
  const ultimo = lista[0]?.deploy ?? null;
  const svc = servico.corpo as any;

  return jsonResponse({
    servico: {
      nome: svc?.name ?? null,
      tipo: svc?.type ?? null,
      plano: svc?.serviceDetails?.plan ?? null,
      url: svc?.serviceDetails?.url ?? null,
      suspenso: svc?.suspended === "suspended",
      /* Diz se o Render vai subir sozinho. Estava "yes" e mesmo assim nada
       * acontecia: sem a integração do GitHub não chega aviso de push. */
      autoDeploy: svc?.autoDeploy ?? null,
      branch: svc?.branch ?? null,
      repo: svc?.repo ?? null,
    },
    ultimoDeploy: ultimo
      ? {
          id: ultimo.id,
          estado: emPortugues(String(ultimo.status ?? "")),
          estadoBruto: ultimo.status ?? null,
          commit: ultimo.commit?.id?.slice(0, 7) ?? null,
          mensagem: (ultimo.commit?.message ?? "").split("\n")[0] || null,
          quando: ultimo.finishedAt ?? ultimo.createdAt ?? null,
          disparo: ultimo.trigger ?? null,
        }
      : null,
    deploys: lista.map((d: any) => ({
      id: d.deploy?.id,
      estado: emPortugues(String(d.deploy?.status ?? "")),
      commit: d.deploy?.commit?.id?.slice(0, 7) ?? null,
      mensagem: (d.deploy?.commit?.message ?? "").split("\n")[0] || null,
      quando: d.deploy?.finishedAt ?? d.deploy?.createdAt ?? null,
    })),
  });
}

/**
 * POST /render/deploy — publica a versão mais recente.
 *
 * Tenta a API primeiro, e cai no Deploy Hook se a chave falhar. Duas vias
 * porque publicar é o que a pessoa precisa fazer justamente quando algo está
 * errado — e é um mau momento para descobrir que a chave venceu.
 */
export async function handleRenderDeploy(env: Env, quem: string): Promise<Response> {
  const cred = await credenciais(env);
  if (!cred) return jsonResponse(semCartao, { status: 503 });

  const r = await chamar(cred, `/services/${cred.serviceId}/deploys`, {
    method: "POST",
    body: JSON.stringify({ clearCache: "do_not_clear" }),
  });

  if (r.ok) {
    const d = r.corpo as any;
    return jsonResponse({
      ok: true,
      via: "api",
      deployId: d?.id ?? null,
      estado: emPortugues(String(d?.status ?? "")),
      pedidoPor: quem,
    });
  }

  if (cred.deployHook) {
    const hook = await fetch(cred.deployHook, { method: "POST" });
    if (hook.ok) {
      return jsonResponse({
        ok: true,
        via: "hook",
        aviso: `A API recusou (HTTP ${r.status}); publiquei pelo Deploy Hook.`,
        pedidoPor: quem,
      });
    }
  }

  return jsonResponse(
    { error: `Render recusou o deploy (HTTP ${r.status})`, detalhe: r.corpo },
    { status: 502 },
  );
}

/** Usado pelo botão "Testar" do card. */
export async function testarRender(env: Env): Promise<{ ok: boolean; mensagem: string }> {
  const cred = await credenciais(env);
  if (!cred) return { ok: false, mensagem: "Preencha API Key e Service ID." };

  const r = await chamar(cred, `/services/${cred.serviceId}`);
  if (r.status === 401) return { ok: false, mensagem: "API Key recusada pelo Render." };
  if (r.status === 404) return { ok: false, mensagem: "Service ID não encontrado nesta conta." };
  if (!r.ok) return { ok: false, mensagem: `Render respondeu HTTP ${r.status}.` };

  const svc = r.corpo as any;
  return {
    ok: true,
    mensagem: `Conectado a "${svc?.name ?? cred.serviceId}" (${svc?.serviceDetails?.plan ?? "plano?"}).`,
  };
}
