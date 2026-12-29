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

/**
 * Reconexão bem-sucedida é boa notícia, não defeito.
 *
 * Ela estava indo para o diagnóstico como erro, e apareceu 52 vezes numa
 * tarde: a lista de problemas abertos virou uma lista de "o sistema se
 * recuperou sozinho". Quando tudo é erro, nada é erro — e a queda de verdade
 * fica escondida no meio da boa notícia repetida.
 *
 * Continua no log do gateway e no webhook de alerta, para quem acompanha a
 * saúde da conexão. O que muda é não poluir a tela onde se procura defeito.
 */
const BOA_NOTICIA = new Set(["recuperacao"]);

/**
 * Quanto tempo a conexão precisa ficar fora antes de virar aviso.
 *
 * Queda que se resolve sozinha em segundos não é problema de ninguém. Sem
 * esta espera, toda instabilidade de rede acordava alguém — e quando tudo
 * vira alerta, o alerta de verdade se perde no meio.
 */
const ESPERA_DO_AVISO_MS = 3 * 60 * 1000;

let avisoMarcado: NodeJS.Timeout | null = null;

/**
 * Marca o aviso de queda para daqui a três minutos.
 *
 * Se a conexão voltar antes disso, `cancelarAvisoDeQueda` desmarca e
 * ninguém é incomodado. Só "conectado" cancela: "conectando" é passagem, e
 * se ela zerasse o relógio, uma sequência de tentativas adiaria o aviso para
 * sempre — a conexão ficaria fora a noite inteira sem ninguém saber.
 */
export function marcarAvisoDeQueda(aviso: Aviso): void {
  if (avisoMarcado) return; // já há um relógio correndo; não reinicia
  avisoMarcado = setTimeout(() => {
    avisoMarcado = null;
    void alertar(aviso);
  }, ESPERA_DO_AVISO_MS);
  /* Não segura o processo na hora de desligar. */
  avisoMarcado.unref?.();
}

/** A conexão voltou: desmarca o aviso que estava para sair. */
export function cancelarAvisoDeQueda(): void {
  if (!avisoMarcado) return;
  clearTimeout(avisoMarcado);
  avisoMarcado = null;
}

export async function alertar(aviso: Aviso): Promise<void> {
  const texto = textoDo(aviso);
  console.log(`[alerta] ${texto}`);

  if (BOA_NOTICIA.has(aviso.tipo)) {
    // só o webhook, se houver: o diagnóstico é para problema
    await avisarWebhook(texto, aviso);
    return;
  }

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

  await avisarWebhook(texto, aviso);
}

async function avisarWebhook(texto: string, aviso: Aviso): Promise<void> {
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
