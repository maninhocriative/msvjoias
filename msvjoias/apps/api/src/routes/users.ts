import { adminHeaders, can, normalizeRole, permissionKeys, type AuthPrincipal } from "../middleware/auth";
import { jsonResponse } from "../http/cors";
import type { Env } from "../types";

export async function handleUsers(env: Env, principal: AuthPrincipal): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
  const [profilesResponse, accessResponse] = await Promise.all([
    fetch(env.SUPABASE_URL + "/rest/v1/profiles?select=id,full_name,phone,instagram,role,approved,created_at&order=created_at.desc&limit=200", { headers: adminHeaders(env) }),
    fetch(env.SUPABASE_URL + "/rest/v1/user_access?select=user_id,role,permissions,approved,active,updated_at", { headers: adminHeaders(env) })
  ]);
  const profiles = profilesResponse.ok ? await profilesResponse.json() as Array<Record<string, unknown>> : [];
  const accessRows = accessResponse.ok ? await accessResponse.json() as Array<Record<string, unknown>> : [];
  const accessByUser = new Map(accessRows.map((row) => [String(row.user_id), row]));
  return jsonResponse({
    users: profiles.map((profile) => ({
      ...profile,
      access: accessByUser.get(String(profile.id)) || null
    })),
    permissionKeys
  });
}

export async function handleCreateUser(env: Env, principal: AuthPrincipal, request: Request): Promise<Response> {
  if (!can(principal, "users")) return jsonResponse({ error: "Forbidden" }, { status: 403 });
  const payload = await request.json() as {
    fullName?: string; email?: string; phone?: string; password?: string;
    role?: string; permissions?: Record<string, boolean>; approved?: boolean;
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
