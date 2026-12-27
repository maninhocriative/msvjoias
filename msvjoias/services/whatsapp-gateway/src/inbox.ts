import type { WAMessage } from "@whiskeysockets/baileys";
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

function tipoDa(m: WAMessage): { tipo: string; mime: string | null } {
  const c = m.message;
  if (!c) return { tipo: "desconhecido", mime: null };
  if (c.imageMessage) return { tipo: "image", mime: c.imageMessage.mimetype ?? null };
  if (c.videoMessage) return { tipo: "video", mime: c.videoMessage.mimetype ?? null };
  if (c.audioMessage) return { tipo: c.audioMessage.ptt ? "ptt" : "audio", mime: c.audioMessage.mimetype ?? null };
  if (c.documentMessage) return { tipo: "document", mime: c.documentMessage.mimetype ?? null };
  if (c.stickerMessage) return { tipo: "sticker", mime: c.stickerMessage.mimetype ?? null };
  if (c.locationMessage) return { tipo: "location", mime: null };
  if (c.contactMessage) return { tipo: "contact", mime: null };
  return { tipo: "text", mime: null };
}

/** Entrega uma leva ao CRM. Falha não derruba a conexão: só perde a leva. */
export async function entregarAoCrm(mensagens: MensagemRecebida[]): Promise<void> {
  if (!mensagens.length) return;
  try {
    const resposta = await fetch(`${config.crmUrl}/whatsapp/entrada`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.crmToken}`,
      },
      body: JSON.stringify({ mensagens }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!resposta.ok) {
      console.error(`[inbox] CRM recusou ${mensagens.length} mensagens: HTTP ${resposta.status}`);
    }
  } catch (erro) {
    console.error("[inbox] falha ao entregar:", String(erro).slice(0, 140));
  }
}

export function normalizar(m: WAMessage): MensagemRecebida | null {
  const jid = m.key.remoteJid ?? "";
  // grupo e status não são atendimento: entrariam no inbox como conversa falsa
  if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast") return null;

  const telefone = jid.split("@")[0]!.split(":")[0]!.replace(/\D/g, "");
  if (!telefone) return null;

  const { tipo, mime } = tipoDa(m);
  return {
    externalId: m.key.id ?? `${telefone}-${Date.now()}`,
    telefone,
    nome: m.pushName ?? null,
    texto: textoDa(m),
    tipo,
    midiaMime: mime,
    recebidaEm: new Date(Number(m.messageTimestamp ?? 0) * 1000 || Date.now()).toISOString(),
    deMim: Boolean(m.key.fromMe),
    contaId: config.contaId,
  };
}
