/**
 * A hora em que a Mel realmente pensa.
 *
 * Até aqui a chave estava guardada e o botão ligava — e nada chamava a
 * OpenAI. Esta é a peça que faltava entre "chave posta" e "ela responde com
 * as palavras dela".
 *
 * A ordem das travas é deliberada, e cada uma existe por um motivo:
 *
 *   1. ligada?        — desligada não gasta, nem por engano
 *   2. pode ter cérebro? — agente de atendimento nunca pensa sozinha
 *   3. dentro do teto?   — conta de IA sobe calada num laço
 *   4. tem chave?        — sem chave, erro claro em vez de 401 cru
 *
 * E o uso é anotado SEMPRE, inclusive quando a chamada falha no meio: gasto
 * de chamada que morreu continua sendo gasto, e esconder isso faz a conta da
 * tela divergir da fatura.
 */
import type { Env } from "../types";
import { decifrar } from "../services/secret-crypto";
import { dentroDoTeto, podeTerCerebro } from "./cerebro-ia";
import { anotarUso } from "../routes/agente-cerebro";

/** Teto de letras da resposta. WhatsApp não é lugar de parágrafo longo. */
const MAXIMO_DE_SAIDA = 700;

export type Agente = {
  id: string; nome: string; atende_cliente: number;
  ia_ligada: number; ia_modelo: string | null;
  ia_chave_cifrada: string | null; ia_teto_dia_cents: number;
};

export type Pensamento =
  | { pensou: true; texto: string; entrada: number; saida: number }
  | { pensou: false; motivo: string; silencioso: boolean };

/** Começo do dia em Manaus (UTC-4), em ISO. */
function inicioDoDia(agora = new Date()): string {
  const m = new Date(agora.getTime() - 4 * 3_600_000);
  return new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate()) + 4 * 3_600_000).toISOString();
}

/**
 * Faz a agente pensar, se ela puder.
 *
 * `silencioso` diz se vale contar o motivo a ele. "Desligada" é escolha
 * dele e não merece aviso; "teto batido" e "a OpenAI recusou" merecem, senão
 * ela some e ninguém sabe por quê.
 */
export async function pensar(
  env: Env, agente: Agente, comoAgir: string, conversa: { de: "ele" | "ela"; texto: string }[],
  paraQue = "conversa",
): Promise<Pensamento> {
  if (!agente.ia_ligada) {
    return { pensou: false, motivo: "cérebro desligado", silencioso: true };
  }

  const permissao = podeTerCerebro(agente);
  if (!permissao.pode) {
    return { pensou: false, motivo: permissao.motivo, silencioso: false };
  }

  if (!agente.ia_chave_cifrada || !agente.ia_modelo) {
    return {
      pensou: false,
      motivo: "O cérebro está ligado mas falta a chave ou o modelo. Confira no card dela.",
      silencioso: false,
    };
  }

  /* O teto, conferido do medidor. Antes de qualquer chamada: o estrago de um
   * laço é silencioso até a fatura. */
  const gasto = await env.DB.prepare(
    "SELECT COALESCE(SUM(custo_cents),0) AS cents FROM agent_ia_uso WHERE agent_id = ? AND created_at >= ?",
  ).bind(agente.id, inicioDoDia()).first<{ cents: number }>();

  const teto = dentroDoTeto(Number(gasto?.cents ?? 0), Number(agente.ia_teto_dia_cents ?? 0));
  if (!teto.pode) return { pensou: false, motivo: teto.motivo, silencioso: false };

  const mestra = (env as any).SECRETS_MASTER_KEY as string | undefined;
  if (!mestra) {
    return { pensou: false, motivo: "O cofre do sistema não está configurado.", silencioso: false };
  }

  let chave: string;
  try {
    chave = await decifrar(mestra, agente.ia_chave_cifrada);
  } catch {
    return {
      pensou: false,
      motivo: "Não consegui abrir a chave guardada. Ponha a chave de novo no card dela.",
      silencioso: false,
    };
  }

  const mensagens = [
    { role: "system", content: comoAgir },
    ...conversa.map((m) => ({ role: m.de === "ele" ? "user" : "assistant", content: m.texto })),
  ];

  let resposta: Response;
  try {
    resposta = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: agente.ia_modelo,
        messages: mensagens,
        max_completion_tokens: Math.ceil(MAXIMO_DE_SAIDA / 3),
      }),
    });
  } catch (e) {
    await anotarUso({ ...env } as Env, {
      agentId: agente.id, modelo: agente.ia_modelo, entrada: 0, saida: 0,
      paraQue, erro: `rede: ${String(e).slice(0, 120)}`,
    }).catch(() => {});
    return { pensou: false, motivo: "Não consegui falar com a OpenAI agora.", silencioso: false };
  }

  const corpo = (await resposta.json().catch(() => ({}))) as any;
  const uso = corpo?.usage ?? {};
  const entrada = Number(uso.prompt_tokens ?? uso.input_tokens ?? 0);
  const saida = Number(uso.completion_tokens ?? uso.output_tokens ?? 0);

  /* Anotado antes de decidir se deu certo: a chamada que falhou no meio já
   * consumiu tokens, e a tela precisa bater com a fatura. */
  await anotarUso(env, {
    agentId: agente.id, modelo: agente.ia_modelo, entrada, saida, paraQue,
    ...(resposta.ok ? {} : { erro: `HTTP ${resposta.status}: ${String(corpo?.error?.message ?? "").slice(0, 160)}` }),
  }).catch(() => {});

  if (!resposta.ok) {
    /* Erros que a pessoa consegue resolver merecem o nome do problema, e não
     * um código. Os outros não adianta detalhar. */
    const dito = String(corpo?.error?.message ?? "");
    if (resposta.status === 401) {
      return { pensou: false, motivo: "A OpenAI recusou a chave. Gere outra e ponha no card dela.", silencioso: false };
    }
    if (resposta.status === 429) {
      return {
        pensou: false,
        motivo: /quota|billing|credit/i.test(dito)
          ? "Acabou o crédito da OpenAI, ou o limite do projeto foi atingido."
          : "A OpenAI pediu para esperar um pouco. Tento de novo depois.",
        silencioso: false,
      };
    }
    if (resposta.status === 404 || /model/i.test(dito)) {
      return {
        pensou: false,
        motivo: `O modelo ${agente.ia_modelo} não está liberado nesse projeto da OpenAI. Escolha outro no card dela.`,
        silencioso: false,
      };
    }
    return { pensou: false, motivo: `A OpenAI respondeu ${resposta.status}.`, silencioso: false };
  }

  const texto = String(corpo?.choices?.[0]?.message?.content ?? "").trim();
  if (!texto) {
    return { pensou: false, motivo: "A OpenAI respondeu vazio.", silencioso: false };
  }

  return { pensou: true, texto: texto.slice(0, MAXIMO_DE_SAIDA), entrada, saida };
}
