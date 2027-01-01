import type { Env } from "../types";
import { decifrar } from "../services/secret-crypto";
import { cardsPorBusca } from "../catalogo/card";
import { enfileirar } from "../envio/porta";

/**
 * O motor do agente: o que ele lê, o que ele sabe, e o que o impede.
 *
 * O agente responde cliente sozinho. Isso é diferente de tudo que o CRM faz
 * até aqui — por isso a maior parte deste arquivo é sobre quando NÃO
 * responder. Um agente que fala na hora errada custa mais caro do que um
 * agente que ficou calado.
 */

export type Agente = {
  id: string; nome: string; papel: string | null;
  modelo: string; instrucoes: string | null;
  ativo: number; limite_conversas: number;
};

/** Por que o agente não vai responder esta conversa. */
export type Impedimento =
  | "sem_agente_ligado"
  | "atendente_assumiu"
  | "automacao_pausada"
  | "ultima_e_nossa"
  | "limite_de_conversas"
  | "sem_chave_de_ia"
  | "sem_instrucoes";

export const EXPLICACAO: Record<Impedimento, string> = {
  sem_agente_ligado: "Nenhum agente está ligado.",
  atendente_assumiu: "Um atendente assumiu esta conversa.",
  automacao_pausada: "A automação está pausada nesta conversa.",
  ultima_e_nossa: "A última mensagem é nossa; esperando o cliente.",
  limite_de_conversas: "O agente já está no teto de conversas ao mesmo tempo.",
  sem_chave_de_ia: "Falta a API Key da IA no API Hub.",
  sem_instrucoes: "O agente está sem instruções: não sabe o que dizer.",
};

/** O agente ligado que deve atender. Hoje é um só; a lista já permite mais. */
export async function agenteDeplantao(env: Env): Promise<Agente | null> {
  return env.DB.prepare(
    /* `atende_cliente = 1` não é detalhe: agente pessoal existe e fica
     * ligado, e sem esta condição ele entraria na fila e responderia a uma
     * cliente da loja com o tom que foi escrito para outra pessoa. */
    "SELECT * FROM agents WHERE ativo = 1 AND atende_cliente = 1 ORDER BY updated_at DESC LIMIT 1",
  ).first<Agente>();
}

/** A chave da IA, cifrada no API Hub. */
export async function chaveDaIa(
  env: Env, modelo: string,
): Promise<{ provedor: "openai" | "anthropic"; chave: string } | null> {
  const masterKey = (env as any).SECRETS_MASTER_KEY as string | undefined;
  if (!masterKey) return null;

  const provedor = modelo.startsWith("claude") ? "anthropic" : "openai";
  const campo = provedor === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";

  const linha = await env.DB.prepare(
    "SELECT value_encrypted FROM integration_secrets WHERE provider = ? AND field_key = ?",
  ).bind(provedor, campo).first<{ value_encrypted: string }>();
  if (!linha?.value_encrypted) return null;

  try {
    return { provedor, chave: await decifrar(masterKey, linha.value_encrypted) };
  } catch {
    return null;
  }
}

/**
 * Pode responder esta conversa?
 *
 * Devolve o impedimento, não um booleano: quem chama precisa poder gravar o
 * motivo. "O agente não respondeu" sem motivo vira uma hora de investigação
 * depois.
 */
export async function podeResponder(
  env: Env, conversationId: string,
): Promise<{ ok: true; agente: Agente } | { ok: false; motivo: Impedimento }> {
  const agente = await agenteDeplantao(env);
  if (!agente) return { ok: false, motivo: "sem_agente_ligado" };
  if (!agente.instrucoes?.trim()) return { ok: false, motivo: "sem_instrucoes" };

  const conversa = await env.DB.prepare(
    `SELECT human_takeover, automation_paused,
            last_customer_message_at, last_agent_message_at
       FROM conversations WHERE id = ?`,
  ).bind(conversationId).first<any>();
  if (!conversa) return { ok: false, motivo: "automacao_pausada" };

  if (conversa.human_takeover) return { ok: false, motivo: "atendente_assumiu" };
  if (conversa.automation_paused) return { ok: false, motivo: "automacao_pausada" };

  /* Se a última palavra é nossa, o cliente ainda não respondeu — e insistir
   * é o comportamento que faz a pessoa bloquear o número. */
  const cliente = conversa.last_customer_message_at;
  const nossa = conversa.last_agent_message_at;
  if (!cliente || (nossa && new Date(nossa) >= new Date(cliente))) {
    return { ok: false, motivo: "ultima_e_nossa" };
  }

  if (agente.limite_conversas > 0) {
    const r = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM conversations WHERE current_agent = ? AND human_takeover = 0",
    ).bind(agente.nome).first<{ n: number }>();
    if (Number(r?.n ?? 0) >= agente.limite_conversas) {
      return { ok: false, motivo: "limite_de_conversas" };
    }
  }

  if (!(await chaveDaIa(env, agente.modelo))) return { ok: false, motivo: "sem_chave_de_ia" };

  return { ok: true, agente };
}

/**
 * O que o agente vê da conversa.
 *
 * As últimas trocas, não o histórico inteiro: o que importa para responder
 * é o assunto de agora, e conversa longa demais faz o modelo se perder no
 * que já foi resolvido — além de custar mais a cada mensagem.
 */
export async function contextoDaConversa(
  env: Env, conversationId: string, limite = 16,
): Promise<{ cliente: string | null; telefone: string | null; mensagens: { de: string; texto: string }[] }> {
  const c = await env.DB.prepare(
    "SELECT customer_name, channel_customer_id FROM conversations WHERE id = ?",
  ).bind(conversationId).first<any>();

  const { results } = await env.DB.prepare(
    `SELECT direction, body FROM messages
      WHERE conversation_id = ? AND body IS NOT NULL AND body != ''
      ORDER BY created_at DESC LIMIT ?`,
  ).bind(conversationId, limite).all<any>();

  return {
    cliente: c?.customer_name ?? null,
    telefone: c?.channel_customer_id ?? null,
    mensagens: (results ?? []).reverse().map((m: any) => ({
      de: m.direction === "inbound" ? "cliente" : "loja",
      texto: String(m.body ?? "").slice(0, 600),
    })),
  };
}

/**
 * Monta as instruções que vão ao modelo.
 *
 * O catálogo entra buscado pela fala do cliente, não inteiro: 64 produtos em
 * toda mensagem é desperdício, e o modelo tende a citar o que está na
 * frente dele em vez do que foi pedido.
 */
export async function montarPrompt(
  env: Env, agente: Agente, contexto: Awaited<ReturnType<typeof contextoDaConversa>>, base: string,
): Promise<string> {
  const ultimaDoCliente = [...contexto.mensagens].reverse().find((m) => m.de === "cliente");
  const produtos = ultimaDoCliente
    ? await cardsPorBusca(env, ultimaDoCliente.texto.slice(0, 60), 5, base)
    : [];

  const partes = [
    agente.instrucoes ?? "",
    "",
    "REGRAS QUE VALEM SEMPRE:",
    "- Você é da MSV Joias / ACIUM, em Manaus.",
    "- Responda curto, como mensagem de WhatsApp. Nada de texto corrido longo.",
    "- Nunca invente preço, prazo ou peça que não esteja na lista abaixo.",
    "- Se não souber, diga que vai confirmar e que alguém responde.",
    "- Não prometa desconto nem parcelamento sem alguém da loja confirmar.",
  ];

  if (produtos.length) {
    partes.push("", "PEÇAS QUE PODEM INTERESSAR (use só estas):");
    for (const p of produtos) {
      partes.push(`- ${p.nome} · ${p.preco} · SKU ${p.sku}${p.estoque ? "" : " (sem estoque)"}`);
    }
  } else {
    partes.push("", "Não achei peça no catálogo para o que foi perguntado. Não invente nenhuma.");
  }

  if (contexto.cliente) partes.push("", `Quem está falando: ${contexto.cliente}.`);

  return partes.join("\n");
}

/**
 * Pede a resposta ao modelo.
 *
 * O provedor sai do nome do modelo, não de um campo separado: assim trocar
 * de modelo é escrever outro nome, sem mexer em configuração. Nomes que
 * começam com "claude" vão para a Anthropic; o resto, para a OpenAI.
 */
export async function pedirResposta(
  modelo: string, chave: { provedor: "openai" | "anthropic"; chave: string },
  instrucoes: string, mensagens: { de: string; texto: string }[],
): Promise<{ ok: true; texto: string } | { ok: false; erro: string }> {
  /* Teto de saída curto de propósito: resposta de WhatsApp é curta, e sem
   * teto o modelo escreve parágrafos que ninguém lê no celular. */
  const MAX_TOKENS = 400;

  try {
    if (chave.provedor === "anthropic") {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": chave.chave,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: modelo,
          max_tokens: MAX_TOKENS,
          system: instrucoes,
          messages: mensagens.map((m) => ({
            role: m.de === "cliente" ? "user" : "assistant",
            content: m.texto,
          })),
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!r.ok) return { ok: false, erro: `Anthropic respondeu HTTP ${r.status}` };
      const j: any = await r.json();
      const texto = j?.content?.find((c: any) => c.type === "text")?.text?.trim();
      return texto ? { ok: true, texto } : { ok: false, erro: "A IA devolveu resposta vazia." };
    }

    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${chave.chave}` },
      body: JSON.stringify({
        model: modelo,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: "system", content: instrucoes },
          ...mensagens.map((m) => ({
            role: m.de === "cliente" ? "user" : "assistant",
            content: m.texto,
          })),
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!r.ok) return { ok: false, erro: `OpenAI respondeu HTTP ${r.status}` };
    const j: any = await r.json();
    const texto = j?.choices?.[0]?.message?.content?.trim();
    return texto ? { ok: true, texto } : { ok: false, erro: "A IA devolveu resposta vazia." };
  } catch (erro) {
    return { ok: false, erro: `Falha ao falar com a IA: ${String(erro).slice(0, 120)}` };
  }
}

/**
 * O caminho inteiro: da mensagem recebida à resposta na fila.
 *
 * Nunca lança. Chamado de dentro do recebimento de mensagem, e uma exceção
 * aqui faria a mensagem do cliente se perder — o que é muito pior do que o
 * agente ficar calado.
 */
export async function responderSePuder(
  env: Env, conversationId: string, base: string,
): Promise<{ respondeu: boolean; motivo: string }> {
  try {
    const pode = await podeResponder(env, conversationId);
    if (!pode.ok) return { respondeu: false, motivo: EXPLICACAO[pode.motivo] };

    const { agente } = pode;
    const chave = await chaveDaIa(env, agente.modelo);
    if (!chave) return { respondeu: false, motivo: EXPLICACAO.sem_chave_de_ia };

    const contexto = await contextoDaConversa(env, conversationId);
    if (!contexto.telefone) return { respondeu: false, motivo: "A conversa não tem número." };

    const instrucoes = await montarPrompt(env, agente, contexto, base);
    const resposta = await pedirResposta(agente.modelo, chave, instrucoes, contexto.mensagens);
    if (!resposta.ok) return { respondeu: false, motivo: resposta.erro };

    const agoraIso = new Date().toISOString();
    const outboxId = crypto.randomUUID();

    /* Entra pela PORTA, não direto na fila.
     *
     * Este era o caminho mais perigoso de todos os que escreviam por fora:
     * é a agente respondendo CLIENTE, que é exatamente o tipo de mensagem
     * que a Meta conta para restringir um número. O ritmo ("digitando",
     * intervalo) o gateway já dava; o teto, o horário e a rajada, não.
     *
     * Agente que responde no mesmo segundo, sempre, é o padrão que o
     * WhatsApp reconhece como robô. */
    const naFila = await enfileirar(env, {
      conversaId: conversationId,
      telefone: contexto.telefone,
      texto: resposta.texto,
      origem: "agente",
      outboxId,
    });

    /* Recusada, ela NÃO diz que respondeu: o motivo vai para quem chamou,
     * senão "não saiu" fica indistinguível de defeito. */
    if (!naFila.enfileirou) {
      return { respondeu: false, motivo: `Não enviei: ${naFila.motivo}.` };
    }
    await env.DB.prepare(
      "UPDATE conversations SET current_agent = ?, updated_at = ? WHERE id = ?",
    ).bind(agente.nome, agoraIso, conversationId).run();

    return { respondeu: true, motivo: `${agente.nome} respondeu.` };
  } catch (erro) {
    console.error("[agente] falhou:", String(erro).slice(0, 200));
    return { respondeu: false, motivo: "Erro interno do agente." };
  }
}
