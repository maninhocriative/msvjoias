import type { Env } from "../types";
import type { AuthPrincipal } from "../middleware/auth";
import { jsonResponse } from "../http/cors";
import { urlDaImagem } from "../catalogo/card";

/**
 * Agentes de IA — no D1, na Cloudflare.
 *
 * Decidido com o Thiago: o agente roda perto de onde a conversa acontece, e
 * lê o que entra de agora em diante. O histórico antigo fica no Supabase
 * para consulta em campanha, não como memória do agente.
 */

const agora = () => new Date().toISOString();

type LinhaAgente = {
  id: string; nome: string; papel: string | null; foto_key: string | null;
  modelo: string; instrucoes: string | null; ativo: number;
  limite_conversas: number; criado_por: string | null;
  created_at: string; updated_at: string;
};

function montar(l: LinhaAgente, base: string) {
  return {
    id: l.id,
    nome: l.nome,
    papel: l.papel,
    /* A URL da foto nasce aqui, derivada da chave. Guardar a URL pronta faz
     * troca de foto não valer nos lugares que já copiaram o endereço — foi
     * o que deixou cards de produto sem imagem. */
    foto: urlDaImagem(base, l.foto_key),
    modelo: l.modelo,
    instrucoes: l.instrucoes,
    ativo: Boolean(l.ativo),
    limite_conversas: Number(l.limite_conversas ?? 0),
    criado_por: l.criado_por,
    atualizado_em: l.updated_at,
  };
}

/** GET /agentes */
export async function handleListarAgentes(env: Env, request: Request): Promise<Response> {
  const base = new URL(request.url).origin;
  const { results } = await env.DB.prepare(
    "SELECT * FROM agents ORDER BY ativo DESC, nome",
  ).all<LinhaAgente>();

  /* Quantas conversas cada agente está atendendo agora. Agente ligado sem
   * conversa nenhuma pode ser sinal de que ninguém o está acionando — e
   * isso não aparece se a tela mostrar só ligado/desligado. */
  const { results: usos } = await env.DB.prepare(
    `SELECT current_agent AS agente, COUNT(*) AS conversas
       FROM conversations
      WHERE current_agent IS NOT NULL AND current_agent != 'human'
      GROUP BY current_agent`,
  ).all<any>();
  const porNome = new Map((usos ?? []).map((u: any) => [u.agente, Number(u.conversas)]));

  return jsonResponse({
    agentes: (results ?? []).map((l) => ({
      ...montar(l, base),
      conversas_agora: porNome.get(l.nome) ?? 0,
    })),
  });
}

/** POST /agentes — cria. Nasce desligado, sempre. */
export async function handleCriarAgente(
  env: Env, request: Request, principal: AuthPrincipal,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const nome = String(corpo.nome ?? "").trim();
  if (!nome) return jsonResponse({ error: "Informe o nome do agente." }, { status: 422 });

  const jaExiste = await env.DB.prepare("SELECT id FROM agents WHERE nome = ?").bind(nome).first();
  if (jaExiste) return jsonResponse({ error: `Já existe um agente chamado "${nome}".` }, { status: 409 });

  const id = crypto.randomUUID();
  const ts = agora();
  await env.DB.prepare(
    `INSERT INTO agents (id, nome, papel, foto_key, modelo, instrucoes, ativo,
                         limite_conversas, criado_por, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  ).bind(
    id, nome, String(corpo.papel ?? "").trim() || null,
    String(corpo.foto_key ?? "").trim() || null,
    String(corpo.modelo ?? "gpt-4.1-mini").trim(),
    String(corpo.instrucoes ?? "").trim() || null,
    Math.max(0, Math.round(Number(corpo.limite_conversas ?? 0))),
    principal.email || principal.id, ts, ts,
  ).run();

  const base = new URL(request.url).origin;
  const criado = await env.DB.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<LinhaAgente>();
  return jsonResponse({
    agente: criado ? montar(criado, base) : null,
    aviso: "Criado desligado. Ligue quando as instruções estiverem prontas.",
  }, { status: 201 });
}

/** PATCH /agentes/:id */
export async function handleAtualizarAgente(
  env: Env, id: string, request: Request,
): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const campos: string[] = [];
  const params: unknown[] = [];
  const mapa: Record<string, string> = {
    nome: "nome", papel: "papel", foto_key: "foto_key",
    modelo: "modelo", instrucoes: "instrucoes",
  };
  for (const [chave, coluna] of Object.entries(mapa)) {
    if (corpo[chave] !== undefined) {
      campos.push(`${coluna} = ?`);
      params.push(String(corpo[chave]).trim() || null);
    }
  }
  if (corpo.ativo !== undefined) { campos.push("ativo = ?"); params.push(corpo.ativo ? 1 : 0); }
  if (corpo.limite_conversas !== undefined) {
    campos.push("limite_conversas = ?");
    params.push(Math.max(0, Math.round(Number(corpo.limite_conversas))));
  }
  if (!campos.length) return jsonResponse({ error: "Nada para atualizar." }, { status: 400 });

  campos.push("updated_at = ?");
  params.push(agora(), id);

  await env.DB.prepare(`UPDATE agents SET ${campos.join(", ")} WHERE id = ?`)
    .bind(...(params as any[])).run();

  const base = new URL(request.url).origin;
  const atual = await env.DB.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<LinhaAgente>();
  if (!atual) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });
  return jsonResponse({ agente: montar(atual, base) });
}

/** DELETE /agentes/:id */
export async function handleApagarAgente(env: Env, id: string): Promise<Response> {
  const a = await env.DB.prepare("SELECT nome, ativo FROM agents WHERE id = ?")
    .bind(id).first<{ nome: string; ativo: number }>();
  if (!a) return jsonResponse({ error: "Agente não encontrado." }, { status: 404 });

  /* Agente ligado não é apagado de primeira: pode estar no meio de uma
   * conversa, e sumir calado deixaria o cliente falando sozinho. */
  if (a.ativo) {
    return jsonResponse(
      { error: `"${a.nome}" está ligado. Desligue antes de apagar.` },
      { status: 409 },
    );
  }

  await env.DB.prepare("DELETE FROM agents WHERE id = ?").bind(id).run();
  return jsonResponse({ ok: true, nome: a.nome });
}
