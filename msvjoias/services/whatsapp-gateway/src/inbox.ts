import type { WAMessage } from "@whiskeysockets/baileys";
import { dividirLote, esperaDaEntrega, loteFoiRecusado, TENTATIVAS } from "./lote.js";
import { config } from "./config.js";

/**
 * Entrega ao CRM o que chega no WhatsApp.
 *
 * O gateway não decide nada sobre a mensagem: só normaliza e entrega. Quem
 * sabe de conversa, cliente e etapa é o CRM. Misturar as duas coisas faria
 * este serviço precisar do banco, e aí ele deixaria de ser descartável.
 */

export type MensagemRecebida = {
  externalId: string;
  telefone: string;
  nome: string | null;
  texto: string | null;
  tipo: string;
  midiaMime: string | null;
  /**
   * Medidas da imagem/vídeo.
   *
   * O Baileys manda; guardar é o que impede a conversa de PULAR quando a foto
   * carrega — sem elas o navegador não sabe a altura e só descobre no fim.
   */
  largura: number | null;
  altura: number | null;
  segundos: number | null;
  recebidaEm: string;
  deMim: boolean;
  contaId: string;
};

/** Extrai o texto, qualquer que seja o formato em que ele veio. */
function textoDa(m: WAMessage): string | null {
  const c = m.message;
  if (!c) return null;
  return (
    c.conversation ??
    c.extendedTextMessage?.text ??
    c.imageMessage?.caption ??
    c.videoMessage?.caption ??
    c.documentMessage?.caption ??
    c.buttonsResponseMessage?.selectedDisplayText ??
    c.listResponseMessage?.title ??
    null
  );
}

type Formato = { tipo: string; mime: string | null; largura: number | null; altura: number | null; segundos: number | null };

function tipoDa(m: WAMessage): Formato {
  const c = m.message;
  const vazio = { largura: null, altura: null, segundos: null };
  if (!c) return { tipo: "desconhecido", mime: null, ...vazio };

  if (c.imageMessage) {
    return {
      tipo: "image", mime: c.imageMessage.mimetype ?? null,
      largura: c.imageMessage.width ?? null, altura: c.imageMessage.height ?? null, segundos: null,
    };
  }
  if (c.videoMessage) {
    return {
      tipo: "video", mime: c.videoMessage.mimetype ?? null,
      largura: c.videoMessage.width ?? null, altura: c.videoMessage.height ?? null,
      segundos: c.videoMessage.seconds ?? null,
    };
  }
  if (c.audioMessage) {
    return {
      tipo: c.audioMessage.ptt ? "ptt" : "audio", mime: c.audioMessage.mimetype ?? null,
      largura: null, altura: null, segundos: c.audioMessage.seconds ?? null,
    };
  }
  if (c.stickerMessage) {
    return {
      tipo: "sticker", mime: c.stickerMessage.mimetype ?? null,
      largura: c.stickerMessage.width ?? null, altura: c.stickerMessage.height ?? null, segundos: null,
    };
  }
  if (c.documentMessage) return { tipo: "document", mime: c.documentMessage.mimetype ?? null, ...vazio };
  if (c.locationMessage) return { tipo: "location", mime: null, ...vazio };
  if (c.contactMessage) return { tipo: "contact", mime: null, ...vazio };
  return { tipo: "text", mime: null, ...vazio };
}

/**
 * Entrega ao CRM.
 *
 * Mensagem de cliente nao e telemetria: perder uma e perder uma venda. Por
 * isso aqui nada e descartado sem ter sido isolado primeiro.
 *
 * Duas regras diferentes, porque sao dois problemas diferentes:
 *
 * - O CRM recusou o LOTE (400, 413, 422): repetir daria o mesmo erro para
 *   sempre. Entao o lote se DIVIDE, e cada metade tenta sozinha, ate sobrar
 *   a mensagem ruim de verdade. So ela e registrada e deixada para tras.
 *   Antes, qualquer 4xx jogava fora o lote inteiro -- foi assim que o erro
 *   1101 de 29/12 levou junto mensagens que nao tinham nada de errado.
 *
 * - Qualquer outra coisa (5xx, token trocado, rede, Worker hibernando): a
 *   mensagem continua valida e precisa chegar. Insiste com espera que dobra.
 *   Antes eram tres tentativas, e uma oscilacao de trinta segundos ja perdia
 *   a mensagem.
 */
export async function entregarAoCrm(mensagens: MensagemRecebida[]): Promise<void> {
  if (!mensagens.length) return;

  /* A fila comeca com o lote inteiro. Quando um e recusado, ele e trocado
   * pelas duas metades NO MESMO LUGAR: a ordem em que as mensagens chegaram
   * e a ordem em que elas entram no CRM. */
  const fila: MensagemRecebida[][] = [mensagens];

  while (fila.length) {
    const lote = fila[0]!;
    const { ok, status } = await tentarLote(lote);

    if (ok) {
      fila.shift();
      continue;
    }

    if (loteFoiRecusado(status)) {
      const partes = dividirLote(lote);
      if (partes.length) {
        // ainda da para dividir: troca este lote pelas duas metades
        fila.splice(0, 1, ...partes);
        continue;
      }
      /* Sobrou uma so: e ela a ruim. O conteudo vai para o log, que e a
       * ultima chance de alguem recuperar a mao. */
      console.error(
        `[inbox] mensagem recusada pelo CRM (HTTP ${status}):`,
        JSON.stringify(lote.map((m) => ({ de: m.telefone, texto: m.texto?.slice(0, 80) }))),
      );
      fila.shift();
      continue;
    }

    // nao e culpa do lote, e ja insistiu o que tinha de insistir
    console.error(
      `[inbox] NAO ENTREGUE depois de ${TENTATIVAS} tentativas:`,
      JSON.stringify(lote.map((m) => ({ de: m.telefone, texto: m.texto?.slice(0, 80) }))),
    );
    fila.shift();
  }
}

/**
 * Tenta um lote ate conseguir, ou ate o teto de tentativas.
 *
 * Devolve o status da ULTIMA resposta, que e o que diz a quem chamou se o
 * problema foi do lote (divide) ou do caminho (ja insistiu).
 */
async function tentarLote(lote: MensagemRecebida[]): Promise<{ ok: boolean; status: number | null }> {
  let status: number | null = null;

  for (let tentativa = 0; tentativa < TENTATIVAS; tentativa += 1) {
    if (tentativa > 0) await new Promise((ok) => setTimeout(ok, esperaDaEntrega(tentativa - 1)));

    try {
      const resposta = await fetch(`${config.crmUrl}/whatsapp/entrada`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.crmToken}`,
        },
        body: JSON.stringify({ mensagens: lote }),
        signal: AbortSignal.timeout(30_000),
      });

      if (resposta.ok) {
        if (tentativa > 0) console.log(`[inbox] ${lote.length} entregues na tentativa ${tentativa + 1}`);
        return { ok: true, status: resposta.status };
      }

      status = resposta.status;
      // o lote esta errado: insistir e perda de tempo, quem chamou divide
      if (loteFoiRecusado(status)) return { ok: false, status };

      console.warn(`[inbox] tentativa ${tentativa + 1}: HTTP ${status}`);
    } catch (erro) {
      status = null;
      console.warn(`[inbox] tentativa ${tentativa + 1} falhou: ${String(erro).slice(0, 120)}`);
    }
  }

  return { ok: false, status };
}

/**
 * Diz se um JID é um LID.
 *
 * O WhatsApp passou a identificar contatos por LID (`@lid`) em vez do número.
 * Um LID tem 15 dígitos e NÃO é telefone: usá-lo como tal cria cliente que
 * não existe, conversa que não casa com cadastro nenhum e campanha que não
 * alcança ninguém. Foi exatamente o que aconteceu no primeiro teste.
 */
export function ehLid(jid: string): boolean {
  return jid.endsWith("@lid");
}

/** Só os dígitos de um JID, sem o sufixo de aparelho (`:12`). */
export function digitosDoJid(jid: string): string {
  return jid.split("@")[0]!.split(":")[0]!.replace(/\D/g, "");
}

/**
 * `telefoneResolvido` vem de quem tem o socket em mãos (session.ts), porque
 * só lá dá para consultar o mapa LID -> telefone do Baileys.
 */
/**
 * O número tem cara de telefone de verdade?
 *
 * O que chega do WhatsApp nem sempre é telefone: pode ser um identificador
 * interno (LID) que não se deixou converter, ou um número truncado. Gravar
 * isso cria "cliente" que ninguém consegue atender e suja a base que a IA
 * vai ler depois.
 *
 * A faixa é a do padrão internacional. Para o Brasil a regra é mais
 * apertada, porque sabemos o formato: 55 + DDD de 2 + 8 ou 9 dígitos.
 */
export function telefoneValido(numero: string): boolean {
  const d = String(numero).replace(/\D/g, "");
  if (d.length < 8 || d.length > 15) return false;

  if (d.startsWith("55")) {
    if (d.length !== 12 && d.length !== 13) return false;
    const ddd = Number(d.slice(2, 4));
    /* DDD brasileiro vai de 11 a 99, e nenhum começa com 0. */
    if (!Number.isFinite(ddd) || ddd < 11 || ddd > 99) return false;
    /* Celular de 9 dígitos começa com 9; de 8, nunca começa com 0 ou 1. */
    const resto = d.slice(4);
    if (resto.length === 9 && !resto.startsWith("9")) return false;
    if (resto.length === 8 && /^[01]/.test(resto)) return false;
  }

  /* Número todo igual (000000000, 111111111) não existe em lugar nenhum. */
  if (/^(\d)\1+$/.test(d)) return false;

  return true;
}

export function normalizar(m: WAMessage, telefoneResolvido?: string | null): MensagemRecebida | null {
  const jid = m.key.remoteJid ?? "";
  // grupo e status não são atendimento: entrariam no inbox como conversa falsa
  if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast") return null;

  // o alternativo é o telefone quando o principal é LID
  const alternativo = (m.key as { remoteJidAlt?: string }).remoteJidAlt;
  const telefone =
    telefoneResolvido ||
    (alternativo && !ehLid(alternativo) ? digitosDoJid(alternativo) : "") ||
    (!ehLid(jid) ? digitosDoJid(jid) : "");

  // sem telefone de verdade, não grava: melhor perder a mensagem do que
  // encher a base de "clientes" que são identificadores internos
  if (!telefone) {
    console.warn(`[inbox] sem telefone para ${jid}; mensagem ignorada`);
    return null;
  }

  /* Telefone quebrado não entra. Melhor perder uma mensagem do que criar um
   * contato que ninguém consegue responder — e que a IA vai ler como
   * cliente de verdade quando analisar a base. */
  if (!telefoneValido(telefone)) {
    console.warn(`[inbox] telefone fora de formato: "${telefone}" (de ${jid}); mensagem ignorada`);
    return null;
  }

  const { tipo, mime, largura, altura, segundos } = tipoDa(m);
  const texto = textoDa(m);

  /**
   * Mensagem sem texto E sem mídia não é mensagem: é tráfego de protocolo —
   * confirmação de leitura, troca de chave, atualização de aparelho. O
   * WhatsApp manda isso o tempo todo.
   *
   * Entregar esse ruído enche o chat de "Mensagem sem texto", que foi
   * exatamente o que apareceu no primeiro teste.
   */
  const temMidia = Boolean(
    m.message?.imageMessage || m.message?.videoMessage || m.message?.audioMessage ||
    m.message?.documentMessage || m.message?.stickerMessage,
  );
  const temConteudo = Boolean(texto?.trim()) || temMidia ||
    Boolean(m.message?.locationMessage || m.message?.contactMessage);
  if (!temConteudo) return null;

  return {
    externalId: m.key.id ?? `${telefone}-${Date.now()}`,
    telefone,
    nome: m.pushName ?? null,
    texto,
    tipo,
    midiaMime: mime,
    largura,
    altura,
    segundos,
    recebidaEm: new Date(Number(m.messageTimestamp ?? 0) * 1000 || Date.now()).toISOString(),
    deMim: Boolean(m.key.fromMe),
    contaId: config.contaId,
  };
}


/**
 * Recibos de entrega: o que faz o relógio virar ✓ e depois ✓✓.
 *
 * O WhatsApp confirma em etapas — saiu, chegou no aparelho, foi lida. Sem
 * ouvir `messages.update`, a mensagem fica para sempre com o relógio na
 * tela, mesmo já tendo chegado. Quem atende não sabe se o cliente recebeu.
 *
 * Números do Baileys: 1 pendente, 2 no servidor, 3 entregue, 4 lida.
 */
const SITUACOES: Record<number, string> = { 1: "sending", 2: "sent", 3: "delivered", 4: "read", 5: "read" };

export type Recibo = { externalId: string; status: string };

export function recibosDe(atualizacoes: Array<{ key: { id?: string | null; fromMe?: boolean | null }; update: { status?: number | null } }>): Recibo[] {
  const saida: Recibo[] = [];
  for (const { key, update } of atualizacoes) {
    // só interessam as que saíram daqui: o status das recebidas é do outro lado
    if (!key.fromMe || !key.id) continue;
    const status = SITUACOES[Number(update.status ?? 0)];
    if (status) saida.push({ externalId: key.id, status });
  }
  return saida;
}

export async function entregarRecibos(recibos: Recibo[]): Promise<void> {
  if (!recibos.length) return;
  try {
    await fetch(`${config.crmUrl}/whatsapp/recibos`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.crmToken}` },
      body: JSON.stringify({ recibos }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (erro) {
    // recibo perdido só atrasa o tique; a mensagem já saiu
    console.warn("[recibo] falha ao entregar:", String(erro).slice(0, 100));
  }
}
