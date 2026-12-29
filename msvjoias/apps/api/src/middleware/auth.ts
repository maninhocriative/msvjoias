import type { Env } from "../types";
import { validarTokenDeConector } from "../routes/oauth";

export const permissionKeys = [
  "inbox", "customers", "catalog", "orders", "sales", "automations",
  "agents", "campaigns", "settings", "users"
] as const;

export type PermissionKey = (typeof permissionKeys)[number];
export type AppRole = "master_admin" | "admin" | "gerente" | "gestor" | "vendedor";

export type AuthPrincipal = {
  id: string;
  email: string | null;
  phone: string | null;
  role: AppRole;
  approved: boolean;
  active: boolean;
  permissions: Record<PermissionKey, boolean>;
  /** veio de um conector OAuth (ChatGPT), nao de uma pessoa no navegador */
  conector?: boolean;
  /** conector com escopo so de leitura */
  somenteLeitura?: boolean;
};

/**
 * O que cada papel alcança.
 *
 * `master_admin` é o dono: tudo, inclusive Configurações (onde ficam TODOS
 * os secrets do sistema) e Usuários (onde se dá e tira acesso).
 *
 * `admin` opera a loja inteira, mas não essas duas. A razão é concreta: o
 * API Hub guarda as chaves de Cloudflare, Supabase, WhatsApp e pagamento —
 * quem as alcança alcança o sistema todo, e isso é do dono. Vale na tela e
 * no conector MCP, que lê desta mesma tabela.
 */
const rolePermissions: Record<AppRole, PermissionKey[]> = {
  master_admin: [...permissionKeys],
  admin: ["inbox", "customers", "catalog", "orders", "sales", "automations", "agents", "campaigns"],
    /* Agentes saiu do gerente a pedido do Thiago, em 29/12.
   *
   * Quem edita a persona e as memorias decide o que a loja promete ao
   * cliente, em nome dela, sem ninguem no meio. E decisao de dono. */
  gerente: ["inbox", "customers", "catalog", "orders", "sales", "automations", "campaigns", "users"],
  gestor: ["inbox", "customers", "catalog", "orders", "sales", "campaigns"],
  vendedor: ["inbox", "customers", "catalog", "orders", "sales"]
};

export async function authenticateRequest(env: Env, request: Request): Promise<AuthPrincipal | null> {
  const token = bearerToken(request);
  if (!token) return null;

  // Token do nosso conector OAuth (ChatGPT e afins). JWT do Supabase tem dois
  // pontos; o nosso nao tem nenhum — da para separar sem ir ao Supabase a toa.
  if (!token.includes(".")) {
    const conector = await validarTokenDeConector(env, token);
    if (!conector) return null;
    return montarPrincipalDoConector(env, conector);
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const userResponse = await fetch(env.SUPABASE_URL + "/auth/v1/user", {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: "Bearer " + token
    }
  });
  if (!userResponse.ok) return null;
  const user = (await userResponse.json()) as { id: string; email?: string; phone?: string };
  const accessResponse = await fetch(
    env.SUPABASE_URL + "/rest/v1/user_access?select=role,permissions,approved,active&user_id=eq." + encodeURIComponent(user.id) + "&limit=1",
    { headers: adminHeaders(env) }
  );
  const accessRows = accessResponse.ok
    ? await accessResponse.json() as Array<{ role?: string; permissions?: Record<string, boolean>; approved?: boolean; active?: boolean }>
    : [];
  const access = accessRows[0];
  const role = normalizeRole(access?.role);
  return {
    id: user.id,
    email: user.email || null,
    phone: user.phone || null,
    role,
    approved: access?.approved === true,
    active: access?.active !== false,
    permissions: resolvePermissions(role, access?.permissions)
  };
}


/**
 * O conector age EM NOME de quem autorizou: herda o papel e as permissoes
 * dessa pessoa, nunca mais do que isso. Se o acesso dela for desativado, o
 * conector para junto.
 *
 * Com escopo `crm.read`, as permissoes de escrita caem — ler relatorio nao
 * da direito de mandar mensagem para cliente.
 */
async function montarPrincipalDoConector(
  env: Env,
  conector: { userId: string; email: string | null; scope: string },
): Promise<AuthPrincipal | null> {
  const accessResponse = await fetch(
    env.SUPABASE_URL + "/rest/v1/user_access?select=role,permissions,approved,active&user_id=eq." + encodeURIComponent(conector.userId) + "&limit=1",
    { headers: adminHeaders(env) }
  );
  const rows = accessResponse.ok
    ? await accessResponse.json() as Array<{ role?: string; permissions?: Record<string, boolean>; approved?: boolean; active?: boolean }>
    : [];
  const access = rows[0];
  if (!access || access.approved !== true || access.active === false) return null;

  const role = normalizeRole(access.role);
  const permissions = resolvePermissions(role, access.permissions);
  return {
    id: conector.userId,
    email: conector.email,
    phone: null,
    role,
    approved: true,
    active: true,
    permissions,
    conector: true,
    somenteLeitura: !conector.scope.split(/[\s,]+/).includes("crm.write"),
  };
}

export function can(principal: AuthPrincipal, permission: PermissionKey): boolean {
  return principal.active && principal.approved && principal.permissions[permission];
}

export function resolvePermissions(role: AppRole, overrides?: Record<string, boolean>): Record<PermissionKey, boolean> {
  return Object.fromEntries(permissionKeys.map((key) => [
    key,
    role === "master_admin" || (typeof overrides?.[key] === "boolean" ? overrides[key] : rolePermissions[role].includes(key))
  ])) as Record<PermissionKey, boolean>;
}

export function normalizeRole(value?: string): AppRole {
  if (value === "master_admin" || value === "admin" || value === "gerente" || value === "gestor" || value === "vendedor") return value;
  return "vendedor";
}

export function adminHeaders(env: Env): HeadersInit {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
    "content-type": "application/json"
  };
}

function bearerToken(request: Request): string | null {
  const value = request.headers.get("authorization");
  if (value?.startsWith("Bearer ")) return value.slice(7).trim();
  return new URL(request.url).searchParams.get("access_token");
}
