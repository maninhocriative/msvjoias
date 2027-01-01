import type { Env } from "../types";
import type { AuthPrincipal } from "../middleware/auth";
import { jsonResponse } from "../http/cors";
import { urlDaImagem } from "../catalogo/card";

/**
 * Agentes de IA — no D1, na Cloudflare.
 *
 * Decidido com o Thiago: o agente roda perto de onde a conversa acontece, e
 * lê o que entra de agora em diante. O histórico antigo fica no Supabase
 * para consulta em campanha, não como memória do agente.
 */

const agora = () => new Date().toISOString();

type LinhaAgente = {
  id: string; nome: string; papel: string | null; foto_key: string | null; foto_corpo_key: string | null;
  modelo: string; instrucoes: string | null; ativo: number;
  limite_conversas: number; criado_por: string | null;
  created_at: string; updated_at: string;
};

function montar(l: LinhaAgente, base: string) {
  return {
    id: l.id,
    nome: l.nome,
    papel: l.papel,
    /* A URL da foto nasce aqui, derivada da chave. Guardar a URL pronta faz
     * troca de foto não valer nos lugares que já copiaram o endereço — foi
     * o que deixou cards de produto sem imagem. */
    foto: urlDaImagem(base, l.foto_key),
    /* A de corpo inteiro, com fundo transparente, para o card usar como
     * figura. Recortes diferentes para usos diferentes: retrato em círculo
     * funciona, corpo inteiro em círculo vira borrão. */
    fotoCorpo: urlDaImagem(base, l.foto_corpo_key),
    modelo: l.modelo,
    instrucoes: l.instrucoes,
    ativo: Boolean(l.ativo),
    limite_conversas: Number(l.limite_conversas ?? 0),
    criado_por: l.criado_por,
    atualizado_em: l.updated_at,
  };
}

/** GET /agentes */
export async function handleListarAgentes(env: Env, request: Request): Promise<Response> {
  const base = new URL(request.url).origin;
  const { results } = await env.DB.prepare(
    "SELECT * FROM agents ORDER BY ativo DESC, nome",
  ).all<LinhaAgente>();

  /* Quantas conversas cada agente está atendendo agora. Agente ligado sem
   * conversa nenhuma pode ser sinal de que ninguém o está acionando — e
   * isso não aparece se a tela mostrar só ligado/desligado. */
  const { results: usos } = await env.DB.prepare(
    `SELECT current_agent AS agente, COUNT(*) AS conversas
       FROM conversations
      WHERE current_agent IS NOT NULL AND current_agent != 'human'
      GROUP BY current_agent`,
  ).all<any>();
  const porNome = new Map((usos ?? []).map((u: any) => [u.agente, Number(u.conversas)]));

  /* Quantas memórias cada um tem valendo, e quantas esperam revisão.
   *
   * Vai no card porque é o número que diz se o agente está pronto: ligado
   * sem nenhuma memória quer dizer que a IA vai decidir sozinha o que
   * prometer ao cliente. Memória sem agente (fato e regra) vale para todos. */
  const { results: mem } = await env.DB.prepare(
    `SELECT agent_id, SUM(revisado = 1) AS valendo, SUM(revisado = 0) AS a_revisar
       FROM agent_memories GROUP BY agent_id`,
  ).all<any>();

  const deTodos = (mem ?? []).find((m: any) => m.agent_id === null);
  const porAgente = new Map((mem ?? []).filter((m: any) => m.agent_id).map((m: any) => [m.agent_id, m]));

  return jsonResponse({
    agentes: (results ?? []).map((l) => {
      const proprio = porAgente.get(l.id);
      return {
        ...montar(l, base),
        conversas_agora: porNome.get(l.nome) ?? 0,
        memorias: Number(deTodos?.valendo ?? 0) + Number(proprio?.valendo ?? 0),
        memorias_a_revisar: Number(deTodos?.a_revisar ?? 0) + Number(proprio?.a_revisar ?? 0),
      };
    }),
  });
}

/** POST /agentes — cria. Nasce desligado, sempre. */
export async function handleCriarAgente(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const nome = String(corpo.nome ?? "").trim();
  if (!nome) return jsonResponse({ error: "Informe o nome do agente." }, { status: 422 });

  const jaExiste = await env.DB.prepare("SELECT id FROM agents WHERE nome = ?").bind(nome).first();
  if (jaExiste) return jsonResponse({ error: `Já existe um agente chamado "${nome}".` }, { status: 409 });

  const id = crypto.randomUUID();
  const ts = agora();
  await env.DB.prepare(
    `INSERT INTO agents (id, nome, papel, foto_key, modelo, instrucoes, ativo,
                         limite_conversas, atende_cliente, criado_por, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
  ).bind(
    id, nome, String(corpo.papel ?? "").trim() || null,
    String(corpo.foto_key ?? "").trim() || null,
    String(corpo.modelo ?? "gpt-4.1-mini").trim(),
    String(corpo.instrucoes ?? "").trim() || null,
    Math.max(0, Math.round(Number(corpo.limite_conversas ?? 0))),
    /* Agente pessoal fica FORA da fila por construcao, nao por instrucao:
     * "nao atenda cliente" escrito no texto e recomendacao que o modelo
     * segue quase sempre -- e quase sempre nao serve quando errar custa uma
     * cliente da loja recebendo o tom errado. */
    corpo.atende_cliente === false ? 0 : 1,
    principal.email || principal.id, ts, ts,
  ).run();

  const base = new URL(request.url).origin;
  const criado = await env.DB.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<LinhaAgente>();
  return jsonResponse({
    agente: criado ? montar(criado, base) : null,
    aviso: "Criado desligado. Ligue quando as instruções estiverem prontas.",
  }, { status: 201 });
}

/** PATCH /agentes/:id */
export async function handleAtualizarAgente(
  env: Env, id: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const campos: string[] = [];
  const params: unknown[] = [];
  const mapa: Record<string, string> = {
    nome: "nome", papel: "papel", foto_key: "foto_key", foto_corpo_key: "foto_corpo_key",
    modelo: "modelo", instrucoes: "instrucoes",
  };
  for (const [chave, coluna] of Object.entries(mapa)) {
    if (corpo[chave] !== undefined) {
      campos.push(`${coluna} = ?`);
      params.push(String(corpo[chave]).trim() || null);
    }
  }
  if (corpo.ativo !== undefined) { campos.push("ativo = ?"); params.push(corpo.ativo ? 1 : 0); }
  if (corpo.limite_conversas !== undefined) {
    campos.push("limite_conversas = ?");
    params.push(Math.max(0, Math.round(Number(corpo.limite_conversas))));
  }
  if (!campos.length) return jsonResponse({ error: "Nada para atualizar." }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(agora(), id);

  await env.DB.prepare(`UPDATE agents SET ${campos.join(", ")} WHERE id = ?`)
    .bind(...(params as any[])).run();

  const base = new URL(request.url).origin;
  const atual = await env.DB.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<LinhaAgente>();
  if (!atual) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });
  return jsonResponse({ agente: montar(atual, base) });
}

/** DELETE /agentes/:id */
export async function handleApagarAgente(env: Env, id: string): Promise<Response> {
  const a = await env.DB.prepare("SELECT nome, ativo FROM agents WHERE id = ?")
    .bind(id).first<{ nome: string; ativo: number }>();
  if (!a) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  /* Agente ligado não é apagado de primeira: pode estar no meio de uma
   * conversa, e sumir calado deixaria o cliente falando sozinho. */
  if (a.ativo) {
    return jsonResponse(
      { error: `"${a.nome}" está ligado. Desligue antes de apagar.` },
      { status: 409 },
    );
  }

  await env.DB.prepare("DELETE FROM agents WHERE id = ?").bind(id).run();
  return jsonResponse({ ok: true, nome: a.nome });
}

/* ===================== memórias ===================== */

import { apresentacao, textoDeIdentidade, lembrar, memoriasAtivas, type Tipo } from "../agentes/memoria";

/** GET /agentes/:id/memorias — tudo, inclusive o que espera revisão. */
export async function handleListarMemorias(env: Env, agenteId: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.tipo, m.conteudo, m.customer_id, m.origem, m.revisado, m.interno, m.fundamental,
            m.criado_por, m.created_at, c.name AS cliente_nome
       FROM agent_memories m
       LEFT JOIN customers c ON c.id = m.customer_id
      WHERE m.agent_id IS NULL OR m.agent_id = ?
      ORDER BY m.revisado, m.created_at DESC`,
  ).bind(agenteId).all();

  const linhas = results ?? [];
  return jsonResponse({
    memorias: linhas,
    /* O que espera revisão vem separado: é a fila de trabalho de quem cuida
     * do agente, e some no meio da lista se não for destacada. */
    aRevisar: linhas.filter((m: any) => m.revisado === 0).length,
  });
}

/** POST /agentes/:id/memorias — a pessoa escreve; já vale. */
export async function handleCriarMemoria(
  env: Env, agenteId: string, request: Request, quem: string,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as {
    tipo?: string; conteudo?: string; customer_id?: string | null;
    interno?: boolean; fundamental?: boolean;
  };

  const tipos: Tipo[] = ["fato", "regra", "aprendizado", "cliente"];
  const tipo = tipos.includes(corpo.tipo as Tipo) ? (corpo.tipo as Tipo) : "fato";

  if (tipo === "cliente" && !corpo.customer_id) {
    return jsonResponse({ error: "Memória de cliente precisa do cliente." }, { status: 400 });
  }

  try {
    const r = await lembrar(env, {
      /* Fato e regra valem para todo agente: o endereço da loja não muda
       * conforme quem atende, e copiar por agente faz as cópias
       * envelhecerem em ritmos diferentes. */
      /* Identidade é a exceção, e não é detalhe: ela diz QUEM o agente é e
       * a quem pertence. Compartilhada, o vínculo escrito para um vale para
       * todos — foi o que aconteceu aqui: uma agente pessoal nasceu já
       * sabendo o que era para ser só da agente de loja. */
      agentId: corpo.fundamental === true
        ? agenteId
        : tipo === "fato" || tipo === "regra" ? null : agenteId,
      tipo,
      conteudo: String(corpo.conteudo ?? ""),
      customerId: corpo.customer_id ?? null,
      origem: "pessoa",
      interno: corpo.interno === true || corpo.fundamental === true,
      /* Fundamental é sempre interna: identidade e vínculo não se contam ao
       * cliente, e marcar uma sem a outra seria um descuido fácil. */
      fundamental: corpo.fundamental === true,
      criadoPor: quem,
    });
    return jsonResponse({ ok: true, id: r.id });
  } catch (erro) {
    return jsonResponse({ error: erro instanceof Error ? erro.message : "Falhou" }, { status: 400 });
  }
}

/** PATCH /agentes/memorias/:id — aprovar o que o agente anotou, ou editar. */
export async function handleRevisarMemoria(
  env: Env, memoriaId: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as { revisado?: boolean; conteudo?: string };
  const campos: string[] = [];
  const valores: unknown[] = [];

  if (typeof corpo.revisado === "boolean") { campos.push("revisado = ?"); valores.push(corpo.revisado ? 1 : 0); }
  if (typeof corpo.conteudo === "string") {
    const texto = corpo.conteudo.trim();
    if (!texto) return jsonResponse({ error: "Memória vazia." }, { status: 400 });
    campos.push("conteudo = ?"); valores.push(texto.slice(0, 2000));
  }
  if (campos.length === 0) return jsonResponse({ error: "Nada a mudar." }, { status: 400 });

  campos.push("updated_at = ?"); valores.push(new Date().toISOString());
  valores.push(memoriaId);

  await env.DB.prepare(`UPDATE agent_memories SET ${campos.join(", ")} WHERE id = ?`).bind(...valores).run();
  return jsonResponse({ ok: true });
}

/** DELETE /agentes/memorias/:id */
export async function handleApagarMemoria(
  env: Env, memoriaId: string, confirmou: boolean,
): Promise<Response> {
  const linha = await env.DB.prepare(
    "SELECT fundamental, conteudo FROM agent_memories WHERE id = ?",
  ).bind(memoriaId).first<{ fundamental: number; conteudo: string }>();

  if (!linha) return jsonResponse({ ok: true, jaNaoExistia: true });

  /* Apagar uma regra de desconto custa uma venda. Apagar o vínculo faz a
   * agente responder a qualquer um como se fosse o dono — por isso este
   * exige um segundo gesto, e não só o clique na lixeira. */
  if (linha.fundamental && !confirmou) {
    return jsonResponse({
      error: "Esta memória define quem a agente é e a quem ela responde. " +
        "Para apagar, confirme: a agente passa a tratar qualquer pessoa como trata você.",
      exigeConfirmacao: true,
      conteudo: linha.conteudo,
    }, { status: 409 });
  }

  await env.DB.prepare("DELETE FROM agent_memories WHERE id = ?").bind(memoriaId).run();
  return jsonResponse({ ok: true });
}

/** GET /agentes/:id/prompt — o que o conector vai ler, para conferir na tela. */
export async function handleVerPrompt(env: Env, agenteId: string): Promise<Response> {
  const agente = await env.DB.prepare(
    "SELECT nome, papel, instrucoes FROM agents WHERE id = ?",
  ).bind(agenteId).first<{ nome: string; papel: string | null; instrucoes: string | null }>();

  if (!agente) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  const memorias = await memoriasAtivas(env, agenteId);
  const { comoTexto } = await import("../agentes/memoria");

  return jsonResponse({
    texto: [
      textoDeIdentidade(memorias),
      "",
      apresentacao(agente.nome, agente.papel, agente.instrucoes),
      "",
      agente.instrucoes?.trim() || "",
      "",
      comoTexto(memorias),
    ].join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    memorias: memorias.length,
  });
}
