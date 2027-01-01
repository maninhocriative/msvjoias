/**
 * O caminho do aviso até o WhatsApp do dono.
 *
 * Entra na mesma fila de envio das outras mensagens, de propósito: assim
 * respeita o ritmo que protege o número — "digitando", intervalo, teto por
 * hora. Aviso que fura a fila é exatamente o padrão que o WhatsApp
 * reconhece como robô.
 */
import type { Env } from "../types";
import { comoMensagem, levantarODia } from "./relatorio";
import { chaveTelefone, mesmoContato } from "../whatsapp/telefone";
import { silencioAtivo } from "./silencio-db";
import { enfileirar } from "../envio/porta";

/**
 * As travas deste aviso, escritas depois de ele derrubar um número.
 *
 * Em 29/12 a Mel mandou DEZ avisos quase idênticos entre 21h e 8h — um por
 * hora, madrugada adentro, sobre o mesmo assunto. Só havia a trava de uma
 * por hora, e "uma por hora" sem mais nada é vinte e quatro por dia. Somado
 * a um número que reconectava sozinho, foi o bastante para a Meta restringir
 * a conta.
 *
 * Cada uma destas sozinha teria evitado aquilo.
 */

/** Nunca mais de um aviso neste intervalo, por pior que esteja o dia. */
const SILENCIO_MS = 60 * 60 * 1000;

/**
 * O intervalo de verdade, que ele afrouxa sem mexer em código.
 *
 * Uma hora era constante fixa aqui dentro. Quando ele pediu "o aviso pode
 * vir, mas com intervalo", mudar isso exigia deploy -- e ajuste que exige
 * deploy é ajuste que ninguém faz. Agora sai dos ajustes do sistema, com uma
 * hora de piso: abaixo disso volta a ser rajada, que é o que queima número.
 */
const PISO_DO_INTERVALO_MIN = 60;

async function intervaloMin(env: Env): Promise<number> {
  const linha = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'aviso_intervalo_min'",
  ).first<{ value: string }>();
  const pedido = Number(linha?.value ?? "");
  if (!Number.isFinite(pedido) || pedido <= 0) return PISO_DO_INTERVALO_MIN;
  return Math.max(PISO_DO_INTERVALO_MIN, Math.floor(pedido));
}

/** Teto por dia. Aviso demais vira ruído, e ruído ninguém lê. */
const MAXIMO_POR_DIA = 6;

/**
 * Só avisa dentro deste horário, em Manaus.
 *
 * A regra de janela existia para campanha e não valia aqui — e mensagem
 * automática às 3h da manhã é o retrato do que o WhatsApp procura. Problema
 * que apareceu de madrugada espera o dia começar: ninguém ia atender
 * cliente às 3h mesmo.
 */
const HORA_INICIO = 8;
const HORA_FIM = 21;
const MANAUS_UTC = -4;

function dentroDoHorario(agora: Date): boolean {
  const emManaus = new Date(agora.getTime() + MANAUS_UTC * 3_600_000);
  const hora = emManaus.getUTCHours();
  return hora >= HORA_INICIO && hora < HORA_FIM;
}

type Dono = { agenteId: string; agenteNome: string; telefone: string };

/**
 * De quem é o número que recebe o aviso.
 *
 * Sai da memória fundamental do agente pessoal, e não de uma configuração à
 * parte: o número já está escrito lá como parte do vínculo, e manter duas
 * cópias faria uma envelhecer sem ninguém notar.
 */
export async function donoDoAgente(env: Env): Promise<Dono | null> {
  const agente = await env.DB.prepare(
    "SELECT id, nome FROM agents WHERE ativo = 1 AND atende_cliente = 0 ORDER BY created_at LIMIT 1",
  ).first<{ id: string; nome: string }>();
  if (!agente) return null;

  const { results } = await env.DB.prepare(
    "SELECT conteudo FROM agent_memories WHERE agent_id = ? AND fundamental = 1",
  ).bind(agente.id).all<{ conteudo: string }>();

  for (const m of results ?? []) {
    /* Aceita 55 92 98407-8295, 5592984078295 e variações com pontuação. */
    const achado = m.conteudo.match(/\b(\d{2}[\s.-]?\d{2}[\s.-]?\d{4,5}[\s.-]?\d{4})\b/);
    if (!achado) continue;
    const telefone = achado[1]!.replace(/\D/g, "");
    if (telefone.length >= 12 && telefone.length <= 13) {
      return { agenteId: agente.id, agenteNome: agente.nome, telefone };
    }
  }
  return null;
}

/**
 * A conversa com o dono, por qualquer forma do número dele.
 *
 * Isto nasceu errado: a memória guarda o número COM o nono dígito e o
 * WhatsApp entrega as mensagens dele SEM. O resultado foi duas conversas
 * para a mesma pessoa — a Mel avisava numa e ele escrevia na outra, e ela
 * parecia estar ignorando ele.
 */
export async function conversaDoDono(env: Env, dono: Dono): Promise<string> {
  /* Uma consulta, pela chave.
   *
   * Antes era um laço pelas variações do número, procurando pelo texto exato
   * de cada uma -- jeito de contornar o nono dígito em vez de resolvê-lo.
   * Agora a chave já é a mesma para as duas formas, e `interna DESC` continua
   * preferindo a conversa dos avisos quando ela existe. */
  const existe = await env.DB.prepare(
    "SELECT id FROM conversations WHERE phone_key = ? ORDER BY interna DESC LIMIT 1",
  ).bind(chaveTelefone(dono.telefone)).first<{ id: string }>();
  if (existe) return existe.id;

  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO conversations
       (id, channel, channel_conversation_id, channel_customer_id, customer_name,
        current_agent, status, interna, created_at, updated_at)
     VALUES (?, 'whatsapp', ?, ?, ?, ?, 'open', 1, ?, ?)`,
  ).bind(id, `interna:${dono.telefone}`, dono.telefone, dono.agenteNome, dono.agenteNome, agora, agora).run();

  return id;
}

export type Resultado =
  | { avisou: false; motivo: string }
  | { avisou: true; texto: string };

/**
 * Dois avisos dizem a mesma coisa?
 *
 * Compara sem os números, porque "esperando há 3h" e "esperando há 4h" são
 * o MESMO assunto: o tempo muda sozinho a cada hora e faria toda repetição
 * parecer novidade. Foi exatamente assim que dez avisos iguais passaram.
 */
function semDiferenca(a: string, b: string): boolean {
  const limpar = (t: string) => t.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  return limpar(a) === limpar(b);
}

export async function avisarODonoSePreciso(env: Env, agora = new Date()): Promise<Resultado> {
  if (!dentroDoHorario(agora)) {
    return { avisou: false, motivo: "fora do horário de avisar" };
  }

  const dono = await donoDoAgente(env);
  if (!dono) return { avisou: false, motivo: "nenhum agente pessoal com número na memória" };

  const conversaId = await conversaDoDono(env, dono);

  /* Ele mandou parar. Isto vem antes de qualquer conta: a ordem dele vale
   * mais do que o teto, o intervalo e a urgência do achado.
   *
   * Em 31/12 esta linha não existia, e os avisos continuaram depois de ele
   * pedir para pararem -- ele leu como desobediência, e com razão: do lado de
   * fora não há diferença. */
  const calada = await silencioAtivo(env);
  if (calada) return { avisou: false, motivo: `mandou parar; calada até ${calada}` };

  /* Silêncio entre avisos, conferido na própria fila: dois ciclos do cron
   * podem correr juntos, e a conta só está certa se a prova vier do banco. */
  const recente = await env.DB.prepare(
    `SELECT 1 FROM outbox_messages
      WHERE conversation_id = ? AND created_at >= ?
      LIMIT 1`,
  ).bind(conversaId, new Date(Date.now() - (await intervaloMin(env)) * 60_000).toISOString()).first();

  if (recente) return { avisou: false, motivo: "já avisei há menos de uma hora" };

  /* Teto do dia, contado na própria fila: dois ciclos do cron podem correr
   * juntos, e a conta só está certa se a prova vier do banco. */
  const hoje = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM outbox_messages
      WHERE conversation_id = ? AND created_at >= ?`,
  ).bind(conversaId, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .first<{ n: number }>();

  if (Number(hoje?.n ?? 0) >= MAXIMO_POR_DIA) {
    return { avisou: false, motivo: `já avisei ${hoje!.n} vezes nas últimas 24h` };
  }

  const achados = await levantarODia(env);
  const texto = comoMensagem(achados, dono.agenteNome);
  if (!texto) return { avisou: false, motivo: "nada que justifique interromper" };

  /* Nada mudou desde o último aviso: repetir não informa, só incomoda — e
   * dez mensagens iguais seguidas é o padrão que faz o WhatsApp olhar torto
   * para o número. */
  const anterior = await env.DB.prepare(
    `SELECT body FROM outbox_messages
      WHERE conversation_id = ?
      ORDER BY created_at DESC LIMIT 1`,
  ).bind(conversaId).first<{ body: string }>();

  if (anterior?.body && semDiferenca(anterior.body, texto)) {
    return { avisou: false, motivo: "o mesmo aviso de antes; não repito" };
  }

  const agoraIso = agora.toISOString();
  /* Pela porta única: é lá que moram o horário, o teto e a rajada, num
   * lugar só. Antes cada caminho tinha as travas que o autor lembrou de
   * pôr, e foi por um desses buracos que saíram dez avisos de madrugada. */
  const posta = await enfileirar(env, {
    conversaId,
    telefone: dono.telefone,
    texto,
    origem: "aviso",
  });

  if (!posta.enfileirou) {
    return { avisou: false, motivo: posta.motivo };
  }

  return { avisou: true, texto };
}
