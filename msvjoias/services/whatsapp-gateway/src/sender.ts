import type { AnyMessageContent } from "@whiskeysockets/baileys";
import { criarUmaVez, uidValido } from "./uma-vez.js";
import { getSocket, getStatus, enderecoNoWhatsApp } from "./session.js";
import { girar, conferirSpintax } from "./spintax.js";

/**
 * Envio.
 *
 * Duas coisas acontecem antes de a mensagem sair: o texto passa pelo spintax
 * (pequenas variações) e o "digitando..." aparece pelo tempo que uma pessoa
 * levaria. Nenhuma das duas muda o conteúdo para o cliente; as duas mudam o
 * padrão que se vê de fora.
 */

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Quanto tempo mostrar "digitando".
 * ~45 ms por caractere, com piso, teto e ±25% de variação — digitar 300
 * caracteres em 1,8s todas as vezes é tão artificial quanto não digitar.
 */
export function tempoDigitando(texto: string, sortear: () => number = Math.random): number {
  const base = Math.min(9_000, Math.max(1_800, texto.length * 45));
  return Math.round(base * (0.75 + sortear() * 0.5));
}

/**
 * `imediato`: a pessoa já digitou de verdade.
 *
 * O "digitando" existe para que a mensagem AUTOMÁTICA não saia no mesmo
 * instante em que a anterior chegou — é o que a faz parecer gente. Aplicar
 * isso à resposta de um atendente é o contrário: ele já digitou, já clicou,
 * e a espera de 2 a 9 segundos vira atraso puro no atendimento ao vivo.
 *
 * No imediato só anunciamos a presença, sem esperar: o cliente vê "digitando"
 * por um instante e a mensagem chega.
 */
async function parecerGente(
  sock: NonNullable<ReturnType<typeof getSocket>>,
  jid: string,
  conteudo: AnyMessageContent,
  imediato = false,
) {
  const texto =
    typeof (conteudo as { text?: string }).text === "string"
      ? (conteudo as { text: string }).text
      : ((conteudo as { caption?: string }).caption ?? "");
  const gravando = "audio" in (conteudo as Record<string, unknown>);
  try {
    await sock.presenceSubscribe(jid);

    /* Ficar disponível ANTES de dizer que está digitando.
     *
     * Era aqui o defeito: a sessão abre com `markOnlineOnConnect: false`,
     * para não roubar as notificações do celular dele -- e conexão marcada
     * como indisponível NÃO transmite "digitando". Uma trava anulava a
     * outra, e o indicador nunca aparecia.
     *
     * Disponível só em volta do envio resolve as duas: o "digitando"
     * aparece, e a conta não fica online a noite toda engolindo as
     * notificações do aparelho. */
    await sock.sendPresenceUpdate("available", jid);
    await sock.sendPresenceUpdate(gravando ? "recording" : "composing", jid);
    if (!imediato) await espera(tempoDigitando(texto));
    await sock.sendPresenceUpdate("paused", jid);
  } catch {
    // presença é enfeite: falha aqui nunca impede o envio
  }
}

/**
 * Sai do ar depois de mandar.
 *
 * Sem isto a conta fica disponível para sempre depois do primeiro envio, e
 * aí as notificações do celular dele param de chegar -- que é justamente o
 * que `markOnlineOnConnect: false` existia para evitar.
 */
async function sairDoAr(sock: NonNullable<ReturnType<typeof getSocket>>, jid: string) {
  try {
    await sock.sendPresenceUpdate("unavailable", jid);
  } catch {
    // idem: enfeite
  }
}

/**
 * Monta o endereço do WhatsApp a partir do telefone.
 *
 * NÃO adivinha país. Pôr 55 em todo número de 10 ou 11 dígitos transformava
 * cliente de fora em brasileiro e a mensagem ia para outra pessoa. O CRM já
 * manda o número com DDI.
 *
 * Serve para conferir o formato. O endereço de ENVIO vem de
 * `enderecoDeEnvio`, porque montar aqui erra sempre que o cadastro e o
 * WhatsApp discordam sobre o nono dígito.
 */
export function jidDe(telefone: string): string {
  const digitos = String(telefone).replace(/\D/g, "");
  if (digitos.length < 8 || digitos.length > 15) {
    throw new Error(`Número inválido para envio: "${telefone}".`);
  }
  return `${digitos}@s.whatsapp.net`;
}

/**
 * O endereço para onde a mensagem vai de verdade.
 *
 * Quem sabe com que endereço o contato existe é o WhatsApp. Muitos celulares
 * brasileiros estão lá sem o nono dígito e muitos cadastros guardam com ele:
 * mandar para o endereço montado na mão entrega a mensagem a ninguém, e o
 * envio ainda aparece como bem-sucedido.
 *
 * Número que não está no WhatsApp vira erro, não silêncio. Em campanha, "não
 * tem WhatsApp" é informação; mensagem que sai para o vazio é prejuízo.
 */
async function enderecoDeEnvio(telefone: string): Promise<string> {
  jidDe(telefone); // confere o formato antes de gastar uma consulta
  const jid = await enderecoNoWhatsApp(telefone);
  if (!jid) {
    throw new Error(`O número ${String(telefone).replace(/\D/g, "")} não está no WhatsApp.`);
  }
  return jid;
}

export type Enviada = { id: string | null; para: string; em: string };

/* Memoria dos envios recentes, por identificador.
 *
 * Fica no modulo, e nao dentro da funcao, porque o pedido repetido chega em
 * OUTRA requisicao HTTP: guardar dentro da funcao nao lembraria nada. */
const umaVez = criarUmaVez<Enviada>();

/**
 * Envia uma vez so quando vem identificador; sem ele, envia como sempre.
 *
 * Quem passa o `uid` e a tela. Sem ele (fila, agente, rotina) nao ha pedido
 * repetido para proteger: cada um ja tem a propria reserva no banco.
 */
function mandar(uid: string | null | undefined, telefone: string, enviar: () => Promise<Enviada>): Promise<Enviada> {
  return uidValido(uid) ? umaVez.fazer(`${telefone} ${uid}`, enviar) : enviar();
}

export async function enviarTexto(telefone: string, texto: string, imediato = false, uid?: string | null): Promise<Enviada> {
  return mandar(uid, telefone, () => enviarTextoAgora(telefone, texto, imediato, uid));
}

async function enviarTextoAgora(telefone: string, texto: string, imediato: boolean, uid?: string | null): Promise<Enviada> {
  const sock = getSocket();
  if (!sock || getStatus().status !== "conectado") {
    throw new Error("WhatsApp desconectado. Leia o QR Code no API Hub.");
  }

  const problemas = conferirSpintax(texto);
  if (problemas.length) {
    // enviar um preço sorteado é pior do que não enviar
    throw new Error(`Spintax recusado: ${problemas.join(" ")}`);
  }

  const jid = await enderecoDeEnvio(telefone);
  const conteudo: AnyMessageContent = { text: girar(texto) };
  await parecerGente(sock, jid, conteudo, imediato);

  /* O identificador da TELA vira o id da mensagem no WhatsApp.
   *
   * E isto que fecha o circulo: a tela sabe o id antes de mandar, entao
   * consegue perguntar depois "essa mensagem ja esta na conversa?" em vez de
   * mandar outra no escuro. */
  const enviada = await sock.sendMessage(jid, conteudo, uidValido(uid) ? { messageId: uid } : {});
  void sairDoAr(sock, jid);
  return {
    id: enviada?.key.id ?? null,
    para: jid.split("@")[0]!,
    em: new Date().toISOString(),
  };
}

export async function enviarMidia(
  telefone: string,
  url: string,
  tipo: "image" | "video" | "audio" | "document",
  legenda?: string | null,
  imediato = false,
): Promise<Enviada> {
  const sock = getSocket();
  if (!sock || getStatus().status !== "conectado") {
    throw new Error("WhatsApp desconectado. Leia o QR Code no API Hub.");
  }

  const jid = await enderecoDeEnvio(telefone);
  const caption = legenda ? girar(legenda) : undefined;
  const conteudo: AnyMessageContent =
    tipo === "image" ? { image: { url }, caption }
    : tipo === "video" ? { video: { url }, caption }
    : tipo === "audio" ? { audio: { url }, mimetype: "audio/ogg; codecs=opus", ptt: true }
    // documento exige mimetype; sem ele o WhatsApp recusa o envio
    : { document: { url }, mimetype: "application/octet-stream", fileName: legenda ?? "arquivo", caption };

  await parecerGente(sock, jid, conteudo, imediato);
  const enviada = await sock.sendMessage(jid, conteudo);
  void sairDoAr(sock, jid);
  return { id: enviada?.key.id ?? null, para: jid.split("@")[0]!, em: new Date().toISOString() };
}
