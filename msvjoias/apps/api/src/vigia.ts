import type { Env } from "./types";
import { decifrar } from "./services/secret-crypto";

/**
 * O vigia do gateway.
 *
 * O plano gratuito do Render desliga o serviço após 15 minutos sem visita — e
 * o WhatsApp cai junto. O gateway tem um auto-ping, mas ele só funciona
 * enquanto o serviço está ACORDADO: dormindo, nenhum código dele roda.
 *
 * Por isso a batida vem de fora, a cada 5 minutos. São duas defesas, e as
 * duas são necessárias: o auto-ping mantém acordado, o vigia acorda.
 *
 * Com plano pago nada disto seria preciso.
 */

const TENTATIVAS = 3;

export async function vigiarGateway(env: Env): Promise<void> {
  const endereco = await enderecoDoGateway(env);
  if (!endereco) return; // gateway ainda não configurado: nada a vigiar

  for (let vez = 1; vez <= TENTATIVAS; vez += 1) {
    try {
      // 60s de paciência: acordar do zero no Render leva ~30s, e desistir
      // antes disso faria o vigia sempre falhar justamente quando é preciso
      const resposta = await fetch(`${endereco}/saude`, {
        signal: AbortSignal.timeout(60_000),
      });
      await resposta.body?.cancel();
      if (resposta.ok) {
        if (vez > 1) console.log(`[vigia] gateway acordou na tentativa ${vez}`);
        return;
      }
      console.warn(`[vigia] tentativa ${vez}: HTTP ${resposta.status}`);
    } catch (erro) {
      console.warn(`[vigia] tentativa ${vez} sem resposta: ${String(erro).slice(0, 100)}`);
    }
  }

  // Depois de 3 tentativas de 60s, o serviço não está só dormindo: está fora.
  // Registrar é o que faz alguém descobrir antes de um cliente reclamar.
  await registrarQueda(env, endereco);
}

async function enderecoDoGateway(env: Env): Promise<string | null> {
  const masterKey = (env as unknown as { SECRETS_MASTER_KEY?: string }).SECRETS_MASTER_KEY;
  if (!masterKey) return null;

  const linha = await env.DB.prepare(
    `SELECT value_encrypted FROM integration_secrets
      WHERE provider = 'whatsapp' AND field_key = 'WHATSAPP_GATEWAY_URL' LIMIT 1`,
  ).first<{ value_encrypted: string | null }>().catch(() => null);
  if (!linha?.value_encrypted) return null;

  try {
    return (await decifrar(masterKey, linha.value_encrypted)).trim().replace(/\/+$/, "") || null;
  } catch {
    // chave trocada ou valor corrompido: sem endereço, não há o que vigiar
    return null;
  }
}

async function registrarQueda(env: Env, endereco: string): Promise<void> {
  const agora = new Date().toISOString();
  const mensagem = `Gateway do WhatsApp não respondeu em ${TENTATIVAS} tentativas de 60s.`;
  const impressao = "vigia:gateway-fora-do-ar";

  await env.DB.prepare(
    `INSERT INTO app_errors (id, origin, level, message, screen, context, fingerprint,
                            occurrences, first_seen_at, last_seen_at, resolved, created_at)
     VALUES (?, 'gateway', 'fatal', ?, 'whatsapp-gateway', ?, ?, 1, ?, ?, 0, ?)
     ON CONFLICT(fingerprint) DO UPDATE SET
       occurrences = occurrences + 1,
       last_seen_at = excluded.last_seen_at,
       resolved = 0, resolved_at = NULL`,
  ).bind(crypto.randomUUID(), mensagem, JSON.stringify({ endereco }), impressao, agora, agora, agora)
    .run()
    .catch((erro) => console.error("[vigia] não consegui registrar a queda:", String(erro).slice(0, 120)));
}
