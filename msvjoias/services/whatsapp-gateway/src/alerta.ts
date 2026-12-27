import { config } from "./config.js";

/**
 * Avisa quando a conexão cai.
 *
 * Nenhuma trava de comportamento impede o WhatsApp de mudar o protocolo web.
 * Quando isso acontece o Baileys cai e só volta com a biblioteca atualizada.
 * Sem aviso, o número fica mudo e ninguém percebe até um cliente reclamar.
 */

/** Códigos que indicam mudança de protocolo, não erro de rede. */
const CODIGOS_DE_PROTOCOLO = new Set([405, 428, 440, 515]);

export function ehProvavelProtocolo(codigo: number | null): boolean {
  return codigo !== null && CODIGOS_DE_PROTOCOLO.has(codigo);
}

export type Aviso = {
  tipo: "queda" | "precisa_qr" | "recuperacao" | "deslogado";
  status: string;
  motivo: string | null;
  codigo?: number | null;
};

export async function alertar(aviso: Aviso): Promise<void> {
  const texto = textoDo(aviso);
  console.log(`[alerta] ${texto}`);

  // o CRM registra sempre: é lá que a pessoa vai procurar
  await fetch(`${config.crmUrl}/errors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      tela: "whatsapp-gateway",
      mensagem: texto,
      detalhe: JSON.stringify(aviso),
      origem: "gateway",
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});

  if (!config.alertaWebhook) return;
  await fetch(config.alertaWebhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ texto, ...aviso }),
    signal: AbortSignal.timeout(10_000),
  }).catch((erro) => console.error("[alerta] webhook falhou:", String(erro).slice(0, 100)));
}

function textoDo(aviso: Aviso): string {
  switch (aviso.tipo) {
    case "recuperacao":
      return "WhatsApp reconectado. O número voltou a responder.";
    case "precisa_qr":
      return "WhatsApp precisa de novo pareamento. Leia o QR Code em Configurações › API Hub › WhatsApp.";
    case "deslogado":
      return "WhatsApp foi desconectado pelo aparelho. É preciso parear de novo pelo QR Code.";
    case "queda":
      return ehProvavelProtocolo(aviso.codigo ?? null)
        ? `WhatsApp caiu com código ${aviso.codigo}, que costuma ser mudança de protocolo. Pode ser preciso atualizar o Baileys.`
        : `WhatsApp caiu: ${aviso.motivo ?? "motivo desconhecido"}. Tentando reconectar.`;
  }
}
