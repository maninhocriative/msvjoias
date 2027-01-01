/**
 * Quem roda os resumos, de hora em hora.
 *
 * Chamado pelo cron. Não faz nada na maior parte das horas — e isso é de
 * propósito: o gatilho é a hora certa em Manaus, não "toda vez que rodar".
 */
import type { Env } from "../types";
import { comoEscrever, guardarResumo, levantar, oQueFazerAgora, type Tipo } from "./resumos";
import { pensar, type Agente } from "./pensar";

export type Feito = { tipo: Tipo; dia: string; letras: number } | { tipo: Tipo; dia: string; pulou: string };

export async function rodarResumos(env: Env, agora = new Date()): Promise<Feito[]> {
  const tarefas = oQueFazerAgora(agora);
  if (!tarefas.length) return [];

  const agente = await env.DB.prepare(
    `SELECT id, nome, atende_cliente, ia_ligada, ia_modelo, ia_chave_cifrada, ia_teto_dia_cents
       FROM agents WHERE atende_cliente = 0 AND ativo = 1 ORDER BY created_at LIMIT 1`,
  ).first<Agente & { nome: string }>();

  if (!agente) return tarefas.map((t) => ({ ...t, pulou: "nenhuma agente pessoal ligada" }));

  const feitos: Feito[] = [];

  for (const t of tarefas) {
    /* Já foi feito? Sai fora.
     *
     * O cron roda a cada 5 minutos: na hora marcada ele passa DOZE vezes.
     * Sem esta conferência, a IA escreveria o mesmo resumo doze vezes e
     * cobraria as doze -- o ON CONFLICT do banco guarda só o último, mas o
     * dinheiro já foi. */
    const jaTem = await env.DB.prepare(
      "SELECT 1 FROM agent_resumos WHERE agent_id = ? AND tipo = ? AND dia = ? LIMIT 1",
    ).bind(agente.id, t.tipo, t.dia).first().catch(() => null);

    if (jaTem) {
      feitos.push({ ...t, pulou: "já estava feito" });
      continue;
    }

    const fatos = await levantar(env, agente.id, t.tipo, t.dia);

    /* Sem fato, sem resumo. Resumo de dia vazio é linha inútil que depois
     * entra no resumo do mês e vira ruído que se multiplica. */
    if (!fatos.length) {
      feitos.push({ ...t, pulou: "nada aconteceu" });
      continue;
    }

    const pensou = await pensar(
      env, agente,
      comoEscrever(t.tipo, t.dia, fatos),
      [{ de: "ele", texto: "Escreve esse resumo." }],
      `resumo do ${t.tipo}`,
    );

    if (!pensou.pensou) {
      feitos.push({ ...t, pulou: pensou.motivo });
      continue;
    }

    await guardarResumo(env, agente.id, t.tipo, t.dia, pensou.texto);
    feitos.push({ ...t, letras: pensou.texto.length });
  }

  return feitos;
}
