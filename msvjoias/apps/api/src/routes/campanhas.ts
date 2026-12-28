import type { Env } from "../types";
import type { AuthPrincipal } from "../middleware/auth";
import { jsonResponse } from "../http/cors";
import {
  dentroDaJanela, enviadasHoje, lerPolitica, montarPublico, resumirPublico,
  type Filtros,
} from "../campanhas/publico";

/**
 * Campanhas: analisar, criar, aprovar.
 *
 * O caminho é sempre o mesmo: primeiro ver quem receberia e por que os
 * outros não; depois criar a campanha; depois alguém aprovar. Nenhuma rota
 * aqui manda mensagem — o envio sai pela fila de sempre, com o ritmo do
 * gateway por cima.
 */

const agora = () => new Date().toISOString();

/**
 * GET /campanhas/analise — o panorama da base.
 *
 * É a pergunta que o Thiago faz à IA: quem está na hora, quem não está, e
 * quanto tempo o pessoal está parado.
 */
export async function handleAnaliseDaBase(env: Env): Promise<Response> {
  const politica = await lerPolitica(env);

  const faixas = await env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN last_interaction_at >= datetime('now','-7 days')  THEN 1 ELSE 0 END) AS ate_7d,
       SUM(CASE WHEN last_interaction_at >= datetime('now','-30 days') AND last_interaction_at < datetime('now','-7 days')  THEN 1 ELSE 0 END) AS de_7_a_30d,
       SUM(CASE WHEN last_interaction_at >= datetime('now','-90 days') AND last_interaction_at < datetime('now','-30 days') THEN 1 ELSE 0 END) AS de_30_a_90d,
       SUM(CASE WHEN last_interaction_at <  datetime('now','-90 days') THEN 1 ELSE 0 END) AS mais_de_90d,
       SUM(CASE WHEN marketing_opt_out = 1 THEN 1 ELSE 0 END) AS pediram_para_sair
     FROM customers WHERE phone IS NOT NULL AND phone != ''`,
  ).first<any>();

  const janela = dentroDaJanela(politica);
  const hoje = await enviadasHoje(env);

  /* A leitura em palavras vem pronta: o modelo repassa isto ao Thiago sem
   * ter de interpretar número solto, e sem arriscar inventar conclusão. */
  const frios = Number(faixas?.mais_de_90d ?? 0);
  const total = Number(faixas?.total ?? 0);
  const proporcaoFria = total ? Math.round((frios / total) * 100) : 0;

  const leitura: string[] = [];
  leitura.push(`${total} contatos com telefone na base.`);
  if (proporcaoFria >= 50) {
    leitura.push(
      `${frios} (${proporcaoFria}%) estão parados há mais de 90 dias. Disparar para essa fatia ` +
      `é o jeito mais rápido de o número ser bloqueado: quem nunca conversou costuma ` +
      `responder "quem é você?" ou denunciar como spam.`,
    );
  }
  leitura.push(`${faixas?.ate_7d ?? 0} falaram com a loja nos últimos 7 dias — é aqui que a conversa rende.`);
  if (Number(faixas?.pediram_para_sair ?? 0) > 0) {
    leitura.push(`${faixas.pediram_para_sair} pediram para não receber campanha e nunca entram.`);
  }
  leitura.push(
    janela.ok
      ? `Agora é hora de enviar (janela das ${politica.hora_inicio}h às ${politica.hora_fim}h).`
      : `Agora não é hora de enviar: ${janela.motivo}`,
  );
  leitura.push(`Saíram ${hoje} de ${politica.teto_dia} mensagens de campanha nas últimas 24h.`);

  return jsonResponse({
    resumo: leitura.join(" "),
    base: {
      total,
      falaram_ate_7_dias: Number(faixas?.ate_7d ?? 0),
      parados_7_a_30_dias: Number(faixas?.de_7_a_30d ?? 0),
      parados_30_a_90_dias: Number(faixas?.de_30_a_90d ?? 0),
      parados_mais_de_90_dias: frios,
      pediram_para_sair: Number(faixas?.pediram_para_sair ?? 0),
    },
    agora_pode_enviar: janela.ok,
    motivo_se_nao_pode: janela.motivo ?? null,
    enviadas_nas_ultimas_24h: hoje,
    teto_por_dia: politica.teto_dia,
    intervalo_minimo_dias: politica.intervalo_minimo_dias,
  });
}

/** POST /campanhas/previa — quem receberia, sem criar nada. */
export async function handlePreviaDeCampanha(env: Env, request: Request): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as { filtros?: Filtros };
  const politica = await lerPolitica(env);
  const candidatos = await montarPublico(env, corpo.filtros ?? {}, politica);
  const resumo = resumirPublico(candidatos);

  return jsonResponse({
    ...resumo,
    /* Só uma amostra: mandar 2.000 nomes para a tela (ou para o modelo) não
     * ajuda ninguém a decidir, e o que importa é a conta e os motivos. */
    amostra: candidatos.filter((c) => !c.recusa).slice(0, 10)
      .map((c) => ({ nome: c.nome, telefone: c.phone, ultima_interacao: c.ultima_interacao })),
  });
}

/** POST /campanhas — cria em rascunho, com o público já calculado. */
export async function handleCriarCampanha(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as {
    nome?: string; objetivo?: string; mensagem?: string; produto_sku?: string;
    filtros?: Filtros; teto_por_dia?: number;
  };

  const nome = String(corpo.nome ?? "").trim();
  const mensagem = String(corpo.mensagem ?? "").trim();
  if (!nome) return jsonResponse({ error: "Informe o nome da campanha." }, { status: 422 });
  if (!mensagem && !corpo.produto_sku) {
    return jsonResponse({ error: "Informe a mensagem ou o produto a enviar." }, { status: 422 });
  }

  const politica = await lerPolitica(env);
  const candidatos = await montarPublico(env, corpo.filtros ?? {}, politica);
  const resumo = resumirPublico(candidatos);

  if (!resumo.vao_receber) {
    return jsonResponse({
      error: "Ninguém no público pode receber agora.",
      motivos: resumo.por_motivo,
    }, { status: 409 });
  }

  const id = crypto.randomUUID();
  const ts = agora();
  const teto = Math.min(politica.teto_dia, Math.max(1, Math.round(corpo.teto_por_dia ?? 30)));

  await env.DB.prepare(
    `INSERT INTO campaigns (id, nome, objetivo, status, mensagem, product_sku, publico_json,
                            teto_por_dia, criada_por, total_previsto, total_pulado, created_at, updated_at)
     VALUES (?, ?, ?, 'rascunho', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, nome, corpo.objetivo ?? null, mensagem || null, corpo.produto_sku ?? null,
    JSON.stringify(corpo.filtros ?? {}), teto, principal.email || principal.id,
    resumo.vao_receber, resumo.recusados, ts, ts,
  ).run();

  /* Grava quem entrou E quem foi recusado, com o motivo. Guardar só os
   * aprovados esconderia a pergunta que sempre vem depois: "por que foi
   * para tão pouca gente?" */
  const linhas = candidatos.map((c) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO campaign_targets
         (id, campaign_id, customer_id, phone, nome, status, motivo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), id, c.customer_id, c.phone, c.nome,
      c.recusa ? "pulado" : "previsto", c.recusa, ts, ts,
    ));

  // em lotes: o D1 recusa batch gigante
  for (let i = 0; i < linhas.length; i += 50) {
    await env.DB.batch(linhas.slice(i, i + 50));
  }

  return jsonResponse({
    id, nome, status: "rascunho",
    vao_receber: resumo.vao_receber,
    recusados: resumo.recusados,
    por_motivo: resumo.por_motivo,
    aviso: "Criada em rascunho. Precisa de aprovação de uma pessoa antes de sair.",
  }, { status: 201 });
}

/** GET /campanhas — a lista. */
export async function handleListarCampanhas(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, nome, objetivo, status, mensagem, product_sku, teto_por_dia,
            total_previsto, total_enviado, total_pulado,
            criada_por, aprovada_por, aprovada_em, created_at
       FROM campaigns ORDER BY created_at DESC LIMIT 50`,
  ).all<any>();
  return jsonResponse({ campanhas: results ?? [] });
}

/** POST /campanhas/:id/aprovar — a decisão humana, com nome e hora. */
export async function handleAprovarCampanha(
  env: Env, id: string, principal: AuthPrincipal,
): Promise<Response> {
  const c = await env.DB.prepare("SELECT id, status, total_previsto FROM campaigns WHERE id = ?")
    .bind(id).first<any>();
  if (!c) return jsonResponse({ error: "Campanha não encontrada." }, { status: 404 });
  if (c.status !== "rascunho" && c.status !== "revisao") {
    return jsonResponse({ error: `Campanha em "${c.status}": só dá para aprovar rascunho.` }, { status: 409 });
  }

  await env.DB.prepare(
    "UPDATE campaigns SET status = 'aprovada', aprovada_por = ?, aprovada_em = ?, updated_at = ? WHERE id = ?",
  ).bind(principal.email || principal.id, agora(), agora(), id).run();

  return jsonResponse({
    ok: true, id, status: "aprovada",
    aprovada_por: principal.email || principal.id,
    /* Aprovada não é enviada. O envio respeita a janela, o teto do dia e o
     * ritmo do gateway — e isso é de propósito: aprovar numa terça à noite
     * não pode fazer 300 mensagens saírem às 23h. */
    aviso: `Aprovada. ${c.total_previsto} pessoas entram na fila, respeitando a janela de horário e o teto diário.`,
  });
}

/** PUT /campanhas/politica — ajusta as regras que valem para todas. */
export async function handleSalvarPolitica(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const atual = await lerPolitica(env);

  const n = (v: unknown, padrao: number, min: number, max: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : padrao;
  };

  const nova = {
    intervalo_minimo_dias: n(corpo.intervalo_minimo_dias, atual.intervalo_minimo_dias, 1, 365),
    // teto de 200/dia: acima disso o próprio gateway já recusaria
    teto_dia: n(corpo.teto_dia, atual.teto_dia, 1, 200),
    hora_inicio: n(corpo.hora_inicio, atual.hora_inicio, 0, 23),
    hora_fim: n(corpo.hora_fim, atual.hora_fim, 1, 24),
    dias_semana: String(corpo.dias_semana ?? atual.dias_semana).replace(/[^1-7,]/g, "") || atual.dias_semana,
  };

  if (nova.hora_fim <= nova.hora_inicio) {
    return jsonResponse({ error: "A hora final precisa ser maior que a inicial." }, { status: 422 });
  }

  await env.DB.prepare(
    `UPDATE campaign_policy
        SET intervalo_minimo_dias = ?, teto_dia = ?, hora_inicio = ?, hora_fim = ?,
            dias_semana = ?, updated_by = ?, updated_at = ?
      WHERE id = 1`,
  ).bind(
    nova.intervalo_minimo_dias, nova.teto_dia, nova.hora_inicio, nova.hora_fim,
    nova.dias_semana, principal.email || principal.id, agora(),
  ).run();

  return jsonResponse({ ok: true, politica: nova });
}

/** GET /campanhas/politica */
export async function handleLerPolitica(env: Env): Promise<Response> {
  return jsonResponse({ politica: await lerPolitica(env) });
}
