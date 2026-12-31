import type { Env } from "../types";
import { jsonResponse } from "../http/cors";
import { chaveTelefone } from "../whatsapp/telefone.js";

/**
 * Etiquetas de lead.
 *
 * A etiqueta nao e enfeite do chat: e o que liga a conversa ao cadastro do
 * cliente. Marcar "interesse" aqui tem de aparecer no cliente, porque e desse
 * dado que sai o follow-up dirigido ("teve interesse ha 6 dias e nao comprou")
 * em vez do disparo em massa, que e o que derruba numero.
 */

export type LeadLabel = {
  id: string;
  slug: string;
  name: string;
  color: string;
  kind: "etapa" | "livre";
  sort_order: number;
  system: number;
};

/** Normaliza para slug: sem acento, minusculo, com hifen. */
export function slugDeEtiqueta(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export async function handleListLabels(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, slug, name, color, kind, sort_order, system FROM lead_labels ORDER BY kind DESC, sort_order, name",
  ).all<LeadLabel>();
  return jsonResponse({ labels: results ?? [] });
}

export async function handleCreateLabel(env: Env, request: Request): Promise<Response> {
  const corpo = (await request.json().catch(() => ({}))) as { name?: string; color?: string; kind?: string };
  const name = String(corpo.name ?? "").trim().slice(0, 40);
  if (!name) return jsonResponse({ error: "Informe o nome da etiqueta." }, { status: 400 });

  const slug = slugDeEtiqueta(name);
  if (!slug) return jsonResponse({ error: "Nome invalido para etiqueta." }, { status: 400 });

  const kind = corpo.kind === "etapa" ? "etapa" : "livre";
  const color = /^#[0-9a-fA-F]{6}$/.test(String(corpo.color ?? "")) ? String(corpo.color) : corDeterminista(slug);

  const existente = await env.DB.prepare("SELECT id, slug, name, color, kind, sort_order, system FROM lead_labels WHERE slug = ?")
    .bind(slug)
    .first<LeadLabel>();
  // criar uma etiqueta que ja existe nao e erro: devolve a que ja esta la
  if (existente) return jsonResponse({ label: existente, created: false });

  const label: LeadLabel = { id: crypto.randomUUID(), slug, name, color, kind, sort_order: 500, system: 0 };
  await env.DB.prepare(
    "INSERT INTO lead_labels (id, slug, name, color, kind, sort_order, system, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
  )
    .bind(label.id, label.slug, label.name, label.color, label.kind, label.sort_order, new Date().toISOString())
    .run();
  return jsonResponse({ label, created: true });
}

export async function handleDeleteLabel(env: Env, labelId: string): Promise<Response> {
  const label = await env.DB.prepare("SELECT slug, system FROM lead_labels WHERE id = ?").bind(labelId).first<{ slug: string; system: number }>();
  if (!label) return jsonResponse({ error: "Etiqueta nao encontrada." }, { status: 404 });
  if (label.system) return jsonResponse({ error: "Etapa do funil nao pode ser apagada." }, { status: 400 });
  await env.DB.prepare("DELETE FROM lead_labels WHERE id = ?").bind(labelId).run();
  return jsonResponse({ ok: true });
}

/** Cor estavel a partir do nome: a mesma etiqueta tem sempre a mesma cor. */
function corDeterminista(slug: string): string {
  const paleta = ["#0ea5e9", "#a855f7", "#f59e0b", "#10b981", "#ef4444", "#14b8a6", "#8b5cf6", "#f43f5e", "#64748b"];
  let soma = 0;
  for (let i = 0; i < slug.length; i += 1) soma = (soma * 31 + slug.charCodeAt(i)) >>> 0;
  return paleta[soma % paleta.length];
}

/**
 * Espelha as etiquetas da conversa no cadastro do cliente.
 *
 * Devolve o que mudou, para a tela conseguir dizer a verdade sobre o efeito
 * ("etapa do cliente agora e Interesse") em vez de um "salvo" generico.
 */
export async function espelharNoCliente(
  env: Env,
  conversationId: string,
  tags: string[],
): Promise<{ customerId: string | null; stage: string | null }> {
  const conversa = await env.DB.prepare(
    "SELECT channel_customer_id, customer_name, customer_ref FROM conversations WHERE id = ?",
  )
    .bind(conversationId)
    .first<{ channel_customer_id: string | null; customer_name: string | null; customer_ref: string | null }>();
  if (!conversa) return { customerId: null, stage: null };

  const agora = new Date().toISOString();
  const customerId = await acharOuCriarCliente(env, conversa, agora);
  if (!customerId) return { customerId: null, stage: null };

  // qual das etiquetas e etapa do funil (so uma vale, a de maior ordem)
  const slugs = tags.map(slugDeEtiqueta).filter(Boolean);
  let stage: string | null = null;
  if (slugs.length) {
    const marcadores = slugs.map(() => "?").join(",");
    const etapa = await env.DB.prepare(
      `SELECT slug FROM lead_labels WHERE kind = 'etapa' AND slug IN (${marcadores}) ORDER BY sort_order DESC LIMIT 1`,
    )
      .bind(...slugs)
      .first<{ slug: string }>();
    stage = etapa?.slug ?? null;
  }

  const comandos = [
    env.DB.prepare("DELETE FROM customer_tags WHERE customer_id = ?").bind(customerId),
  ];
  for (const slug of [...new Set(slugs)]) {
    comandos.push(
      env.DB.prepare("INSERT OR IGNORE INTO customer_tags (id, customer_id, tag, created_at) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), customerId, slug, agora),
    );
  }
  // stage_at so muda quando a etapa muda: e dele que sai "parado ha N dias"
  comandos.push(
    env.DB.prepare(
      `UPDATE customers
          SET stage = ?,
              stage_at = CASE WHEN COALESCE(stage, '') <> COALESCE(?, '') THEN ? ELSE stage_at END,
              last_interaction_at = ?,
              updated_at = ?
        WHERE id = ?`,
    ).bind(stage, stage, agora, agora, agora, customerId),
  );
  comandos.push(
    env.DB.prepare("UPDATE conversations SET customer_ref = ?, stage = COALESCE(?, stage), updated_at = ? WHERE id = ?")
      .bind(customerId, stage, agora, conversationId),
  );
  await env.DB.batch(comandos);

  return { customerId, stage };
}

/**
 * O cliente e achado pelo telefone, que e a chave natural.
 * Sem telefone valido (id interno da Meta, por exemplo) nao cria cadastro:
 * cadastro sem telefone nao serve para campanha nenhuma e so suja a base.
 */
async function acharOuCriarCliente(
  env: Env,
  conversa: { channel_customer_id: string | null; customer_name: string | null; customer_ref: string | null },
  agora: string,
): Promise<string | null> {
  if (conversa.customer_ref) {
    const existe = await env.DB.prepare("SELECT id FROM customers WHERE id = ?").bind(conversa.customer_ref).first<{ id: string }>();
    if (existe) return existe.id;
  }

  const telefone = telefoneValido(conversa.channel_customer_id);
  if (!telefone) return null;

  const achado = await env.DB.prepare("SELECT id FROM customers WHERE phone_key = ?").bind(chaveTelefone(telefone)).first<{ id: string }>();
  if (achado) return achado.id;

  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO customers (id, phone, name, country_code, area_code, source, first_seen_at, last_interaction_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'chat', ?, ?, ?, ?)`,
  )
    .bind(id, telefone, conversa.customer_name || null, telefone.slice(0, 2), telefone.slice(2, 4), agora, agora, agora, agora)
    .run();
  return id;
}

/** Telefone BR em E.164 sem o '+': 55 + DDD + 8 ou 9 digitos. */
export function telefoneValido(bruto: string | null | undefined): string | null {
  const digitos = String(bruto ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  // id interno da Meta: 14 a 17 digitos, nao e telefone
  if (digitos.length >= 14) return null;
  if (digitos.startsWith("55") && (digitos.length === 12 || digitos.length === 13)) return digitos;
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return null;
}
