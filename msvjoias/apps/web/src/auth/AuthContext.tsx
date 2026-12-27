import type { Session, User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isAuthConfigured, supabase } from "./supabase";

export type AppRole = "master_admin" | "admin" | "gerente" | "gestor" | "vendedor";
export type PermissionKey = "inbox" | "customers" | "catalog" | "orders" | "sales" | "automations" | "agents" | "campaigns" | "settings" | "users";
export type UserAccess = {
  role: AppRole;
  permissions: Record<PermissionKey, boolean>;
  approved: boolean;
  active: boolean;
};

const permissionKeys: PermissionKey[] = [
  'inbox', 'customers', 'catalog', 'orders', 'sales', 'automations',
  'agents', 'campaigns', 'settings', 'users'
];

const rolePermissions: Record<AppRole, PermissionKey[]> = {
  master_admin: [...permissionKeys],
  admin: [...permissionKeys],
  gerente: ['inbox', 'customers', 'catalog', 'orders', 'sales', 'automations', 'agents', 'campaigns', 'users'],
  gestor: ['inbox', 'customers', 'catalog', 'orders', 'sales', 'campaigns'],
  vendedor: ['inbox', 'customers', 'catalog', 'orders', 'sales']
};

type AuthValue = {
  session: Session | null;
  user: User | null;
  access: UserAccess | null;
  loading: boolean;
  refreshAccess: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<UserAccess | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadAccess(userId?: string) {
    if (!userId) {
      setAccess(null);
      return;
    }
    const { data } = await supabase.from("user_access").select("role,permissions,approved,active").eq("user_id", userId).maybeSingle();
    setAccess(normalizeAccess(data));
  }

  async function refreshAccess() {
    await loadAccess(session?.user.id);
  }

  useEffect(() => {
    if (!isAuthConfigured) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadAccess(data.session?.user.id);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setTimeout(() => loadAccess(nextSession?.user.id).finally(() => setLoading(false)), 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthValue>(() => ({
    session,
    user: session?.user || null,
    access,
    loading,
    refreshAccess,
    signOut: async () => { await supabase.auth.signOut(); }
  }), [access, loading, session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function normalizeAccess(value: unknown): UserAccess | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<UserAccess>;
  const role: AppRole = raw.role && rolePermissions[raw.role] ? raw.role : 'vendedor';
  const overrides: Partial<Record<PermissionKey, boolean>> = raw.permissions || {};
  const permissions = Object.fromEntries(permissionKeys.map((key) => [
    key,
    role === 'master_admin' || (typeof overrides[key] === 'boolean' ? overrides[key] : rolePermissions[role].includes(key))
  ])) as Record<PermissionKey, boolean>;
  return { role, permissions, approved: raw.approved === true, active: raw.active !== false };
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
