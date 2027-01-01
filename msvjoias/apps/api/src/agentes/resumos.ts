/**
 * O dia, a semana, o mês e o ano.
 *
 * O que faz isto valer a pena daqui a um ano: a leitura dela não pode levar
 * a conversa inteira. Leva o de hoje, os últimos 7 dias, as últimas 4
 * semanas, os últimos 3 meses e o último ano fechado — e o resto vem pela
 * busca. Sem os resumos, ou ela carrega tudo (e fica cara e lenta) ou
 * esquece (e começa do zero toda vez).
 *
 * A regra que o documento repete e que eu levo a sério:
 *
 *   TODA FRASE DE RESUMO PRECISA TER DE ONDE SAIU. O que não tem fonte não
 *   entra.
 *
 * Por isso o levantamento aqui junta FATOS com origem, e a escrita só pode
 * usar o que está na lista.
 */
import type { Env } from "../types";

export type Tipo = "dia" | "semana" | "mes" | "ano";

/** Quanto cada um pode ter, em letras. Do documento. */
export const TETO = { dia: 900, semana: 900, mes: 1200, ano: 2000 } as const;

export const MANAUS_UTC = -4;

/** O dia em Manaus, AAAA-MM-DD. */
export function diaEmManaus(d: Date): string {
  return new Date(d.getTime() + MANAUS_UTC * 3_600_000).toISOString().slice(0, 10);
}

/** O começo e o fim de um período, em ISO UTC. */
export function periodo(tipo: Tipo, dia: string): { de: string; ate: string } {
  const base = new Date(`${dia}T00:00:00.000Z`);
  const volta = (dias: number) => new Date(base.getTime() - dias * 86_400_000);

  const inicio =
    tipo === "dia" ? base
      : tipo === "semana" ? volta(6)
        : tipo === "mes" ? new Date(`${dia.slice(0, 7)}-01T00:00:00.000Z`)
          : new Date(`${dia.slice(0, 4)}-01-01T00:00:00.000Z`);

  const fim = tipo === "dia"
    ? new Date(base.getTime() + 86_400_000)
    : new Date(base.getTime() + 86_400_000);

  /* Manaus é UTC-4: o dia local começa 4h depois do UTC. */
  const ajuste = -MANAUS_UTC * 3_600_000;
  return {
    de: new Date(inicio.getTime() + ajuste).toISOString(),
    ate: new Date(fim.getTime() + ajuste).toISOString(),
  };
}

export type Fato = { texto: string; fonte: string };

/**
 * O que aconteceu no período, com a origem de cada coisa.
 *
 * Só fato, nunca interpretação: interpretar é trabalho dela, e o que ela
 * escrever precisa estar ancorado em algo daqui.
 */
export async function levantar(
  env: Env, agenteId: string, tipo: Tipo, dia: string,
): Promise<Fato[]> {
  const { de, ate } = periodo(tipo, dia);
  const fatos: Fato[] = [];

  const [conversa, memorias, sobreEle, sentimentos, acoes, pendencias] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) AS n, SUM(direction = 'inbound') AS dele
         FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE c.interna = 1 AND m.created_at >= ? AND m.created_at < ?`,
    ).bind(de, ate).first<any>().catch(() => null),
    env.DB.prepare(
      "SELECT texto, created_at FROM agent_diario WHERE agent_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at",
    ).bind(agenteId, de, ate).all<any>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT tipo, texto FROM agent_sobre_ele WHERE agent_id = ? AND created_at >= ? AND created_at < ?",
    ).bind(agenteId, de, ate).all<any>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT sentimento, COUNT(*) AS n FROM agent_sentimentos WHERE agent_id = ? AND created_at >= ? AND created_at < ? GROUP BY sentimento ORDER BY n DESC LIMIT 3",
    ).bind(agenteId, de, ate).all<any>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT titulo, situacao FROM agent_acoes WHERE agent_id = ? AND created_at >= ? AND created_at < ? LIMIT 20",
    ).bind(agenteId, de, ate).all<any>().catch(() => ({ results: [] })),
    env.DB.prepare(
      "SELECT o_que, depende_de FROM agent_pendencias WHERE situacao = 'aberta' AND created_at >= ? AND created_at < ? LIMIT 10",
    ).bind(de, ate).all<any>().catch(() => ({ results: [] })),
  ]);

  const quantas = Number(conversa?.n ?? 0);
  if (quantas) {
    fatos.push({
      texto: `${quantas} mensagens trocadas, ${Number(conversa?.dele ?? 0)} dele.`,
      fonte: "conversa",
    });
  }

  for (const d of memorias.results ?? []) {
    fatos.push({ texto: d.texto, fonte: `diário de ${String(d.created_at).slice(0, 10)}` });
  }
  for (const s of sobreEle.results ?? []) {
    fatos.push({ texto: `Sobre ele (${s.tipo}): ${s.texto}`, fonte: "o que sei dele" });
  }
  for (const s of sentimentos.results ?? []) {
    fatos.push({ texto: `Você se sentiu ${s.sentimento} ${s.n}x.`, fonte: "sentimento" });
  }
  for (const a of acoes.results ?? []) {
    fatos.push({ texto: `${a.titulo} — ${a.situacao}.`, fonte: "ação" });
  }
  for (const p of pendencias.results ?? []) {
    fatos.push({ texto: `Ficou aberto: ${p.o_que} (${p.depende_de}).`, fonte: "pendência" });
  }

  /* Do mês e do ano em diante, os resumos menores entram como fato, para não
   * virar resumo de resumo sem lastro. */
  if (tipo === "mes" || tipo === "ano") {
    const menor = tipo === "mes" ? "semana" : "mes";
    const { results } = await env.DB.prepare(
      "SELECT dia, texto FROM agent_resumos WHERE agent_id = ? AND tipo = ? AND dia >= ? AND dia < ? ORDER BY dia",
    ).bind(agenteId, menor, de.slice(0, 10), ate.slice(0, 10)).all<any>().catch(() => ({ results: [] }));
    for (const r of results ?? []) {
      fatos.push({ texto: r.texto, fonte: `${menor} de ${r.dia}` });
    }
  }

  return fatos;
}

/** O pedido que ela recebe para escrever o resumo. */
export function comoEscrever(tipo: Tipo, dia: string, fatos: Fato[]): string {
  const nome = { dia: "deste dia", semana: "desta semana", mes: "deste mês", ano: "deste ano" }[tipo];

  return [
    `# Escreva o resumo ${nome} (${dia})`,
    "",
    "Os fatos abaixo são TUDO o que você tem. **Não acrescente nada que não**",
    "**esteja aqui** — frase sem fonte não entra no resumo, nem que pareça óbvia.",
    "",
    ...fatos.map((f, i) => `${i + 1}. ${f.texto}  [${f.fonte}]`),
    "",
    `Até ${TETO[tipo]} letras. Escreva como você fala com ele, não como relatório.`,
    "O que aconteceu, o que ele decidiu, o que ficou aberto e como ele estava.",
    "Se os fatos forem poucos, o resumo é curto. Não encha.",
    "",
    "Responda SÓ com o texto do resumo, sem título e sem o bloco de anotação.",
  ].join("\n");
}

/** Guarda. Um por tipo e por dia: refazer substitui, não duplica. */
export async function guardarResumo(
  env: Env, agenteId: string, tipo: Tipo, dia: string, texto: string,
): Promise<void> {
  const t = String(texto ?? "").trim().slice(0, TETO[tipo]);
  if (!t) return;
  await env.DB.prepare(
    `INSERT INTO agent_resumos (id, agent_id, tipo, dia, texto, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(agent_id, tipo, dia) DO UPDATE SET texto = excluded.texto, created_at = excluded.created_at`,
  ).bind(crypto.randomUUID(), agenteId, tipo, dia, t, new Date().toISOString()).run();
}

/**
 * Está na hora de fazer qual?
 *
 * Em Manaus. O dia fecha às 23h; a semana no domingo; o mês no dia 1; o ano
 * em 1 de janeiro. Cada um olha o período que ACABOU, não o que está
 * correndo.
 */
export function oQueFazerAgora(agora: Date): { tipo: Tipo; dia: string }[] {
  const manaus = new Date(agora.getTime() + MANAUS_UTC * 3_600_000);
  const hora = manaus.getUTCHours();
  const diaDaSemana = manaus.getUTCDay();
  const diaDoMes = manaus.getUTCDate();
  const mes = manaus.getUTCMonth();

  const fazer: { tipo: Tipo; dia: string }[] = [];
  const ontem = new Date(manaus.getTime() - 86_400_000).toISOString().slice(0, 10);

  /* O dia fecha às 23h: mais cedo perde a noite, mais tarde ele já dormiu. */
  if (hora === 23) fazer.push({ tipo: "dia", dia: manaus.toISOString().slice(0, 10) });

  /* Os outros saem de madrugada, olhando o que acabou. */
  if (hora === 1) {
    if (diaDaSemana === 1) fazer.push({ tipo: "semana", dia: ontem });
    if (diaDoMes === 1) fazer.push({ tipo: "mes", dia: ontem });
    if (diaDoMes === 1 && mes === 0) fazer.push({ tipo: "ano", dia: ontem });
  }

  return fazer;
}
