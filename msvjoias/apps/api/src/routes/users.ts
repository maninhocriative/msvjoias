import { adminHeaders, can, normalizeRole, permissionKeys, type AuthPrincipal } from "../middleware/auth";
import { jsonResponse } from "../http/cors";
import type { Env } from "../types";
import { urlDaImagem } from "../catalogo/card";

export async function handleUsers(env: Env, principal: AuthPrincipal, request?: Request): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });

  /* A conta vem do Supabase (é quem autentica) e o resto do perfil do D1.
   * Buscar os dois juntos evita a tela ter de montar a pessoa de pedaços. */
  const [profilesResponse, accessResponse, extras] = await Promise.all([
    fetch(env.SUPABASE_URL + "/rest/v1/profiles?select=id,full_name,phone,instagram,role,approved,created_at&order=created_at.desc&limit=200", { headers: adminHeaders(env) }),
    fetch(env.SUPABASE_URL + "/rest/v1/user_access?select=user_id,role,permissions,approved,active,updated_at", { headers: adminHeaders(env) }),
    env.DB.prepare("SELECT user_id, avatar_key, cargo, telefone FROM user_extras").all<any>(),
  ]);

  const profiles = profilesResponse.ok ? await profilesResponse.json() as Array<Record<string, unknown>> : [];
  const accessRows = accessResponse.ok ? await accessResponse.json() as Array<Record<string, unknown>> : [];
  const accessByUser = new Map(accessRows.map((row) => [String(row.user_id), row]));
  const extrasByUser = new Map((extras.results ?? []).map((e: any) => [String(e.user_id), e]));

  const base = request ? new URL(request.url).origin : "";

  return jsonResponse({
    users: profiles.map((profile) => {
      const extra = extrasByUser.get(String(profile.id));
      return {
        ...profile,
        access: accessByUser.get(String(profile.id)) || null,
        // a URL da foto nasce aqui, derivada da chave
        avatar: extra?.avatar_key ? urlDaImagem(base, extra.avatar_key) : null,
        avatar_key: extra?.avatar_key ?? null,
        cargo: extra?.cargo ?? null,
        // o telefone do perfil do Supabase manda; o do D1 é complemento
        telefone: profile.phone ?? extra?.telefone ?? null,
      };
    }),
    permissionKeys
  });
}

/**
 * PATCH /users/:id/perfil — foto, cargo e telefone.
 *
 * Separado do controle de acesso de propósito: mudar a foto de alguém e
 * mudar o que ele pode fazer no sistema são decisões de peso diferente, e
 * juntá-las na mesma rota faria a segunda passar despercebida dentro da
 * primeira.
 */
export async function handleUpdateUserProfile(
  env: Env, principal: AuthPrincipal, userId: string, request: Request,
): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });

  const corpo = (await request.json().catch(() => ({}))) as {
    avatar_key?: string | null; cargo?: string | null; telefone?: string | null;
  };
  const agora = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO user_extras (user_id, avatar_key, cargo, telefone, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       avatar_key = COALESCE(excluded.avatar_key, user_extras.avatar_key),
       cargo      = COALESCE(excluded.cargo, user_extras.cargo),
       telefone   = COALESCE(excluded.telefone, user_extras.telefone),
       updated_at = excluded.updated_at`,
  ).bind(
    userId,
    corpo.avatar_key?.trim() || null,
    corpo.cargo?.trim() || null,
    corpo.telefone?.replace(/\D/g, "") || null,
    agora, agora,
  ).run();

  const atual = await env.DB.prepare(
    "SELECT avatar_key, cargo, telefone FROM user_extras WHERE user_id = ?",
  ).bind(userId).first<any>();

  const base = new URL(request.url).origin;
  return jsonResponse({
    ok: true,
    perfil: {
      ...atual,
      avatar: atual?.avatar_key ? urlDaImagem(base, atual.avatar_key) : null,
    },
  });
}

export async function handleCreateUser(env: Env, principal: AuthPrincipal, request: Request): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
  const payload = await request.json() as {
    fullName?: string; email?: string; phone?: string; password?: string;
    role?: string; permissions?: Record<string, boolean>; approved?: boolean;
    avatar_key?: string; cargo?: string;
  };
  const email = clean(payload.email);
  const phone = clean(payload.phone);
  if (!email && !phone) return jsonResponse({ error: "Informe e-mail ou celular" }, { status: 400 });
  if (!payload.password || payload.password.length < 8) return jsonResponse({ error: "A senha temporária deve ter ao menos 8 caracteres" }, { status: 400 });
  const role = normalizeRole(payload.role);
  if (role === "master_admin" && principal.role !== "master_admin") {
    return jsonResponse({ error: "Somente o administrador master pode criar outro master" }, { status: 403 });
  }
  const response = await fetch(env.SUPABASE_URL + "/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders(env),
    body: JSON.stringify({
      ...(email ? { email, email_confirm: true } : {}),
      ...(phone ? { phone, phone_confirm: true } : {}),
      password: payload.password,
      user_metadata: { full_name: clean(payload.fullName) || email || phone }
    })
  });
  const result = await response.json() as { id?: string; msg?: string; message?: string };
  if (!response.ok || !result.id) return jsonResponse({ error: result.msg || result.message || "Falha ao criar usuário" }, { status: response.status });
  await upsertAccess(env, result.id, role, payload.permissions || {}, payload.approved === true, true);

  /* Foto e cargo entram junto com o convite, não depois.
   *
   * Quem convida está com os dados da pessoa na mão naquele momento; pedir
   * para voltar depois é o que faz metade da equipe ficar sem foto. */
  if (payload.avatar_key || payload.cargo || phone) {
    const agora = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO user_extras (user_id, avatar_key, cargo, telefone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         avatar_key = excluded.avatar_key, cargo = excluded.cargo,
         telefone = excluded.telefone, updated_at = excluded.updated_at`,
    ).bind(
      result.id, payload.avatar_key?.trim() || null, payload.cargo?.trim() || null,
      phone || null, agora, agora,
    ).run();
  }

  return jsonResponse({ ok: true, userId: result.id }, { status: 201 });
}

export async function handleUpdateUserAccess(env: Env, principal: AuthPrincipal, userId: string, request: Request): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
  const payload = await request.json() as { role?: string; permissions?: Record<string, boolean>; approved?: boolean; active?: boolean };
  const role = normalizeRole(payload.role);
  if (role === "master_admin" && principal.role !== "master_admin") {
    return jsonResponse({ error: "Somente o administrador master pode atribuir esse papel" }, { status: 403 });
  }
  if (userId === principal.id && (payload.active === false || payload.approved === false)) {
    return jsonResponse({ error: "Você não pode bloquear o próprio acesso" }, { status: 400 });
  }
  await upsertAccess(env, userId, role, payload.permissions || {}, payload.approved === true, payload.active !== false);
  return jsonResponse({ ok: true });
}

async function upsertAccess(env: Env, userId: string, role: string, permissions: Record<string, boolean>, approved: boolean, active: boolean) {
  const response = await fetch(env.SUPABASE_URL + "/rest/v1/user_access?on_conflict=user_id", {
    method: "POST",
    headers: { ...adminHeaders(env), prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: userId, role, permissions, approved, active, updated_at: new Date().toISOString() })
  });
  if (!response.ok) throw new Error("Failed to update user access");
}

function clean(value?: string): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
