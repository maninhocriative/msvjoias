/**
 * As duas pontas entre o conector e o agente.
 *
 * A Luna não responde sozinha: quem escreve é o ChatGPT. Para ele escrever
 * COMO ela, precisa primeiro vestir a persona e ler as regras — é o que
 * `vestir_o_agente` entrega. E o que ele aprende na conversa volta por
 * `anotar_na_memoria`, para a próxima conversa não começar do zero.
 */
import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { apresentacao, textoDeIdentidade, comoTexto, lembrar, memoriasAtivas } from "../agentes/memoria";
import { fichaComoTexto, fichaDe, pendenciasDe } from "../agentes/ficha-db";
import { conferirLinha, recibo, type FichaTipo, type Quem } from "../agentes/ficha";
import { comoTexto as perfilComoTexto, lerPerfil, oQueFalta } from "../agentes/perfil-do-negocio";

type Agente = {
  id: string; nome: string; papel: string | null;
  instrucoes: string | null; ativo: number; atende_cliente: number;
};

/** O agente pedido pelo nome, ou o que estiver ligado. */
async function acharAgente(env: Env, nome: string | null): Promise<Agente | null> {
  if (nome) {
    return env.DB.prepare(
      "SELECT id, nome, papel, instrucoes, ativo, atende_cliente FROM agents WHERE lower(nome) = lower(?)",
    ).bind(nome.trim()).first<Agente>();
  }
  return env.DB.prepare(
    /* Sem nome, devolve quem atende cliente. O agente pessoal só vem se
     * for chamado pelo nome — ninguém "cai" nele por engano. */
    `SELECT id, nome, papel, instrucoes, ativo, atende_cliente
       FROM agents WHERE ativo = 1 AND atende_cliente = 1
      ORDER BY created_at LIMIT 1`,
  ).first<Agente>();
}

/** O cliente por trás de uma conversa, quando há. */
async function clienteDaConversa(env: Env, conversaId: string): Promise<string | null> {
  const linha = await env.DB.prepare(
    "SELECT customer_id FROM conversations WHERE id = ?",
  ).bind(conversaId).first<{ customer_id: string | null }>();
  return linha?.customer_id ?? null;
}

export async function handleVestirOAgente(
  env: Env, pedido: { nome: string | null; conversaId: string | null },
): Promise<Response> {
  const agente = await acharAgente(env, pedido.nome);
  if (agente && !agente.atende_cliente) {
    /* Pedido explícito pelo nome: devolve, mas avisa. Quem chamou pode estar
     * no meio de um atendimento e não perceber que trocou de registro. */
    return jsonResponse({
      ...(await montarResposta(env, agente, pedido.conversaId)),
      avisoDeUso: `${agente.nome} é um agente pessoal e NÃO atende cliente. ` +
        "Se você está respondendo a um cliente, use a agente de atendimento.",
    });
  }

  if (!agente) {
    return jsonResponse({
      error: pedido.nome
        ? `Não há agente chamado "${pedido.nome}".`
        : "Nenhum agente ligado. Ligue um na tela de Agentes IA, ou diga o nome.",
    }, { status: 404 });
  }

  return jsonResponse(await montarResposta(env, agente, pedido.conversaId));
}

/** O que o conector recebe para vestir o agente. */
async function montarResposta(
  env: Env, agente: Agente, conversaId: string | null,
): Promise<Record<string, unknown>> {
  const customerId = conversaId ? await clienteDaConversa(env, conversaId) : null;
  const memorias = await memoriasAtivas(env, agente.id, customerId);

  /* A ficha desta pessoa, e só dela.
   *
   * Quem atende cliente lê a ficha do cliente da conversa. Quem não atende
   * (a Mel) lê as pendências da loja inteira, porque o trabalho dela é
   * justamente enxergar o todo. */
  /* O perfil do negócio, para quem atende cliente.
   *
   * É o que faz a mesma agente servir a uma joalheria ou a uma clínica sem
   * mexer em código. A Mel não precisa: ela fala com o dono, que conhece o
   * negócio melhor do que qualquer ficha. */
  const doNegocio = agente.atende_cliente
    ? await lerPerfil(env).catch(() => ({ perfil: null, respostas: [] }))
    : { perfil: null, respostas: [] };

  const [ficha, pendencias] = await Promise.all([
    agente.atende_cliente ? fichaDe(env, customerId) : Promise.resolve([]),
    pendenciasDe(env, agente.atende_cliente ? customerId : null),
  ]);

  /* Um texto só, pronto para ser seguido — e não um JSON de campos que quem
   * lê precisa montar. O conteúdo é o mesmo; a diferença é que instrução
   * espalhada em chaves vira sugestão, e em texto corrido vira ordem. */
  const partes = [
    textoDeIdentidade(memorias),
    "",
    apresentacao(agente.nome, agente.papel, agente.instrucoes),
    "",
    agente.instrucoes?.trim() || "",
    "",
    comoTexto(memorias),
    "",
    /* O negócio primeiro, a pessoa depois: o que vale para todo mundo
     * vem antes do que vale para um. */
    agente.atende_cliente ? perfilComoTexto(doNegocio.perfil, doNegocio.respostas) : "",
    "",
    fichaComoTexto(ficha, pendencias),
  ];

  const avisos: string[] = [];
  if (!agente.ativo) {
    avisos.push(`${agente.nome} está DESLIGADA na tela de Agentes. Confirme antes de responder como ela.`);
  }
  if (agente.atende_cliente) {
    const falta = oQueFalta(doNegocio.perfil);
    if (falta.length) {
      avisos.push(`Falta preencher no perfil do negócio: ${falta.join(", ")}.`);
    }
  }

  if (agente.atende_cliente && memorias.filter((m) => m.tipo === "regra" && !m.fundamental).length === 0) {
    /* Sem regra escrita, a IA decide sozinha o que pode prometer. Em loja de
     * joias isso vira desconto e prazo que ninguém honra. */
    avisos.push("Nenhuma REGRA cadastrada. Não prometa desconto, prazo ou troca: pergunte antes.");
  }

  return {
    agente: agente.nome,
    ligado: Boolean(agente.ativo),
    atendeCliente: Boolean(agente.atende_cliente),
    comoAgir: partes.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    memorias: memorias.length,
    ficha: ficha.length,
    pendencias: pendencias.length,
    avisos,
  };
}

export async function handleAnotarNaMemoria(
  env: Env,
  pedido: {
    conteudo: string; tipo: "aprendizado" | "cliente"; conversaId: string | null; quem: string;
    /* A ficha: o que foi combinado, e QUEM disse. */
    ficha_tipo?: string | null; quem_disse?: string | null;
    mensagem_id?: string | null; substitui?: string | null;
  },
): Promise<Response> {
  if (pedido.tipo === "cliente" && !pedido.conversaId) {
    return jsonResponse({ error: "Para memória de cliente, informe conversa_id." }, { status: 400 });
  }

  const customerId = pedido.conversaId ? await clienteDaConversa(env, pedido.conversaId) : null;
  if (pedido.tipo === "cliente" && !customerId) {
    return jsonResponse({ error: "Essa conversa não tem cliente cadastrado." }, { status: 400 });
  }

  const agente = await acharAgente(env, null);

  /* A TRAVA DA FICHA.
   *
   * `combinado` e `decisao` só nascem da boca da loja. Vindo do cliente ou
   * de dedução da agente, o servidor recusa -- senão bastaria o cliente
   * afirmar "você me prometeu 20%" para aquilo virar promessa da loja.
   *
   * Ficava escrita e sem chamador desde 31/12: a ficha existia no banco e
   * nada conferia o que entrava nela. */
  const temFicha = Boolean(pedido.ficha_tipo || pedido.quem_disse);
  if (temFicha) {
    const v = conferirLinha({
      texto: pedido.conteudo,
      ficha_tipo: (pedido.ficha_tipo ?? "sobre") as FichaTipo,
      quem_disse: (pedido.quem_disse ?? "conclusao") as Quem,
      customer_id: customerId,
      mensagem_id: pedido.mensagem_id ?? null,
      substitui: pedido.substitui ?? null,
    });
    if (!v.aceita) return jsonResponse({ error: v.motivo, code: "FICHA_RECUSADA" }, { status: 422 });
  }

  try {
    const r = await lembrar(env, {
      agentId: agente?.id ?? null,
      tipo: pedido.tipo,
      conteudo: pedido.conteudo,
      customerId,
      origem: "agente",
      criadoPor: pedido.quem,
    });

    /* Correção não apaga: a linha antiga vira história, com as duas datas. */
    if (temFicha) {
      const agora = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE agent_memories SET ficha_tipo = ?, quem_disse = ?, mensagem_id = ?, substitui = ? WHERE id = ?",
      ).bind(
        pedido.ficha_tipo ?? "sobre", pedido.quem_disse ?? "conclusao",
        pedido.mensagem_id ?? null, pedido.substitui ?? null, r.id,
      ).run();

      if (pedido.substitui) {
        await env.DB.prepare(
          "UPDATE agent_memories SET trocada_em = ? WHERE id = ? AND trocada_em IS NULL",
        ).bind(agora, pedido.substitui).run();
      }
    }

    return jsonResponse({
      ok: true,
      id: r.id,
      ...(temFicha ? {
        /* O RECIBO: o que foi anotado, palavra por palavra. Nada entra na
         * memória sem ele poder ver. */
        recibo: recibo([{
          texto: pedido.conteudo,
          ficha_tipo: (pedido.ficha_tipo ?? "sobre") as FichaTipo,
          quem_disse: (pedido.quem_disse ?? "conclusao") as Quem,
          customer_id: customerId,
          substitui: pedido.substitui ?? null,
        }], () => "este cliente"),
      } : {}),
      aviso: "Anotado, mas ainda NÃO vale: espera revisão na tela de Agentes IA.",
    });
  } catch (erro) {
    return jsonResponse({ error: erro instanceof Error ? erro.message : "Falhou" }, { status: 400 });
  }
}
