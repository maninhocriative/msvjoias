import type { Env } from "../types";

/**
 * Quem entra numa campanha — e, principalmente, quem não entra.
 *
 * A base da loja tem 2.007 contatos, e 2.005 estão parados há mais de 90
 * dias: vieram importados do sistema antigo, sem nenhuma conversa no CRM
 * novo. Disparar para essa lista é o caminho mais curto para perder o
 * número — quem nunca falou com a loja responde "quem é você?" ou denuncia
 * como spam, e o WhatsApp lê isso como abuso.
 *
 * Por isso aqui a parte que importa não é montar a lista: é recusar gente, e
 * dizer por quê. Campanha que pula em silêncio vira "mandei para 2.000 e só
 * 300 saíram" sem ninguém saber a razão.
 */

export type Politica = {
  intervalo_minimo_dias: number;
  teto_dia: number;
  hora_inicio: number;
  hora_fim: number;
  dias_semana: string;
};

export type Filtros = {
  /** Só quem está parado há pelo menos tantos dias. */
  paradoHaDias?: number;
  /** Só quem falou com a loja nos últimos tantos dias. */
  ativoNosUltimosDias?: number;
  /** Só quem está nesta etapa. */
  etapa?: string;
  /** Só quem já comprou (true) ou só quem nunca comprou (false). */
  jaComprou?: boolean;
  /** Teto de pessoas nesta campanha. */
  limite?: number;
};

export type Candidato = {
  customer_id: string;
  phone: string;
  nome: string | null;
  ultima_interacao: string | null;
  /** null = pode receber. Preenchido = motivo de não receber. */
  recusa: string | null;
};

const MANAUS_UTC = -4;

export async function lerPolitica(env: Env): Promise<Politica> {
  const p = await env.DB.prepare("SELECT * FROM campaign_policy WHERE id = 1").first<Politica>();
  return p ?? {
    intervalo_minimo_dias: 30, teto_dia: 60,
    hora_inicio: 9, hora_fim: 20, dias_semana: "1,2,3,4,5,6",
  };
}

/**
 * Agora é hora de mandar?
 *
 * Em Manaus, não em UTC: o Worker roda em qualquer lugar do mundo, e uma
 * campanha agendada para "9h" sairia às 5h da manhã para o cliente se a
 * conta fosse feita no fuso do servidor.
 */
export function dentroDaJanela(politica: Politica, agora = new Date()): { ok: boolean; motivo?: string } {
  const emManaus = new Date(agora.getTime() + MANAUS_UTC * 3_600_000);
  const hora = emManaus.getUTCHours();
  // getUTCDay: 0=domingo. A política usa 1=segunda ... 7=domingo.
  const diaIso = emManaus.getUTCDay() === 0 ? 7 : emManaus.getUTCDay();

  const dias = politica.dias_semana.split(",").map((d) => Number(d.trim())).filter(Boolean);
  if (!dias.includes(diaIso)) {
    return { ok: false, motivo: `Hoje não é dia de campanha (permitidos: ${politica.dias_semana}).` };
  }
  if (hora < politica.hora_inicio || hora >= politica.hora_fim) {
    return {
      ok: false,
      motivo: `Fora da janela de ${politica.hora_inicio}h às ${politica.hora_fim}h (agora são ${hora}h em Manaus).`,
    };
  }
  return { ok: true };
}

/** Quantas mensagens de campanha já saíram hoje, somando todas. */
export async function enviadasHoje(env: Env): Promise<number> {
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM marketing_contacts WHERE sent_at >= datetime('now','-1 day')",
  ).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/**
 * Monta o público, já com cada recusa explicada.
 *
 * Devolve TODOS os candidatos, inclusive os recusados. Quem só quer os que
 * vão receber filtra por `recusa === null` — mas a lista completa é o que
 * permite a tela mostrar "2.005 na base, 1.890 recusados porque nunca
 * conversaram", em vez de um número sem história.
 */
export async function montarPublico(
  env: Env, filtros: Filtros, politica: Politica,
): Promise<Candidato[]> {
  const where: string[] = ["c.phone IS NOT NULL", "c.phone != ''"];
  const params: unknown[] = [];

  if (filtros.paradoHaDias) {
    where.push(`c.last_interaction_at < datetime('now', ?)`);
    params.push(`-${Math.max(1, Math.round(filtros.paradoHaDias))} days`);
  }
  if (filtros.ativoNosUltimosDias) {
    where.push(`c.last_interaction_at >= datetime('now', ?)`);
    params.push(`-${Math.max(1, Math.round(filtros.ativoNosUltimosDias))} days`);
  }
  if (filtros.etapa) {
    where.push("c.stage = ?");
    params.push(filtros.etapa);
  }
  if (filtros.jaComprou === true) {
    where.push("EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = c.id)");
  }
  if (filtros.jaComprou === false) {
    where.push("NOT EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = c.id)");
  }

  const limite = Math.min(5000, Math.max(1, filtros.limite ?? 500));

  /* As recusas saem da MESMA consulta, não de um laço depois.
   *
   * Com 2.000 contatos, perguntar ao banco uma vez por pessoa seriam 2.000
   * idas e voltas — a tela expiraria antes de responder. */
  const sql = `
    SELECT
      c.id AS customer_id,
      c.phone,
      c.name AS nome,
      c.last_interaction_at AS ultima_interacao,
      c.marketing_opt_out,
      (SELECT MAX(m.sent_at) FROM marketing_contacts m WHERE m.phone = c.phone) AS ultima_campanha,
      /* interna = 0: a conversa de relatorio com o dono não é atendimento.
       * Ele só entraria aqui se o número dele virasse cliente — e é
       * exatamente o tipo de coincidência que ninguém lembra de conferir
       * antes de um disparo. */
      (SELECT COUNT(*) FROM conversations cv
         WHERE cv.channel_customer_id = c.phone
           AND cv.interna = 0
           AND (cv.human_takeover = 1 OR cv.automation_paused = 1)) AS em_atendimento,
      (SELECT MAX(cv.last_customer_message_at) FROM conversations cv
         WHERE cv.channel_customer_id = c.phone AND cv.interna = 0) AS ultima_fala_do_cliente
    FROM customers c
    WHERE ${where.join(" AND ")}
    ORDER BY c.last_interaction_at DESC
    LIMIT ?`;

  const { results } = await env.DB.prepare(sql).bind(...params, limite).all<any>();
  const agora = Date.now();
  const intervaloMs = politica.intervalo_minimo_dias * 86_400_000;

  return (results ?? []).map((l: any): Candidato => {
    let recusa: string | null = null;

    if (l.marketing_opt_out) {
      recusa = "Pediu para não receber campanhas.";
    } else if (l.em_atendimento > 0) {
      /* Quem está sendo atendido por uma pessoa não leva campanha por cima:
       * a conversa em andamento vale mais, e mensagem automática no meio de
       * um atendimento faz a loja parecer desorganizada. */
      recusa = "Está em atendimento humano agora.";
    } else if (l.ultima_campanha) {
      const desde = agora - new Date(l.ultima_campanha).getTime();
      if (desde < intervaloMs) {
        const dias = Math.ceil((intervaloMs - desde) / 86_400_000);
        recusa = `Recebeu campanha há pouco; faltam ${dias} dia${dias === 1 ? "" : "s"}.`;
      }
    }

    if (!recusa && l.ultima_fala_do_cliente) {
      const desde = agora - new Date(l.ultima_fala_do_cliente).getTime();
      // escreveu nas últimas 24h: merece resposta de gente, não campanha
      if (desde < 86_400_000) recusa = "Escreveu nas últimas 24h; responda antes de incluir em campanha.";
    }

    return {
      customer_id: l.customer_id,
      phone: l.phone,
      nome: l.nome ?? null,
      ultima_interacao: l.ultima_interacao ?? null,
      recusa,
    };
  });
}

/** Resumo em português do que a campanha vai e não vai fazer. */
export function resumirPublico(candidatos: Candidato[]): {
  total: number; vao_receber: number; recusados: number;
  por_motivo: { motivo: string; quantos: number }[];
} {
  const vao = candidatos.filter((c) => !c.recusa).length;
  const motivos = new Map<string, number>();
  for (const c of candidatos) {
    if (!c.recusa) continue;
    // agrupa "faltam 6 dias" e "faltam 12 dias" sob o mesmo motivo
    const chave = c.recusa.replace(/\d+ dias?/, "X dias");
    motivos.set(chave, (motivos.get(chave) ?? 0) + 1);
  }
  return {
    total: candidatos.length,
    vao_receber: vao,
    recusados: candidatos.length - vao,
    por_motivo: [...motivos.entries()]
      .map(([motivo, quantos]) => ({ motivo, quantos }))
      .sort((a, b) => b.quantos - a.quantos),
  };
}
