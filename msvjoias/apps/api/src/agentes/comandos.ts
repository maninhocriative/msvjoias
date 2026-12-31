/**
 * O que a Mel entende quando o dono escreve para ela.
 *
 * Sem IA no meio: ela reconhece pedidos e responde com dados de verdade.
 * O limite é honesto e ela diz qual é — fingir que entendeu e responder
 * qualquer coisa seria pior do que admitir que não entendeu.
 */
import type { Env } from "../types";
import { levantarODia } from "./relatorio";
import { confirmacao, lerPedidoDeSilencio } from "./silencio";
import { guardarSilencio, soltarSilencio } from "./silencio-db";

export type Resposta = { texto: string } | null;

/** Tira acento e pontuação: "Quem tá esperando?" e "quem esta esperando". */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const AJUDA = [
  "Eu entendo estes pedidos:",
  "",
  "• *status* — como está o dia",
  "• *esperando* — quem está sem resposta",
  "• *vendas* — o que se vendeu hoje",
  "• *fila* — mensagens esperando para sair",
  "",
  "Para conversar de verdade comigo, me chame no ChatGPT: lá eu leio as conversas e escrevo com você.",
].join("\n");

export async function responderComando(env: Env, texto: string): Promise<Resposta> {
  const t = normalizar(texto);
  if (!t) return null;

  /* Mandar parar vem ANTES de tudo.
   *
   * Se ele escreve "para de me mandar status", a palavra "status" casaria com
   * o comando de status e ela responderia com um relatório -- exatamente o
   * que ele pediu para ela não fazer. */
  const pedido = lerPedidoDeSilencio(texto);
  if (pedido.silenciar === "voltar") {
    await soltarSilencio(env);
    return { texto: "Pronto, voltei a te avisar." };
  }
  if (pedido.silenciar === true) {
    await guardarSilencio(env, pedido.minutos, texto);
    return { texto: confirmacao(pedido.minutos, pedido.comoEntendi) };
  }

  if (/^(ajuda|help|comandos|o que voce faz|\?)$/.test(t)) return { texto: AJUDA };

  /* Cumprimento sozinho merece resposta: ficar mudo com um "oi" parece
   * defeito, e foi exatamente assim que ela pareceu quebrada. */
  if (/^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite|oi mel|ola mel)( mel)?$/.test(t)) {
    const achados = await levantarODia(env);
    const urgentes = achados.filter((a) => a.urgencia === "urgente");
    return {
      texto: urgentes.length > 0
        ? `Oi! Tem coisa pedindo você:\n${urgentes.map((a) => `• ${a.texto}`).join("\n")}\n\nMande *ajuda* para ver o que eu entendo por aqui.`
        : "Oi! Está tudo tranquilo por aqui — ninguém esperando resposta.\n\nMande *ajuda* para ver o que eu entendo por aqui.",
    };
  }

  /* Do mais específico para o mais genérico.
   *
   * "como está a fila" casava com a regra de status, porque ela testa
   * "como esta" — e ele receberia o resumo do dia achando que pediu a
   * fila. O genérico vai por último. */
  if (/\b(esperando|sem resposta|fila de atendimento|quem esta)\b/.test(t)) {
    const achados = await levantarODia(env);
    const esperando = achados.filter((a) => a.urgencia !== "nota");
    return {
      texto: esperando.length > 0
        ? `Esperando resposta:\n${esperando.map((a) => `• ${a.texto}`).join("\n")}`
        : "Ninguém esperando resposta agora.",
    };
  }

  if (/\b(venda|vendas|vendeu|faturamento|caixa)\b/.test(t)) {
    const r = await env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(total_cents), 0) AS total
         FROM sales WHERE created_at >= datetime('now', '-1 day')`,
    ).first<{ n: number; total: number }>().catch(() => null);

    if (!r) return { texto: "Não consegui ler as vendas agora." };
    const valor = (Number(r.total) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    return {
      texto: Number(r.n) === 0
        ? "Nenhuma venda registrada nas últimas 24h."
        : `${r.n} ${Number(r.n) === 1 ? "venda" : "vendas"} nas últimas 24h, ${valor}.`,
    };
  }

  if (/\b(fila|outbox|para sair|nao saiu|travad)\b/.test(t)) {
    const r = await env.DB.prepare(
      `SELECT
         SUM(status = 'pending') AS esperando,
         SUM(status = 'failed' AND created_at >= datetime('now','-1 day')) AS falharam
       FROM outbox_messages`,
    ).first<{ esperando: number; falharam: number }>();

    const esperando = Number(r?.esperando ?? 0);
    const falharam = Number(r?.falharam ?? 0);
    return {
      texto: esperando === 0 && falharam === 0
        ? "Fila vazia, nada travado."
        : `${esperando} esperando para sair${falharam > 0 ? `, ${falharam} falharam nas últimas 24h` : ""}.`,
    };
  }

  if (/\b(status|resumo|como esta|como estamos|movimento|do dia)\b/.test(t)) {
    const achados = await levantarODia(env);
    const linhas = achados.map((a) => (a.urgencia === "nota" ? a.texto : `• ${a.texto}`));
    return { texto: linhas.join("\n") || "Nada registrado ainda hoje." };
  }

  /* Não entendeu. Dizer isso é melhor do que responder qualquer coisa — e
   * melhor ainda do que ficar mudo, que parece defeito. */
  return {
    texto: "Não entendi esse aqui. Mande *ajuda* para ver o que eu reconheço, " +
      "ou me chame no ChatGPT, que lá eu converso de verdade.",
  };
}
