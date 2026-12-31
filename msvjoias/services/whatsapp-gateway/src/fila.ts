import { config } from "./config.js";
import { enviarMidia, enviarTexto } from "./sender.js";
import { getStatus, contaBloqueada } from "./session.js";
import { podeEnviar, registrarEnvio, registrarFalha } from "./ritmo.js";

/**
 * Este erro foi o WhatsApp recusando, ou foi o caminho até ele?
 *
 * Só o primeiro conta para a pausa de proteção. A lista é de causas que
 * acontecem ANTES de a mensagem chegar ao WhatsApp — se nenhuma bate, o
 * erro é tratado como recusa, que é o lado seguro de errar.
 */
export function ehQuedaDeConexao(motivo: string): boolean {
  const m = motivo.toLowerCase();
  return [
    "desconectado",
    "not connected",
    "connection closed",
    "connection terminated",
    "socket",
    "timed out",
    "timeout",
    "econnreset",
    "enotfound",
    "fetch failed",
  ].some((p) => m.includes(p));
}

/**
 * A fila de saída.
 *
 * O CRM nunca envia direto: coloca na outbox e este laço retira UMA mensagem
 * por vez, respeitando o ritmo. É essa fila que impede uma rajada quando
 * chegam vinte cliques do anúncio ao mesmo tempo.
 */

export type Pendente = {
  id: string;
  telefone: string;
  texto: string | null;
  tipo: string;
  midiaUrl: string | null;
};

let rodando = false;

async function proximaDaFila(): Promise<Pendente | null> {
  try {
    const resposta = await fetch(`${config.crmUrl}/whatsapp/fila?limit=1`, {
      headers: { authorization: `Bearer ${config.crmToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resposta.ok) return null;
    const corpo = (await resposta.json()) as { mensagens?: Pendente[] };
    return corpo.mensagens?.[0] ?? null;
  } catch {
    return null;
  }
}

async function avisarResultado(id: string, ok: boolean, detalhe: string | null) {
  await fetch(`${config.crmUrl}/whatsapp/fila/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${config.crmToken}` },
    body: JSON.stringify({ ok, detalhe }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {});
}

/** Uma volta da fila. Não lança: a fila nunca pode parar por um erro só. */
export async function rodarUmaVez(): Promise<void> {
  if (rodando) return;
  if (getStatus().status !== "conectado") return;

  /* Conta com envios bloqueados pelo WhatsApp: nem tenta.
   *
   * Enquanto o bloqueio esta ativo, o WhatsApp recusa o envio de qualquer
   * jeito. Tentar so gasta a tentativa, acumula falha -- e tres falhas
   * seguidas pausam a fila por uma hora -- e chama atencao para um numero que
   * ja esta sob punicao. */
  const bloqueio = contaBloqueada();
  if (bloqueio?.ativo) {
    console.warn(`[fila] parada: o WhatsApp bloqueou os envios desta conta ate ${bloqueio.ate ?? "sem prazo"}`);
    return;
  }

  const veredito = podeEnviar();
  if (!veredito.pode) return;

  rodando = true;
  try {
    const pendente = await proximaDaFila();
    if (!pendente) return;

    try {
      /**
       * `imediato: false` — explícito, não por omissão.
       *
       * Tudo que passa por esta fila é mensagem que o SISTEMA manda: bot,
       * campanha, catálogo. Aqui o "digitando" e o intervalo entre envios não
       * são enfeite: são a diferença entre um número que dura e um número
       * bloqueado. Jamais passe `true` aqui.
       *
       * O caminho imediato existe só em `/enviar`, para a resposta de um
       * atendente que já digitou de verdade.
       */
      const COM_RITMO_HUMANO = false;

      if (pendente.midiaUrl) {
        const tipo = pendente.tipo === "image" || pendente.tipo === "video" || pendente.tipo === "audio"
          ? pendente.tipo
          : "document";
        await enviarMidia(pendente.telefone, pendente.midiaUrl, tipo, pendente.texto, COM_RITMO_HUMANO);
      } else {
        await enviarTexto(pendente.telefone, pendente.texto ?? "", COM_RITMO_HUMANO);
      }
      registrarEnvio();
      await avisarResultado(pendente.id, true, null);
    } catch (erro) {
      const motivo = String(erro instanceof Error ? erro.message : erro).slice(0, 200);

      /* Queda de conexao NAO conta como falha de envio.
       *
       * A pausa de uma hora existe para um perigo especifico: o WhatsApp
       * recusando as mensagens, que e o aviso que vem antes do bloqueio do
       * numero. Insistir ali queima o numero.
       *
       * Mas o gateway cair -- rede, reinicio do Render, conflito de sessao --
       * nao diz nada sobre como o WhatsApp ve o numero. Contando junto, tres
       * oscilacoes de rede paravam a loja por uma hora, com o numero
       * perfeitamente saudavel. Aconteceu no primeiro teste de card: a
       * conexao oscilou, as tres tentativas falharam e o envio ficou pausado
       * ate as 01:30. */
      if (ehQuedaDeConexao(motivo)) {
        console.warn(`[fila] ${pendente.id} nao saiu porque a conexao caiu; nao conta como falha de envio`);
      } else {
        registrarFalha();
        console.error(`[fila] falhou ao enviar ${pendente.id}: ${motivo}`);
      }
      await avisarResultado(pendente.id, false, motivo);
    }
  } finally {
    rodando = false;
  }
}

/** Liga o laço. O intervalo curto só CONSULTA; quem decide enviar é o ritmo. */
export function ligarFila(): NodeJS.Timeout {
  return setInterval(() => { void rodarUmaVez(); }, 5_000);
}
