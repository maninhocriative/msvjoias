import { Check, Plus, RefreshCw, Save, Shield, UserRound, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createManagedUser, fetchManagedUsers, updateManagedUser, type ManagedUser } from "../api/client";

const roles = [
  { value: "master_admin", label: "Administrador master", description: "Acesso total e gestão de outros masters." },
  { value: "admin", label: "Administrador", description: "Acesso total aos módulos e usuários." },
  { value: "gerente", label: "Gerente", description: "Operação, equipe, automações e agentes." },
  { value: "gestor", label: "Gestor", description: "Gestão comercial, clientes, pedidos e campanhas." },
  { value: "vendedor", label: "Vendedor", description: "Atendimento, clientes, catálogo, pedidos e vendas." }
];

const permissionLabels: Record<string, string> = {
  inbox: "Inbox e atendimento", customers: "Clientes", catalog: "Catálogo", orders: "Pedidos",
  sales: "Vendas e cobrança", automations: "Automações", agents: "Agentes IA",
  campaigns: "Campanhas", settings: "Configurações", users: "Usuários e acessos"
};

const defaults: Record<string, string[]> = {
  master_admin: Object.keys(permissionLabels),
  admin: Object.keys(permissionLabels),
  gerente: ["inbox", "customers", "catalog", "orders", "sales", "automations", "agents", "campaigns", "users"],
  gestor: ["inbox", "customers", "catalog", "orders", "sales", "campaigns"],
  vendedor: ["inbox", "customers", "catalog", "orders", "sales"]
};

export function UserManagementView() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<ManagedUser | null>(null);
  const { data, isFetching, refetch } = useQuery({ queryKey: ["managed-users"], queryFn: fetchManagedUsers });
  const users = data?.users ?? [];

  return (
    <section className="users-page">
      <header className="users-header">
        <div><span>Equipe e segurança</span><h1>Usuários</h1><p>Defina papéis, aprovação e acesso a cada área do sistema.</p></div>
        <div><button className="secondary" onClick={() => refetch()} type="button"><RefreshCw size={17} /> Atualizar</button><button onClick={() => setCreating(true)} type="button"><Plus size={17} /> Novo usuário</button></div>
      </header>
      <div className="users-summary">
        <article><span>Cadastros</span><strong>{users.length}</strong></article>
        <article><span>Aprovados</span><strong>{users.filter((user) => user.access?.approved).length}</strong></article>
        <article><span>Administradores</span><strong>{users.filter((user) => ["master_admin", "admin"].includes(user.access?.role || "")).length}</strong></article>
      </div>
      <div className="users-grid">
        <div className="users-list">
          {users.map((user) => <UserRow key={user.id} onSelect={() => setSelected(user)} user={user} />)}
          {!isFetching && users.length === 0 ? <div className="users-empty">Nenhum usuário encontrado.</div> : null}
          {isFetching ? <div className="users-empty">Atualizando equipe...</div> : null}
        </div>
        <aside className="access-preview">
          {selected ? <AccessEditor key={selected.id} onClose={() => setSelected(null)} user={selected} /> : <div className="access-placeholder"><Shield size={38} /><strong>Selecione um usuário</strong><span>Edite o papel e as permissões individuais.</span></div>}
        </aside>
      </div>
      {creating ? <CreateUserModal onClose={() => setCreating(false)} onCreated={() => { setCreating(false); queryClient.invalidateQueries({ queryKey: ["managed-users"] }); }} /> : null}
    </section>
  );
}

function UserRow({ user, onSelect }: { user: ManagedUser; onSelect: () => void }) {
  const initials = (user.full_name || "U").split(" ").slice(0, 2).map((part) => part[0]).join("");
  return <button className="user-row" onClick={onSelect} type="button"><span className="user-avatar">{initials}</span><span><strong>{user.full_name || "Usuário sem nome"}</strong><small>{user.phone || "Sem telefone"}</small></span><em>{roleName(user.access?.role)}</em><i className={user.access?.approved && user.access?.active ? "active" : ""}>{user.access?.approved && user.access?.active ? "Ativo" : "Pendente"}</i></button>;
}

function AccessEditor({ user, onClose }: { user: ManagedUser; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState(user.access?.role || "vendedor");
  const [approved, setApproved] = useState(user.access?.approved === true);
  const [active, setActive] = useState(user.access?.active !== false);
  const [permissions, setPermissions] = useState<Record<string, boolean>>(() => effectivePermissions(user, role));
  const mutation = useMutation({
    mutationFn: () => updateManagedUser(user.id, { role, approved, active, permissions }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["managed-users"] })
  });
  function changeRole(nextRole: string) {
    setRole(nextRole);
    setPermissions(Object.fromEntries(Object.keys(permissionLabels).map((key) => [key, defaults[nextRole]?.includes(key) ?? false])));
  }
  return <div className="access-editor"><header><div><UserRound size={20} /><span><strong>{user.full_name || "Usuário"}</strong><small>Controle de acesso</small></span></div><button onClick={onClose} type="button"><X size={18} /></button></header><label>Papel no sistema<select onChange={(event) => changeRole(event.target.value)} value={role}>{roles.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><small>{roles.find((item) => item.value === role)?.description}</small></label><div className="access-status"><Toggle checked={approved} label="Cadastro aprovado" onChange={setApproved} /><Toggle checked={active} label="Acesso ativo" onChange={setActive} /></div><div className="permissions"><strong>Módulos permitidos</strong>{Object.entries(permissionLabels).map(([key, label]) => <Toggle checked={permissions[key] === true} key={key} label={label} onChange={(value) => setPermissions((current) => ({ ...current, [key]: value }))} />)}</div>{mutation.error ? <p className="form-error">{mutation.error.message}</p> : null}<button className="save-access" disabled={mutation.isPending} onClick={() => mutation.mutate()} type="button"><Save size={17} />{mutation.isPending ? "Salvando..." : "Salvar acessos"}</button></div>;
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "", role: "vendedor", approved: true });
  const permissions = useMemo(() => Object.fromEntries(Object.keys(permissionLabels).map((key) => [key, defaults[form.role].includes(key)])), [form.role]);
  const mutation = useMutation({ mutationFn: () => createManagedUser({ ...form, permissions }), onSuccess: onCreated });
  function submit(event: FormEvent) { event.preventDefault(); mutation.mutate(); }
  return <div className="modal-backdrop"><form className="create-user-modal" onSubmit={submit}><header><div><span>Novo acesso</span><h2>Criar usuário</h2></div><button onClick={onClose} type="button"><X size={19} /></button></header><div className="form-grid"><label>Nome completo<input onChange={(event) => setForm({ ...form, fullName: event.target.value })} required value={form.fullName} /></label><label>Papel<select onChange={(event) => setForm({ ...form, role: event.target.value })} value={form.role}>{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label><label>E-mail<input onChange={(event) => setForm({ ...form, email: event.target.value })} type="email" value={form.email} /></label><label>Celular<input onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+55 92..." value={form.phone} /></label><label className="wide">Senha temporária<input minLength={8} onChange={(event) => setForm({ ...form, password: event.target.value })} required type="password" value={form.password} /></label></div><Toggle checked={form.approved} label="Aprovar acesso imediatamente" onChange={(approved) => setForm({ ...form, approved })} />{mutation.error ? <p className="form-error">{mutation.error.message}</p> : null}<footer><button className="secondary" onClick={onClose} type="button">Cancelar</button><button disabled={mutation.isPending} type="submit"><Check size={17} />{mutation.isPending ? "Criando..." : "Criar usuário"}</button></footer></form></div>;
}

function Toggle({ checked, label, onChange }: { checked: boolean; label: string; onChange: (value: boolean) => void }) {
  return <label className="toggle-row"><span>{label}</span><button aria-checked={checked} className={checked ? "toggle active" : "toggle"} onClick={() => onChange(!checked)} role="switch" type="button"><i /></button></label>;
}

function effectivePermissions(user: ManagedUser, role: string) {
  return Object.fromEntries(Object.keys(permissionLabels).map((key) => [key, typeof user.access?.permissions?.[key] === "boolean" ? user.access.permissions[key] : defaults[role]?.includes(key) ?? false]));
}

function roleName(role?: string) {
  return roles.find((item) => item.value === role)?.label || "Vendedor";
}
