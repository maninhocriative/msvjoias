/**
 * O que faz a campanha realmente sair.
 *
 * Tudo o mais já existia — público, política, prévia, aprovação — e nada
 * saía: a tela prometia disparo e a lista ficava parada.
 *
 * As travas aqui não são zelo excessivo. A base é fria: 2.005 dos 2.007
 * contatos estão parados há mais de 90 dias, e disparar para base fria num
 * número novo é a receita conhecida de bloqueio. O número da loja é um só.
 */
import type { Env } from "../types";
import { dentroDaJanela, type Politica } from "./publico";
import { chaveTelefone } from "../whatsapp/telefone.js";

/**
 * Um envio por ciclo do cron.
 *
 * O cron roda a cada 5 minutos: dá 12 por hora, abaixo do teto de 30 do
 * gateway. Mandar o lote inteiro de uma vez e deixar a fila do gateway
 * segurar funcionaria — mas aí o teto que protege o número seria o último
 * da corrente, e qualquer defeito nele vira disparo em massa.
 */
const POR_CICLO = 1;

export type Resultado =
  | { enviou: false; motivo: string }
  | { enviou: true; campanha: string; para: string };

async function lerPolitica(env: Env): Promise<Politica> {
  const p = await env.DB.prepare("SELECT * FROM campaign_policy WHERE id = 1").first<Politica>();
  return p ?? {
    intervalo_minimo_dias: 30, teto_dia: 60,
    hora_inicio: 9, hora_fim: 20, dias_semana: "1,2,3,4,5,6",
  } as Politica;
}

/**
 * Quantos já saíram hoje, somando TODAS as campanhas.
 *
 * O corte do dia vem de fora, calculado em JavaScript, e não de
 * `datetime('now')` do banco. Os dois relógios coincidem em produção, mas
 * a gravação usa o do JavaScript — e teto conferido com um relógio e
 * gravado com outro é o tipo de divergência que só aparece na virada do
 * dia, quando ninguém está olhando.
 */
async function enviadosHoje(env: Env, inicioDoDia: string): Promise<number> {
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM campaign_targets
      WHERE status = 'enviado' AND sent_at >= ?`,
  ).bind(inicioDoDia).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/** O começo do dia de hoje em Manaus, em ISO. */
function inicioDoDiaEmManaus(agora: Date): string {
  const MANAUS_UTC = -4;
  const emManaus = new Date(agora.getTime() + MANAUS_UTC * 3_600_000);
  emManaus.setUTCHours(0, 0, 0, 0);
  return new Date(emManaus.getTime() - MANAUS_UTC * 3_600_000).toISOString();
}

/** A conversa daquele telefone, criando se ainda não houver. */
async function conversaDe(env: Env, telefone: string, nome: string | null): Promise<string> {
  const existe = await env.DB.prepare(
    "SELECT id FROM conversations WHERE phone_key = ? AND interna = 0 LIMIT 1",
  ).bind(chaveTelefone(telefone)).first<{ id: string }>();
  if (existe) return existe.id;

  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO conversations
       (id, channel, channel_conversation_id, channel_customer_id, customer_name,
        status, interna, created_at, updated_at)
     VALUES (?, 'whatsapp', ?, ?, ?, 'open', 0, ?, ?)`,
  ).bind(id, `wa:${telefone}`, telefone, nome, agora, agora).run();
  return id;
}

/**
 * Tira um alvo da fila e manda.
 *
 * A reserva é atômica: o alvo sai de 'previsto' numa única operação que já
 * devolve a linha. Duas rotinas correndo juntas não pegam o mesmo — e se o
 * processo morrer no meio, ele fica em 'enviando' e NÃO é reenviado
 * sozinho. Na dúvida, não repete: mandar duas vezes para a mesma pessoa é o
 * que faz ela bloquear o número.
 */
export async function rodarCampanhas(env: Env, agora = new Date()): Promise<Resultado> {
  const politica = await lerPolitica(env);

  const janela = dentroDaJanela(politica, agora);
  if (!janela.ok) return { enviou: false, motivo: janela.motivo ?? "fora da janela" };

  const jaHoje = await enviadosHoje(env, inicioDoDiaEmManaus(agora));
  if (jaHoje >= politica.teto_dia) {
    return { enviou: false, motivo: `teto do dia atingido (${jaHoje}/${politica.teto_dia})` };
  }

  /* Só campanha aprovada por uma pessoa. Criar e aprovar são dois gestos:
   * quem cria está escrevendo, quem aprova está decidindo mandar. */
  const reservados = await env.DB.prepare(
    `UPDATE campaign_targets
        SET status = 'enviando', updated_at = datetime('now')
      WHERE id IN (
        SELECT t.id FROM campaign_targets t
          JOIN campaigns c ON c.id = t.campaign_id
         WHERE t.status = 'previsto'
           AND c.status = 'aprovada'
         ORDER BY t.created_at
         LIMIT ?
      )
        AND status = 'previsto'
    RETURNING id, campaign_id, phone, nome`,
  ).bind(POR_CICLO).all<{ id: string; campaign_id: string; phone: string; nome: string | null }>();

  const alvo = (reservados.results ?? [])[0];
  if (!alvo) return { enviou: false, motivo: "nenhum alvo previsto em campanha aprovada" };

  const campanha = await env.DB.prepare(
    "SELECT nome, mensagem FROM campaigns WHERE id = ?",
  ).bind(alvo.campaign_id).first<{ nome: string; mensagem: string | null }>();

  if (!campanha?.mensagem) {
    await env.DB.prepare(
      "UPDATE campaign_targets SET status = 'falhou', motivo = 'campanha sem mensagem' WHERE id = ?",
    ).bind(alvo.id).run();
    return { enviou: false, motivo: "campanha sem mensagem" };
  }

  const conversaId = await conversaDe(env, alvo.phone, alvo.nome);
  const outboxId = crypto.randomUUID();
  const agoraIso = agora.toISOString();

  /* Entra na fila comum, não sai direto: é lá que estão o "digitando", o
   * intervalo entre mensagens e o teto por hora que protegem o número. */
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO outbox_messages
         (id, conversation_id, channel, to_channel_customer_id, message_type, body,
          status, attempts, scheduled_for, created_at, updated_at)
       VALUES (?, ?, 'whatsapp', ?, 'text', ?, 'pending', 0, ?, ?, ?)`,
    ).bind(outboxId, conversaId, alvo.phone, campanha.mensagem, agoraIso, agoraIso, agoraIso),

    env.DB.prepare(
      `UPDATE campaign_targets
          SET status = 'enviado', outbox_id = ?, sent_at = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(outboxId, agoraIso, agoraIso, alvo.id),

    env.DB.prepare(
      "UPDATE campaigns SET total_enviado = total_enviado + 1, updated_at = ? WHERE id = ?",
    ).bind(agoraIso, alvo.campaign_id),

    /* Registra o contato: é o que a próxima campanha lê para não escrever
     * de novo para quem acabou de receber. */
    env.DB.prepare(
      `INSERT INTO marketing_contacts (id, phone, campaign_id, sent_at)
       VALUES (?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), alvo.phone, alvo.campaign_id, agoraIso),
  ]);

  /* Campanha que esvaziou a lista encerra sozinha, senão fica "aprovada"
   * para sempre e ninguém sabe se terminou ou travou. */
  const restam = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM campaign_targets WHERE campaign_id = ? AND status = 'previsto'",
  ).bind(alvo.campaign_id).first<{ n: number }>();

  if (Number(restam?.n ?? 0) === 0) {
    await env.DB.prepare(
      "UPDATE campaigns SET status = 'concluida', updated_at = ? WHERE id = ?",
    ).bind(agoraIso, alvo.campaign_id).run();
  }

  return { enviou: true, campanha: campanha.nome, para: alvo.phone };
}
