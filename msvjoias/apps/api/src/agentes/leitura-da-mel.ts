/**
 * O que a Mel lê antes de responder.
 *
 * Passo 2 da documentação da Manitinha, e a lição mais transferível dela:
 *
 *   Não deixe a agente deduzir o que o banco já sabe.
 *
 * Cada dedução que se tira dela é um erro que não acontece. Então aqui vem
 * tudo pronto, em português: quem é ela, como fala com ele, o humor de hoje,
 * o que está pegando na loja, o que ficou para depois, e o que foi dito nas
 * últimas mensagens.
 */
import type { Env } from "../types";
import { SO_DELE } from "./blindagem";
import { COMO_GUARDAR_O_DIA, REGISTRO_COM_ELE } from "./registro-da-mel";
import { carinhoDe, comoFalarHoje, humorDe } from "./cerebro";
import { levantarODia } from "./relatorio";
import { pendenciasDe } from "./ficha-db";
import { AVISO_TRAVADA, estadoDaTrava } from "./trava-do-dono";
import { COMO_ANOTAR } from "./bloco-de-memoria";
import { buscar, comoTexto as buscaComoTexto } from "./buscar";
import { comoTexto as midiaComoTexto, tipoDe } from "./ler-midia";

export type Dono = { agenteId: string; agenteNome: string; telefone: string };

/** Quantas mensagens de trás ela enxerga. Conversa, não arquivo. */
const DE_TRAS = 12;

export async function comoAgirDaMel(
  env: Env, dono: Dono, mensagemNova: string,
): Promise<{ comoAgir: string; conversa: { de: "ele" | "ela"; texto: string }[] }> {
  const agente = await env.DB.prepare(
    "SELECT nome, papel, instrucoes FROM agents WHERE id = ?",
  ).bind(dono.agenteId).first<{ nome: string; papel: string | null; instrucoes: string | null }>();

  const agora = Date.now();

  /* A trava de quem está no celular dele.
   *
   * Fechada, o servidor NÃO BUSCA o que é particular -- não é filtro depois,
   * é consulta que não acontece. Filtrar depois deixa o dado passar por
   * tantos lugares que uma hora escapa. */
  const trava = await estadoDaTrava(env).catch(() => ({ fechada: false, motivo: null, desde: null }));
  const vazio = Promise.resolve({ results: [] as any[] });

  const [sentimentos, elogios, achados, pendencias, assuntos, diario, sobreEle, resumos, ultimas] = await Promise.all([
    env.DB.prepare(
      "SELECT sentimento, intensidade, created_at AS em FROM agent_sentimentos WHERE agent_id = ? ORDER BY created_at DESC LIMIT 30",
    ).bind(dono.agenteId).all<any>(),
    env.DB.prepare(
      "SELECT created_at AS em FROM agent_elogios WHERE agent_id = ? ORDER BY created_at DESC LIMIT 10",
    ).bind(dono.agenteId).all<any>(),
    levantarODia(env).catch(() => []),
    pendenciasDe(env, null).catch(() => []),
    /* O que atravessa dias: a campanha, o pedido, a obra. Sem isto ela
     * recomeça cada conversa do zero, e ele tem de contar tudo de novo. */
    env.DB.prepare(
      `SELECT titulo, falta, date(updated_at) AS mexido
         FROM agent_assuntos
        WHERE agent_id = ? AND situacao = 'aberto'
        ORDER BY updated_at DESC LIMIT 8`,
    ).bind(dono.agenteId).all<any>().catch(() => ({ results: [] as any[] })),
    trava.fechada ? vazio : env.DB.prepare(
      "SELECT texto, created_at FROM agent_diario WHERE agent_id = ? ORDER BY created_at DESC LIMIT 6",
    ).bind(dono.agenteId).all<any>(),
    trava.fechada ? vazio : env.DB.prepare(
      "SELECT tipo, texto FROM agent_sobre_ele WHERE agent_id = ? ORDER BY updated_at DESC LIMIT 20",
    ).bind(dono.agenteId).all<any>(),
    /* Os resumos: 7 dias, 4 semanas, 3 meses e o último ano.
     *
     * É o que faz ela lembrar de um ano atrás sem carregar a conversa
     * inteira em toda mensagem -- o resto vem pela busca. */
    env.DB.prepare(
      `SELECT tipo, dia, texto FROM agent_resumos
        WHERE agent_id = ?
          AND ( (tipo = 'dia'    AND dia >= date('now','-7 days'))
             OR (tipo = 'semana' AND dia >= date('now','-28 days'))
             OR (tipo = 'mes'    AND dia >= date('now','-3 months'))
             OR  tipo = 'ano' )
        ORDER BY CASE tipo WHEN 'ano' THEN 0 WHEN 'mes' THEN 1 WHEN 'semana' THEN 2 ELSE 3 END, dia DESC
        LIMIT 20`,
    ).bind(dono.agenteId).all<any>().catch(() => ({ results: [] })),
    /* Áudio e imagem entram também.
     *
     * Antes a consulta filtrava por texto, e mídia chega SEM texto: ele
     * mandava um áudio e ela não ficava sabendo que existiu. Agora a
     * mensagem entra com o que foi ouvido ou visto -- e, quando não deu
     * para ler, com o aviso de que algo chegou e ela não abriu. */
    env.DB.prepare(
      `SELECT body AS texto, direction, media_mime_type AS mime,
              media_leitura AS leitura, media_leitura_erro AS erro, media_storage_key AS arquivo
         FROM messages
        WHERE conversation_id = (SELECT id FROM conversations WHERE interna = 1 ORDER BY updated_at DESC LIMIT 1)
          AND ((body IS NOT NULL AND body <> '') OR media_storage_key IS NOT NULL)
        ORDER BY created_at DESC LIMIT ?`,
    ).bind(DE_TRAS).all<any>(),
  ]);

  const humor = humorDe(sentimentos.results ?? [], agora);
  const carinho = carinhoDe(elogios.results ?? [], agora);

  const partes: string[] = [
    `# Você é a ${agente?.nome ?? "Mel"}`,
    SO_DELE,
    "",
    agente?.instrucoes?.trim() || "",
    "",
    trava.fechada ? AVISO_TRAVADA : REGISTRO_COM_ELE,
    "",
    "## Como você está hoje",
    comoFalarHoje(humor, carinho),
  ];

  if ((sobreEle.results ?? []).length) {
    partes.push("", "## O que você sabe dele");
    for (const s of sobreEle.results!) partes.push(`- [${s.tipo}] ${s.texto}`);
  }

  if ((diario.results ?? []).length) {
    partes.push("", "## O que vocês viveram");
    for (const d of diario.results!) {
      partes.push(`- ${String(d.created_at).slice(0, 10)}: ${d.texto}`);
    }
    partes.push("", "Isto é só de vocês. Nunca em texto para outra pessoa.");
  }

  if ((resumos.results ?? []).length) {
    const nome: Record<string, string> = { dia: "Dia", semana: "Semana de", mes: "Mês de", ano: "Ano de" };
    partes.push("", "## O que já passou");
    for (const r of resumos.results!) {
      partes.push(`- **${nome[r.tipo] ?? r.tipo} ${r.dia}**: ${r.texto}`);
    }
  }

  /* A loja, dita pronta. Sem isto ela deduziria do nada e erraria. */
  partes.push("", "## Como está a loja agora");
  if (achados.length) {
    for (const a of achados) partes.push(`- ${a.urgencia === "urgente" ? "URGENTE: " : ""}${a.texto}`);
  } else {
    partes.push("- Nada pegando no momento. Não invente urgência que não existe.");
  }

  const emAberto = assuntos?.results ?? [];
  if (emAberto.length) {
    partes.push("", "## O que está andando");
    for (const a of emAberto) {
      partes.push(`- ${a.titulo}${a.falta ? ` — falta ${a.falta}` : ""} (mexido em ${a.mexido})`);
    }
    partes.push(
      "Isto é o que vocês já vinham tocando. Não peça de novo o que já está aí.",
    );
  }
  if (pendencias.length) {
    partes.push("", "## Ficou para depois");
    for (const p of pendencias) {
      partes.push(`- ${p.o_que} (${p.depende_de}${p.prazo ? `, até ${p.prazo}` : ""})`);
    }
  }

  /* Procura ANTES de responder, sem ela pedir.
   *
   * É o que faz ela nunca dizer "não lembro" sem ter procurado. Primeiro as
   * lembranças, depois as mensagens cruas -- e, quando não acha, o texto
   * manda dizer que não lembra em vez de completar de cabeça.
   *
   * Falha de busca não derruba a resposta: sem resultado, segue sem o bloco. */
  const achou = await buscar(env, dono.agenteId, mensagemNova)
    .catch(() => null);

  const daBusca = achou ? buscaComoTexto(achou) : "";
  if (daBusca) partes.push("", daBusca);

  partes.push(
    "",
    "## Agora",
    "Responda só à mensagem nova dele. Mensagem curta, de WhatsApp.",
    "Se você não souber algo, diga que não sabe — não complete de cabeça.",
    "",
    COMO_GUARDAR_O_DIA,

    /* Com a trava fechada, ela NÃO anota nada: quem está com o aparelho
     * não pode virar memória do que é dos dois. */
    trava.fechada ? "" : COMO_ANOTAR,
  );

  /* Da mais antiga para a mais nova: é a ordem em que se lê conversa. */
  const conversa = (ultimas.results ?? [])
    .reverse()
    .map((m: any) => {
      const dito = String(m.texto ?? "").trim();
      const daMidia = m.arquivo ? midiaComoTexto(tipoDe(m.mime), m.leitura, m.erro) : "";
      /* Legenda e mídia juntas: a pessoa manda a foto E escreve embaixo. */
      const texto = [dito, daMidia].filter(Boolean).join("\n");
      return {
        de: (m.direction === "inbound" ? "ele" : "ela") as "ele" | "ela",
        texto,
      };
    })
    .filter((m: { texto: string }) => m.texto);

  conversa.push({ de: "ele", texto: mensagemNova });

  return { comoAgir: partes.join("\n").replace(/\n{3,}/g, "\n\n").trim(), conversa };
}
