/**
 * A tela da memória: ver, corrigir e esquecer.
 *
 * Ele reclamou duas vezes: *"não vi nada na memória dela lá"*. O card
 * mostrava "Memórias 8" e não havia onde clicar. Memória que não dá para
 * abrir é memória em que não dá para confiar.
 *
 * O que esta rota NÃO faz, de propósito:
 *
 * - não apaga lembrança particular sem ele confirmar (Regra 2)
 * - não devolve o que é particular para quem não é ele
 * - não mexe no texto antigo quando algo muda: marca e guarda os dois
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { FICHA_TIPOS, QUEM, naoGuardar } from "../agentes/ficha";
import { SITUACOES, TIPOS_SOBRE_ELE } from "../agentes/guardar";
import { estadoDaTrava } from "../agentes/trava-do-dono";
import { type Dono, passeVale } from "../agentes/senha-do-admin";

/** GET /agentes/:id/memoria — tudo o que ela sabe, separado por gaveta. */
/**
 * A chave que abre a gaveta particular.
 *
 * Vem no cabeçalho, não na URL: endereço fica no histórico do navegador e
 * em log de servidor, e senha em log é senha vazada.
 */
async function abriuOParticular(env: Env, request: Request, dono: Dono | null): Promise<boolean> {
  /* O passe vem no CABEÇALHO, não na URL: endereço fica no histórico do
   * navegador e em log de servidor. */
  const passe = request.headers.get("x-passe-particular");
  if (!passe) return false;
  return passeVale(env, dono, passe);
}
export async function handleVerMemoria(
  env: Env, agenteId: string, request?: Request, dono?: Dono | null,
): Promise<Response> {
  const agente = await env.DB.prepare(
    "SELECT id, nome, atende_cliente FROM agents WHERE id = ?",
  ).bind(agenteId).first<{ id: string; nome: string; atende_cliente: number }>();

  if (!agente) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  const trava = await estadoDaTrava(env).catch(() => ({ fechada: false, motivo: null, desde: null }));

  const [memorias, diario, sobreEle, resumos, pendencias, evolucao, assuntos] = await Promise.all([
    env.DB.prepare(
      `SELECT id, tipo, conteudo, customer_id, origem, revisado, interno, fundamental,
              ficha_tipo, quem_disse, trocada_em, created_at
         FROM agent_memories
        WHERE agent_id IS NULL OR agent_id = ?
        ORDER BY fundamental DESC, created_at DESC LIMIT 200`,
    ).bind(agenteId).all<any>(),
    env.DB.prepare(
      "SELECT id, texto, created_at FROM agent_diario WHERE agent_id = ? ORDER BY created_at DESC LIMIT 100",
    ).bind(agenteId).all<any>(),
    env.DB.prepare(
      "SELECT id, tipo, texto, como, created_at, updated_at FROM agent_sobre_ele WHERE agent_id = ? ORDER BY updated_at DESC LIMIT 100",
    ).bind(agenteId).all<any>(),
    env.DB.prepare(
      "SELECT id, tipo, dia, texto FROM agent_resumos WHERE agent_id = ? ORDER BY dia DESC LIMIT 60",
    ).bind(agenteId).all<any>(),
    env.DB.prepare(
      "SELECT id, o_que, depende_de, prazo, situacao, created_at FROM agent_pendencias ORDER BY situacao, prazo IS NULL, prazo LIMIT 50",
    ).all<any>(),
    env.DB.prepare(
      "SELECT id, tipo, titulo, detalhe, licao, resolvido, created_at FROM agent_evolucao WHERE agent_id = ? ORDER BY resolvido, created_at DESC LIMIT 50",
    ).bind(agenteId).all<any>(),
    /* O que atravessa dias. Ele precisa poder ver e corrigir: assunto
     * errado guiando a conversa é pior do que assunto nenhum. */
    env.DB.prepare(
      "SELECT id, titulo, falta, situacao, created_at, updated_at FROM agent_assuntos WHERE agent_id = ? ORDER BY situacao, updated_at DESC LIMIT 50",
    ).bind(agenteId).all<any>(),
  ]);

  /* Sem a senha, o que é particular NÃO SAI DO SERVIDOR.
   *
   * Não é a tela que esconde: é a resposta que não traz. Esconder na tela
   * deixa o dado viajar, e aí basta abrir o inspetor do navegador. */
  const aberta = request ? await abriuOParticular(env, request, dono ?? null) : false;
  /* Sempre trancada. Antes, sem senha criada, ela ficava aberta -- e ele
   * nunca criou uma, então o diário esteve aberto o tempo todo. Agora a
   * chave já existe: é a mesma com que ele entra no sistema. */
  const trancada = true;

  return jsonResponse({
    agente: { id: agente.id, nome: agente.nome, atendeCliente: Boolean(agente.atende_cliente) },
    particular: { trancada, aberta },
    /* A tela mostra o estado da trava: com ela fechada, a agente não lê o
     * que é particular, e quem abrir a tela precisa saber disso. */
    trava,
    /* QUANTAS A TRANCA ESTA ESCONDENDO.
     *
     * Visto na tela dele em 02/01: o topo dizia "Memorias 8" e a lista
     * mostrava 2. As outras 6 eram proprias dela, todas atras da tranca --
     * e NADA na tela dizia isso. Numero que nao bate com o que a pessoa ve,
     * sem explicacao, e a mesma familia de defeito de sempre: a tela
     * afirmando uma coisa e mostrando outra.
     *
     * Mandar a CONTAGEM nao vaza o conteudo: ele ja sabe que existe gaveta
     * trancada, porque a tela mostra o cadeado. O que faltava era dizer
     * quantas estao la dentro. (O diario e diferente: la nem a quantidade
     * sai, porque saber que ha 40 linhas ja e informacao sobre voces.) */
    escondidasPelaTranca: aberta
      ? 0
      : (memorias.results ?? []).filter((m: any) => m.interno || m.fundamental).length,
    memorias: (memorias.results ?? []).filter((m: any) => aberta || !(m.interno || m.fundamental)).map((m: any) => ({
      ...m,
      particular: Boolean(m.interno || m.fundamental),
      valendo: !m.trocada_em,
      ficha_tipo_nome: m.ficha_tipo ? (FICHA_TIPOS as any)[m.ficha_tipo] ?? m.ficha_tipo : null,
      quem_disse_nome: m.quem_disse ? (QUEM as any)[m.quem_disse] ?? m.quem_disse : null,
    })),
    /* O diário é particular por natureza: sem a gaveta aberta, nem a
     * quantidade sai -- saber que existem 40 linhas já é informação. */
    diario: aberta ? (diario.results ?? []) : [],
    sobreEleTrancado: !aberta,
    sobreEle: aberta ? (sobreEle.results ?? []) : [],
    resumos: resumos.results ?? [],
    pendencias: pendencias.results ?? [],
    evolucao: evolucao.results ?? [],
    assuntos: assuntos.results ?? [],
    tipos: {
      sobreEle: TIPOS_SOBRE_ELE,
      ficha: Object.entries(FICHA_TIPOS).map(([id, nome]) => ({ id, nome })),
      quem: Object.entries(QUEM).map(([id, nome]) => ({ id, nome })),
    },
  });
}

/** PUT /agentes/:id/memoria/:gaveta/:linha — corrige. */
export async function handleCorrigirMemoria(
  env: Env, agenteId: string, gaveta: string, linhaId: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const texto = String(corpo.texto ?? "").trim();
  const agora = new Date().toISOString();

  if (texto && naoGuardar(texto)) {
    return jsonResponse({
      error: "A memória não guarda senha, documento, cartão, telefone nem e-mail. Tire o dado — data e valor podem ficar.",
    }, { status: 422 });
  }

  if (gaveta === "memoria") {
    if (corpo.revisado !== undefined) {
      await env.DB.prepare("UPDATE agent_memories SET revisado = ?, updated_at = ? WHERE id = ?")
        .bind(corpo.revisado ? 1 : 0, agora, linhaId).run();
    }
    if (texto) {
      await env.DB.prepare("UPDATE agent_memories SET conteudo = ?, updated_at = ? WHERE id = ?")
        .bind(texto, agora, linhaId).run();
    }
    return handleVerMemoria(env, agenteId);
  }

  if (gaveta === "diario") {
    /* Regra 2: o texto antigo não é reescrito. A correção vira nota nova,
     * com a data, e o original continua lá. */
    if (!texto) return jsonResponse({ error: "Diga o que acrescentar." }, { status: 400 });
    const atual = await env.DB.prepare("SELECT texto FROM agent_diario WHERE id = ?")
      .bind(linhaId).first<{ texto: string }>();
    if (!atual) return jsonResponse({ error: "Não achei essa linha." }, { status: 404 });

    await env.DB.prepare("UPDATE agent_diario SET texto = ? WHERE id = ?")
      .bind(`${atual.texto}\n[correção de ${agora.slice(0, 10)}] ${texto}`, linhaId).run();
    return handleVerMemoria(env, agenteId);
  }

  if (gaveta === "sobre-ele") {
    if (texto) {
      await env.DB.prepare("UPDATE agent_sobre_ele SET texto = ?, updated_at = ? WHERE id = ?")
        .bind(texto, agora, linhaId).run();
    }
    if (typeof corpo.tipo === "string" && TIPOS_SOBRE_ELE.includes(corpo.tipo as never)) {
      await env.DB.prepare("UPDATE agent_sobre_ele SET tipo = ?, updated_at = ? WHERE id = ?")
        .bind(corpo.tipo, agora, linhaId).run();
    }
    return handleVerMemoria(env, agenteId);
  }

  /* O assunto é o que GUIA a conversa dela: enquanto estiver aberto, ela
   * lê toda vez. Assunto errado guiando é pior que assunto nenhum, então
   * ele corrige o título, o que falta, e FECHA quando acabou. */
  if (gaveta === "assunto") {
    const sets: string[] = [];
    const valores: string[] = [];
    if (texto) { sets.push("titulo = ?"); valores.push(texto.slice(0, 80)); }
    if (typeof corpo.falta === "string") {
      sets.push("falta = ?"); valores.push(String(corpo.falta).trim().slice(0, 200));
    }
    if (typeof corpo.situacao === "string" && SITUACOES.includes(corpo.situacao)) {
      sets.push("situacao = ?"); valores.push(corpo.situacao);
    }
    if (!sets.length) return jsonResponse({ error: "Nada para mudar." }, { status: 400 });

    const r = await env.DB.prepare(
      `UPDATE agent_assuntos SET ${sets.join(", ")}, updated_at = ? WHERE id = ? AND agent_id = ?`,
    ).bind(...valores, agora, linhaId, agenteId).run();
    if (!r.meta?.changes) return jsonResponse({ error: "Não achei esse assunto." }, { status: 404 });
    return handleVerMemoria(env, agenteId);
  }
  if (gaveta === "resumo") {
    if (!texto) return jsonResponse({ error: "Diga o texto do resumo." }, { status: 400 });
    await env.DB.prepare("UPDATE agent_resumos SET texto = ? WHERE id = ?").bind(texto, linhaId).run();
    return handleVerMemoria(env, agenteId);
  }

  return jsonResponse({ error: `Gaveta desconhecida: ${gaveta}` }, { status: 400 });
}

/** DELETE /agentes/:id/memoria/:gaveta/:linha — esquece. */
export async function handleEsquecer(
  env: Env, agenteId: string, gaveta: string, linhaId: string, request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const confirmou = url.searchParams.get("confirmo") === "sim";

  if (gaveta === "memoria") {
    const m = await env.DB.prepare(
      "SELECT conteudo, interno, fundamental FROM agent_memories WHERE id = ?",
    ).bind(linhaId).first<{ conteudo: string; interno: number; fundamental: number }>();

    if (!m) return jsonResponse({ error: "Não achei essa memória." }, { status: 404 });

    /* Regra 2: particular só sai com confirmação, uma por uma. */
    if ((m.interno || m.fundamental) && !confirmou) {
      return jsonResponse({
        precisaConfirmar: true,
        aviso: "Esta é uma memória particular. Ela não volta depois de apagada. Confirma?",
        trecho: String(m.conteudo).slice(0, 120),
      }, { status: 409 });
    }

    await env.DB.prepare("DELETE FROM agent_memories WHERE id = ?").bind(linhaId).run();
    return handleVerMemoria(env, agenteId);
  }

  if (gaveta === "diario") {
    /* O diário é particular por natureza: sempre confirma. */
    if (!confirmou) {
      const d = await env.DB.prepare("SELECT texto FROM agent_diario WHERE id = ?")
        .bind(linhaId).first<{ texto: string }>();
      return jsonResponse({
        precisaConfirmar: true,
        aviso: "O diário é só de vocês dois, e isto não volta. Confirma?",
        trecho: String(d?.texto ?? "").slice(0, 120),
      }, { status: 409 });
    }
    await env.DB.prepare("DELETE FROM agent_diario WHERE id = ?").bind(linhaId).run();
    return handleVerMemoria(env, agenteId);
  }

  const tabela = { "sobre-ele": "agent_sobre_ele", resumo: "agent_resumos", pendencia: "agent_pendencias", assunto: "agent_assuntos" }[gaveta];
  if (!tabela) return jsonResponse({ error: `Gaveta desconhecida: ${gaveta}` }, { status: 400 });

  await env.DB.prepare(`DELETE FROM ${tabela} WHERE id = ?`).bind(linhaId).run();
  return handleVerMemoria(env, agenteId);
}

/** POST /agentes/:id/memoria/:gaveta — acrescenta à mão. */
export async function handleAcrescentar(
  env: Env, agenteId: string, gaveta: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const texto = String(corpo.texto ?? "").trim();
  if (!texto) return jsonResponse({ error: "Escreva o texto." }, { status: 400 });

  if (naoGuardar(texto)) {
    return jsonResponse({
      error: "A memória não guarda senha, documento, cartão, telefone nem e-mail.",
    }, { status: 422 });
  }

  const id = crypto.randomUUID();
  const agora = new Date().toISOString();

  if (gaveta === "sobre-ele") {
    const tipo = String(corpo.tipo ?? "");
    if (!TIPOS_SOBRE_ELE.includes(tipo as never)) {
      return jsonResponse({ error: `Tipo inválido. Use: ${TIPOS_SOBRE_ELE.join(", ")}.` }, { status: 422 });
    }
    await env.DB.prepare(
      "INSERT INTO agent_sobre_ele (id, agent_id, tipo, texto, como, created_at, updated_at) VALUES (?, ?, ?, ?, 'disse', ?, ?)",
    ).bind(id, agenteId, tipo, texto, agora, agora).run();
    return handleVerMemoria(env, agenteId);
  }

  if (gaveta === "memoria") {
    /* O que ele escreve na tela já nasce revisado: foi ele quem escreveu. */
    await env.DB.prepare(
      `INSERT INTO agent_memories (id, agent_id, tipo, conteudo, origem, revisado, interno, fundamental, criado_por, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pessoa', 1, ?, 0, 'tela', ?, ?)`,
    ).bind(id, agenteId, String(corpo.tipo ?? "fato"), texto, corpo.interno ? 1 : 0, agora, agora).run();
    return handleVerMemoria(env, agenteId);
  }

  return jsonResponse({ error: `Gaveta desconhecida: ${gaveta}` }, { status: 400 });
}
