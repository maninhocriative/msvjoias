import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera, Check, Mail, Phone, Plus, RefreshCw, Shield, UserRound, X,
} from "lucide-react";
import {
  API_URL, createManagedUser, fetchManagedUsers, updateManagedUser,
  updateUserProfile, type ManagedUser,
} from "../api/client";
import { Badge, Button, Card, EmptyState, Field, Input, Page, PageBody } from "../ds/primitives";

/**
 * Usuários e acessos.
 *
 * Card por pessoa, com foto e cargo; clicar abre um modal com o controle de
 * acesso. A coluna lateral saiu: mostrava o mesmo que o modal mostra agora, e
 * roubava largura da lista sem ninguém pedir.
 *
 * O papel no sistema é o que manda no acesso de verdade. O cargo é como a
 * loja chama a pessoa — "vendedora de balcão" — e serve para reconhecer
 * quem é quem, não para dar permissão.
 */

const PAPEIS = [
  { value: "master_admin", label: "Administrador master", descricao: "Tudo, inclusive criar outros masters e ver os segredos do API Hub." },
  { value: "admin", label: "Administrador", descricao: "Tudo da operação. NÃO vê Configurações nem Usuários." },
  { value: "gerente", label: "Gerente", descricao: "Operação, equipe, automações e agentes." },
  { value: "gestor", label: "Gestor", descricao: "Comercial: clientes, pedidos, vendas e campanhas." },
  { value: "vendedor", label: "Vendedor", descricao: "Atendimento, clientes, catálogo, pedidos e vendas." },
];

const MODULOS: Record<string, string> = {
  inbox: "Inbox e atendimento", customers: "Clientes", catalog: "Catálogo",
  orders: "Pedidos", sales: "Vendas e cobrança", automations: "Automações",
  agents: "Agentes IA", campaigns: "Campanhas", settings: "Configurações",
  users: "Usuários e acessos",
};

/* O que cada papel ganha por padrão.
 *
 * Precisa bater com `rolePermissions` do servidor: lá é onde a permissão
 * vale, e a tela mostrando outra coisa seria pior do que não mostrar nada.
 * O `admin` perdeu Configurações e Usuários — era idêntico ao master, e sem
 * isso não havia como um conector ser menor que o do dono. */
const PADRAO: Record<string, string[]> = {
  master_admin: Object.keys(MODULOS),
  admin: ["inbox", "customers", "catalog", "orders", "sales", "automations", "agents", "campaigns"],
  gerente: ["inbox", "customers", "catalog", "orders", "sales", "automations", "agents", "campaigns", "users"],
  gestor: ["inbox", "customers", "catalog", "orders", "sales", "campaigns"],
  vendedor: ["inbox", "customers", "catalog", "orders", "sales"],
};

const TOM_DO_PAPEL: Record<string, "destaque" | "ok" | "info" | "neutro"> = {
  master_admin: "destaque", admin: "ok", gerente: "info", gestor: "info", vendedor: "neutro",
};

function iniciais(nome: string | null): string {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "?";
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

function telefoneBonito(t: string | null): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  if (d.length < 10) return t || null;
  const sem55 = d.startsWith("55") ? d.slice(2) : d;
  const ddd = sem55.slice(0, 2);
  const resto = sem55.slice(2);
  return `(${ddd}) ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`;
}

/** Sobe a foto para o R2 e devolve a chave. */
async function subirFoto(arquivo: File): Promise<string | null> {
  const { supabase } = await import("../auth/supabase");
  const { data } = await supabase.auth.getSession();
  const corpo = new FormData();
  corpo.append("file", arquivo);
  const r = await fetch(`${API_URL}/media/upload`, {
    method: "POST",
    headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: corpo,
  });
  if (!r.ok) return null;
  const j = await r.json();
  return j?.key ?? null;
}

export function UserManagementView() {
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState<ManagedUser | null>(null);
  const [convidando, setConvidando] = useState(false);

  const { data, isFetching, refetch } = useQuery({
    queryKey: ["managed-users"],
    queryFn: fetchManagedUsers,
  });

  const usuarios = data?.users ?? [];
  const resumo = useMemo(() => ({
    total: usuarios.length,
    ativos: usuarios.filter((u) => u.access?.active).length,
    pendentes: usuarios.filter((u) => !u.access?.approved).length,
  }), [usuarios]);

  function recarregar() {
    void queryClient.invalidateQueries({ queryKey: ["managed-users"] });
  }

  return (
    <Page>
      <PageBody>
        <header className="camp-hero">
          <div className="camp-hero-texto">
            <span className="camp-hero-eyebrow">Sistema</span>
            <h1>Usuários</h1>
            <p>
              Quem entra no sistema e o que cada um pode fazer. Clique numa pessoa para
              abrir o controle de acesso.
            </p>
          </div>
          <div className="camp-hero-acoes">
            <Button icon={<RefreshCw size={15} />} loading={isFetching} onClick={() => void refetch()}>
              Atualizar
            </Button>
            <Button icon={<Plus size={15} />} variant="primary" onClick={() => setConvidando(true)}>
              Convidar
            </Button>
          </div>
          <dl className="camp-hero-numeros">
            <div><dt>Na equipe</dt><dd>{resumo.total}<small>cadastrados</small></dd></div>
            <div className="destaque"><dt>Com acesso</dt><dd>{resumo.ativos}<small>podem entrar</small></dd></div>
            <div className={resumo.pendentes ? "aviso" : undefined}>
              <dt>Aguardando</dt><dd>{resumo.pendentes}<small>sem aprovação</small></dd>
            </div>
          </dl>
        </header>

        {!isFetching && !usuarios.length ? (
          <Card>
            <EmptyState
              icon={<UserRound size={22} />}
              title="Ninguém cadastrado ainda"
              description="Convide a primeira pessoa da equipe."
              action={<Button icon={<Plus size={15} />} variant="primary" onClick={() => setConvidando(true)}>Convidar</Button>}
            />
          </Card>
        ) : null}

        <div className="usuarios-grade">
          {usuarios.map((u) => (
            <article
              className={u.access?.active ? "usuario-card" : "usuario-card inativo"}
              key={u.id}
              onClick={() => setAberto(u)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(u); } }}
            >
              <span className="usuario-avatar">
                {u.avatar ? <img alt={u.full_name ?? ""} src={u.avatar} /> : <b>{iniciais(u.full_name)}</b>}
              </span>

              <div className="usuario-dados">
                <strong>{u.full_name ?? "Sem nome"}</strong>
                {u.cargo ? <small className="usuario-cargo">{u.cargo}</small> : null}
                <div className="usuario-contato">
                  {telefoneBonito(u.telefone) ? (
                    <span><Phone size={11} /> {telefoneBonito(u.telefone)}</span>
                  ) : <span className="vazio">sem telefone</span>}
                </div>
              </div>

              {/* As chaves dentro do card: dá para ver quem está de fora sem
                * abrir ninguém. */}
              <div className="usuario-chaves">
                <Badge tone={TOM_DO_PAPEL[u.access?.role ?? "vendedor"] ?? "neutro"}>
                  {PAPEIS.find((p) => p.value === u.access?.role)?.label ?? "Sem papel"}
                </Badge>
                <span className={u.access?.approved ? "chave ok" : "chave off"}>
                  {u.access?.approved ? <Check size={11} /> : <X size={11} />} aprovado
                </span>
                <span className={u.access?.active ? "chave ok" : "chave off"}>
                  {u.access?.active ? <Check size={11} /> : <X size={11} />} ativo
                </span>
              </div>
            </article>
          ))}
        </div>
      </PageBody>

      {aberto ? (
        <ModalAcesso
          usuario={aberto}
          onFechar={() => setAberto(null)}
          onSalvou={() => { recarregar(); setAberto(null); }}
        />
      ) : null}

      {convidando ? (
        <ModalConvite onFechar={() => setConvidando(false)} onCriou={() => { recarregar(); setConvidando(false); }} />
      ) : null}
    </Page>
  );
}

/* ===================== modal de acesso ===================== */

function ModalAcesso({
  usuario, onFechar, onSalvou,
}: { usuario: ManagedUser; onFechar: () => void; onSalvou: () => void }) {
  const [papel, setPapel] = useState(usuario.access?.role ?? "vendedor");
  const [aprovado, setAprovado] = useState(Boolean(usuario.access?.approved));
  const [ativo, setAtivo] = useState(Boolean(usuario.access?.active));
  /* O que a pessoa pode HOJE, não o que está gravado.
   *
   * O servidor resolve assim: vale o padrão do papel, a menos que exista uma
   * exceção explícita para aquele módulo. Então um `permissions` vazio não
   * quer dizer "não pode nada" — quer dizer "segue o papel".
   *
   * A tela mostrava o objeto cru e marcava tudo como desligado: alguém com
   * acesso a cinco módulos aparecia sem nenhum. Ligar um módulo achando que
   * estava dando acesso novo, ou tirar alguém do sistema achando que já
   * estava fora, começa com uma tela que mente sobre o estado. */
  const [modulos, setModulos] = useState<Record<string, boolean>>(() => {
    const excecoes = usuario.access?.permissions ?? {};
    const doPapel = PADRAO[usuario.access?.role ?? "vendedor"] ?? [];
    return Object.fromEntries(
      Object.keys(MODULOS).map((chave) => [
        chave,
        typeof excecoes[chave] === "boolean" ? excecoes[chave] : doPapel.includes(chave),
      ]),
    );
  });
  const [cargo, setCargo] = useState(usuario.cargo ?? "");
  const [fotoKey, setFotoKey] = useState<string | null>(usuario.avatar_key);
  const [fotoPreview, setFotoPreview] = useState<string | null>(usuario.avatar);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);

  const salvar = useMutation({
    mutationFn: async () => {
      await updateManagedUser(usuario.id, { role: papel, permissions: modulos, approved: aprovado, active: ativo });
      await updateUserProfile(usuario.id, { cargo, avatar_key: fotoKey });
    },
    onSuccess: onSalvou,
  });

  /* Trocar o papel reescreve os módulos pelo padrão dele.
   *
   * Quem muda de vendedor para gerente espera ganhar o que gerente tem — e
   * manter a lista antiga deixaria a pessoa com um papel que não corresponde
   * ao acesso, que é a confusão mais difícil de rastrear depois. */
  function trocarPapel(novo: string) {
    setPapel(novo);
    setModulos(Object.fromEntries((PADRAO[novo] ?? []).map((k) => [k, true])));
  }

  async function escolherFoto(arquivo: File) {
    setEnviandoFoto(true);
    try {
      const key = await subirFoto(arquivo);
      if (key) {
        setFotoKey(key);
        setFotoPreview(`${API_URL}/media/${key.split("/").map(encodeURIComponent).join("/")}`);
      }
    } finally {
      setEnviandoFoto(false);
    }
  }

  return (
    <div className="modal-fundo" onClick={onFechar}>
      <div className="modal-caixa" onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <div className="modal-pessoa">
            <button
              className="usuario-avatar grande"
              disabled={enviandoFoto}
              onClick={() => inputFoto.current?.click()}
              type="button"
              title="Trocar foto"
            >
              {fotoPreview ? <img alt="" src={fotoPreview} /> : <b>{iniciais(usuario.full_name)}</b>}
              <span className="trocar-foto"><Camera size={14} /></span>
            </button>
            <input
              accept="image/*" hidden ref={inputFoto} type="file"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void escolherFoto(f); }}
            />
            <div>
              <strong>{usuario.full_name ?? "Sem nome"}</strong>
              <small>Controle de acesso</small>
            </div>
          </div>
          <Button icon={<X size={16} />} onClick={onFechar} aria-label="Fechar" />
        </header>

        <div className="modal-corpo">
          <Field label="Cargo na loja" hint="Como a equipe chama a função — não dá permissão">
            <Input
              placeholder="Ex: Vendedora de balcão"
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
            />
          </Field>

          <Field label="Papel no sistema" hint={PAPEIS.find((p) => p.value === papel)?.descricao}>
            <select className="ds-input" value={papel} onChange={(e) => trocarPapel(e.target.value)}>
              {PAPEIS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>

          <div className="modal-chaves">
            <label className="chave-linha">
              <span>
                <strong>Cadastro aprovado</strong>
                <small>sem isso a pessoa entra mas não vê nada</small>
              </span>
              <input checked={aprovado} onChange={(e) => setAprovado(e.target.checked)} type="checkbox" />
            </label>
            <label className="chave-linha">
              <span>
                <strong>Acesso ativo</strong>
                <small>desligar tira o acesso na hora, sem apagar a conta</small>
              </span>
              <input checked={ativo} onChange={(e) => setAtivo(e.target.checked)} type="checkbox" />
            </label>
          </div>

          <div className="modal-modulos">
            <h4><Shield size={14} /> O que pode abrir</h4>
            {Object.entries(MODULOS).map(([chave, nome]) => {
              const doPapel = (PADRAO[papel] ?? []).includes(chave);
              const mudado = Boolean(modulos[chave]) !== doPapel;
              return (
              <label className={mudado ? "modulo-linha mudado" : "modulo-linha"} key={chave}>
                <span>
                  {nome}
                  {/* Diz quando aquele módulo foge do papel: sem isso não dá
                    * para saber se o acesso veio do cargo ou de uma exceção
                    * que alguém criou e ninguém lembra. */}
                  {mudado ? <i>{modulos[chave] ? "a mais que o papel" : "a menos que o papel"}</i> : null}
                </span>
                <input
                  checked={Boolean(modulos[chave])}
                  onChange={(e) => setModulos((m) => ({ ...m, [chave]: e.target.checked }))}
                  type="checkbox"
                />
              </label>
              );
            })}
          </div>
        </div>

        <footer className="modal-rodape">
          <Button onClick={onFechar}>Cancelar</Button>
          <Button variant="primary" loading={salvar.isPending} onClick={() => salvar.mutate()}>
            Salvar
          </Button>
        </footer>
        {salvar.error ? <p className="camp-nota erro">{salvar.error.message}</p> : null}
      </div>
    </div>
  );
}

/* ===================== modal de convite ===================== */

function ModalConvite({ onFechar, onCriou }: { onFechar: () => void; onCriou: () => void }) {
  const [form, setForm] = useState({
    fullName: "", email: "", phone: "", cargo: "", password: "", role: "vendedor",
  });
  const [fotoKey, setFotoKey] = useState<string | null>(null);
  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);

  const criar = useMutation({
    mutationFn: () =>
      createManagedUser({
        ...form,
        avatar_key: fotoKey,
        approved: true,
        permissions: Object.fromEntries((PADRAO[form.role] ?? []).map((k) => [k, true])),
      }),
    onSuccess: onCriou,
  });

  async function escolherFoto(arquivo: File) {
    setEnviandoFoto(true);
    try {
      const key = await subirFoto(arquivo);
      if (key) {
        setFotoKey(key);
        setFotoPreview(`${API_URL}/media/${key.split("/").map(encodeURIComponent).join("/")}`);
      }
    } finally {
      setEnviandoFoto(false);
    }
  }

  const podeCriar = (form.email.trim() || form.phone.trim()) && form.password.length >= 8 && form.fullName.trim();

  return (
    <div className="modal-fundo" onClick={onFechar}>
      <div className="modal-caixa" onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <div className="modal-pessoa">
            <button
              className="usuario-avatar grande"
              disabled={enviandoFoto}
              onClick={() => inputFoto.current?.click()}
              type="button"
            >
              {fotoPreview ? <img alt="" src={fotoPreview} /> : <Camera size={18} />}
              <span className="trocar-foto"><Camera size={14} /></span>
            </button>
            <input
              accept="image/*" hidden ref={inputFoto} type="file"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void escolherFoto(f); }}
            />
            <div>
              <strong>Convidar alguém</strong>
              <small>{enviandoFoto ? "Enviando a foto..." : "A foto aparece no card e no chat"}</small>
            </div>
          </div>
          <Button icon={<X size={16} />} onClick={onFechar} aria-label="Fechar" />
        </header>

        <div className="modal-corpo">
          <Field label="Nome completo" required>
            <Input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
          </Field>

          <div className="modal-dois">
            <Field label="E-mail" hint="e-mail ou celular — um dos dois">
              <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </Field>
            <Field label="Celular" hint="com DDD">
              <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
            </Field>
          </div>

          <Field label="Cargo na loja" hint="Ex: Vendedora de balcão">
            <Input value={form.cargo} onChange={(e) => setForm((f) => ({ ...f, cargo: e.target.value }))} />
          </Field>

          <Field label="Papel no sistema" hint={PAPEIS.find((p) => p.value === form.role)?.descricao}>
            <select className="ds-input" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
              {PAPEIS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>

          <Field
            label="Senha temporária"
            hint="Mínimo 8 caracteres. A pessoa troca no primeiro acesso."
            required
          >
            <Input
              type="text"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
          </Field>
        </div>

        <footer className="modal-rodape">
          <Button onClick={onFechar}>Cancelar</Button>
          <Button variant="primary" disabled={!podeCriar} loading={criar.isPending} onClick={() => criar.mutate()}>
            <Mail size={15} /> Criar acesso
          </Button>
        </footer>
        {criar.error ? <p className="camp-nota erro">{criar.error.message}</p> : null}
      </div>
    </div>
  );
}
