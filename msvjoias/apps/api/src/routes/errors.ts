/**
 * Registro de erros.
 *
 * Erro em silencio custa horas. Aqui tudo que falha — na tela, na API ou no
 * gateway — vira uma linha com contexto suficiente para achar a causa sem
 * precisar reproduzir.
 *
 * Erros iguais nao viram linhas novas: agrupam pela assinatura e somam
 * ocorrencias, senao um erro em laco enche o banco e esconde todo o resto.
 */
import { jsonResponse } from "../http/cors";
import type { AuthPrincipal } from "../middleware/auth";
import type { Env } from "../types";

const agora = () => new Date().toISOString();

/** Assinatura do erro: mesma origem + tela + mensagem normalizada = mesmo problema. */
async function assinatura(origem: string, tela: string | null, mensagem: string): Promise<string> {
  // tira ids, numeros e datas da mensagem para o agrupamento nao estourar
  const base = `${origem}|${tela ?? "-"}|${mensagem
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, "<data>")
    .replace(/\b\d{3,}\b/g, "<n>")
    .slice(0, 200)}`;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base));
  return [...new Uint8Array(bytes)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * POST /errors — registra um erro.
 *
 * Nao exige autenticacao: erro de quem nem conseguiu logar tambem precisa ser
 * visto. Em troca, so aceita o essencial e corta tamanho, para nao virar porta
 * de entrada de lixo.
 */
export async function handleReportError(env: Env, request: Request): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { return jsonResponse({ error: "JSON inválido" }, { status: 400 }); }

  const mensagem = String(corpo?.mensagem ?? "").trim().slice(0, 1000);
  if (!mensagem) return jsonResponse({ error: "mensagem é obrigatória" }, { status: 400 });

  const origem = ["front", "api", "gateway", "agente"].includes(corpo?.origem) ? corpo.origem : "front";
  const nivel = ["erro", "aviso", "fatal"].includes(corpo?.nivel) ? corpo.nivel : "erro";
  const tela = corpo?.tela ? String(corpo.tela).slice(0, 60) : null;
  const fp = await assinatura(origem, tela, mensagem);
  const ts = agora();

  // se ja existe, soma ocorrencia e reabre se estava resolvido
  const existente = await env.DB.prepare("SELECT id, occurrences FROM app_errors WHERE fingerprint = ?")
    .bind(fp).first<any>();

  if (existente) {
    await env.DB.prepare(
      `UPDATE app_errors
          SET occurrences = occurrences + 1, last_seen_at = ?, resolved = 0, resolved_at = NULL
        WHERE fingerprint = ?`,
    ).bind(ts, fp).run();
    return jsonResponse({ registrado: true, agrupado: true, ocorrencias: (existente.occurrences ?? 0) + 1 });
  }

  await env.DB.prepare(
    `INSERT INTO app_errors
       (id, origin, level, message, stack, code, screen, route, http_status,
        user_id, user_email, user_agent, fingerprint, occurrences,
        first_seen_at, last_seen_at, context, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), origem, nivel, mensagem,
    corpo?.stack ? String(corpo.stack).slice(0, 4000) : null,
    corpo?.codigo ? String(corpo.codigo).slice(0, 60) : null,
    tela,
    corpo?.rota ? String(corpo.rota).slice(0, 200) : null,
    Number.isFinite(Number(corpo?.httpStatus)) ? Number(corpo.httpStatus) : null,
    corpo?.usuarioId ? String(corpo.usuarioId).slice(0, 60) : null,
    corpo?.usuarioEmail ? String(corpo.usuarioEmail).slice(0, 160) : null,
    (request.headers.get("user-agent") ?? "").slice(0, 300) || null,
    fp, ts, ts,
    corpo?.contexto ? JSON.stringify(corpo.contexto).slice(0, 2000) : null,
    ts,
  ).run();

  return jsonResponse({ registrado: true, agrupado: false }, { status: 201 });
}

/** GET /errors — lista para a tela de diagnóstico. */
export async function handleErrors(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origem = url.searchParams.get("origem");
  const resolvidos = url.searchParams.get("resolvidos") === "1";
  const limite = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? 80)));

  const where: string[] = [`resolved = ${resolvidos ? 1 : 0}`];
  const params: unknown[] = [];
  if (origem) { where.push("origin = ?"); params.push(origem); }

  const [linhas, resumo] = await Promise.all([
    env.DB.prepare(
      `SELECT id, origin, level, message, code, screen, route, http_status,
              user_email, occurrences, first_seen_at, last_seen_at, resolved, stack, context
         FROM app_errors
        WHERE ${where.join(" AND ")}
        ORDER BY last_seen_at DESC LIMIT ?`,
    ).bind(...(params as any[]), limite).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS abertos,
              COALESCE(SUM(occurrences), 0) AS ocorrencias,
              SUM(CASE WHEN level = 'fatal' THEN 1 ELSE 0 END) AS fatais,
              SUM(CASE WHEN last_seen_at > datetime('now', '-1 day') THEN 1 ELSE 0 END) AS ultimas_24h
         FROM app_errors WHERE resolved = 0`,
    ).first<any>(),
  ]);

  return jsonResponse({
    erros: linhas.results ?? [],
    resumo: {
      abertos: resumo?.abertos ?? 0,
      ocorrencias: resumo?.ocorrencias ?? 0,
      fatais: resumo?.fatais ?? 0,
      ultimas24h: resumo?.ultimas_24h ?? 0,
    },
  });
}

/** PATCH /errors/:id — marca como resolvido (ou reabre). */
export async function handleResolveError(
  env: Env, id: string, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  let corpo: any;
  try { corpo = await request.json(); } catch { corpo = {}; }
  const resolver = corpo?.resolvido !== false;

  await env.DB.prepare(
    `UPDATE app_errors
        SET resolved = ?, resolved_at = ?, resolved_by = ?, notes = COALESCE(?, notes)
      WHERE id = ?`,
  ).bind(resolver ? 1 : 0, resolver ? agora() : null, resolver ? principal.id : null,
         corpo?.observacao ? String(corpo.observacao).slice(0, 500) : null, id).run();

  return jsonResponse({ id, resolvido: resolver });
}

/** DELETE /errors/resolvidos — limpa o que já foi tratado. */
export async function handleClearResolvedErrors(env: Env): Promise<Response> {
  const r = await env.DB.prepare("DELETE FROM app_errors WHERE resolved = 1").run();
  return jsonResponse({ removidos: r.meta?.changes ?? 0 });
}
