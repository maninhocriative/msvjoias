/**
 * Publica o gateway sozinho quando o código dele muda.
 *
 * Por que não é o Render que faz isso: o repositório foi ligado ao Render
 * por URL pública, sem a app do GitHub. O auto-deploy aparece ligado no
 * painel e nunca dispara, porque não existe webhook. Instalar a app exige
 * permissão de administrador no repositório, que nem sempre se tem.
 *
 * Por que o filtro de caminho não é opcional: este é um monorepo. Dos
 * últimos 20 commits, 11 não tocam o gateway. Publicar a cada push
 * reiniciaria o gateway — e derrubaria o WhatsApp — na maioria das vezes
 * sem nenhum motivo.
 */
import type { Env } from "../types";

import type { Credenciais as Acesso } from "./render";

/** O que, mudando, justifica reiniciar o gateway. */
const CAMINHO_DO_GATEWAY = "msvjoias/services/whatsapp-gateway";
const REPO = "maninhocriative/msvjoias";
const RAMO = "main";

/** Estados em que já há uma publicação a caminho: não começar outra. */
const EM_ANDAMENTO = new Set([
  "created",
  "queued",
  "build_in_progress",
  "update_in_progress",
  "pre_deploy_in_progress",
]);

/**
 * Menor intervalo entre duas publicações automáticas.
 *
 * Trava contra rajada: se algo fizer a comparação dar diferente sempre (um
 * commit que o Render recusa, por exemplo), sem isto o cron publicaria a
 * cada 5 minutos para sempre, e cada publicação derruba a conexão.
 */
const ESPERA_ENTRE_PUBLICACOES_MS = 20 * 60 * 1000;

export type Resultado =
  | { publicou: false; motivo: string }
  | { publicou: true; commit: string; deployId: string | null };

/** O último commit do ramo que mexeu no gateway. */
async function commitDoGateway(token: string | null): Promise<string | null> {
  const url =
    `https://api.github.com/repos/${REPO}/commits` +
    `?path=${encodeURIComponent(CAMINHO_DO_GATEWAY)}&sha=${RAMO}&per_page=1`;

  const r = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      /* O GitHub exige um nome de cliente. Genérico de propósito: não
       * carrega e-mail nem nome de ninguém. */
      "user-agent": "msvjoias-crm",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!r.ok) return null;

  const lista = (await r.json()) as Array<{ sha?: string }>;
  return Array.isArray(lista) && lista[0]?.sha ? lista[0].sha : null;
}

/**
 * Compara o que está no ar com o que está no repositório e publica se
 * precisar. Devolve sempre o motivo, para o diário dizer por que não fez
 * nada — "não publicou" sem explicação é indistinguível de "quebrou".
 */
export async function publicarSeOGatewayMudou(
  env: Env,
  ferramentas: {
    credenciais: () => Promise<Acesso | null>;
    chamar: (
      cred: Acesso,
      caminho: string,
      init?: RequestInit,
    ) => Promise<{ ok: boolean; status: number; corpo: unknown }>;
  },
): Promise<Resultado> {
  const cred = await ferramentas.credenciais();
  if (!cred) return { publicou: false, motivo: "card do Render não configurado" };

  const lista = await ferramentas.chamar(cred, `/services/${cred.serviceId}/deploys?limit=5`);
  if (!lista.ok) return { publicou: false, motivo: `Render respondeu ${lista.status}` };

  const deploys = (lista.corpo as Array<{ deploy?: any }> | undefined)
    ?.map((x) => x.deploy)
    .filter(Boolean) ?? [];
  if (deploys.length === 0) return { publicou: false, motivo: "nenhuma publicação no histórico" };

  const andando = deploys.find((d) => EM_ANDAMENTO.has(String(d.status)));
  if (andando) return { publicou: false, motivo: `já há publicação ${andando.status}` };

  const ultimo = deploys[0];
  const quando = Date.parse(ultimo.finishedAt ?? ultimo.updatedAt ?? ultimo.createdAt ?? "");
  if (Number.isFinite(quando) && Date.now() - quando < ESPERA_ENTRE_PUBLICACOES_MS) {
    return { publicou: false, motivo: "publicação recente demais; esperando" };
  }

  const noAr: string | null = ultimo.commit?.id ?? null;

  const token = ((env as any).GITHUB_TOKEN as string | undefined) ?? null;
  const noRepo = await commitDoGateway(token);
  if (!noRepo) return { publicou: false, motivo: "não consegui ler o GitHub" };

  if (noAr && noAr === noRepo) {
    return { publicou: false, motivo: "o gateway no ar já é o do repositório" };
  }

  /* Publica esse commit, não "o mais recente": entre ler e publicar alguém
   * pode ter enviado outra coisa, e aí o que sobe não é o que foi conferido. */
  const r = await ferramentas.chamar(cred, `/services/${cred.serviceId}/deploys`, {
    method: "POST",
    body: JSON.stringify({ commitId: noRepo, clearCache: "do_not_clear" }),
  });

  if (!r.ok) return { publicou: false, motivo: `Render recusou a publicação (${r.status})` };

  return {
    publicou: true,
    commit: noRepo.slice(0, 7),
    deployId: (r.corpo as any)?.id ?? null,
  };
}
