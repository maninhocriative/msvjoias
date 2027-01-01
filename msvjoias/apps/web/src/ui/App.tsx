import {
  Bot,
  Boxes,
  ClipboardList,
  Inbox,
  LogOut,
  Megaphone,
  Settings,
  ShoppingBag,
  Users,
  UserCog,
  Moon,
  Sun,
  WalletCards,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { OAuthConsentView } from "./OAuthConsentView";
import { useViewRoute } from "./useViewRoute";
import { marcarTela, marcarUsuario } from "../ds/erros";
import { ErrorBoundary } from "../ds/ErrorBoundary";
import { useAuth } from "../auth/AuthContext";
import type { ResourceName } from "../api/client";
import { InboxView2 } from "./InboxView2";
import { ResourceView } from "./ResourceView";
import { CampanhasView } from "./CampanhasView";
import { AutomacoesView } from "./AutomacoesView";
import { AgentesView } from "./AgentesView";
import { AprovacoesView } from "./AprovacoesView";
import { LoginView, PendingAccessView } from "./LoginView";
import { UserManagementView } from "./UserManagementView";
import { SalesView } from "./SalesView";
import { OrdersView } from "./OrdersView";
import { SettingsView } from "./SettingsView";
import { CustomersView } from "./CustomersView";
import { CatalogView } from "./CatalogView";
import { SetPasswordView, chegouPorRecuperacao } from "./SetPasswordView";
import { useTheme } from "../theme/ThemeContext";
import { PublicLegalPage, getPublicLegalPage } from "./PublicLegalPage";

const menu = [
  { id: "inbox", label: "Inbox", icon: Inbox, secao: "Atendimento" },
  { id: "customers", label: "Clientes", icon: Users, secao: "Atendimento" },
  { id: "catalog", label: "Catálogo", icon: Boxes, secao: "Comercial" },
  { id: "orders", label: "Pedidos", icon: ClipboardList, secao: "Comercial" },
  { id: "sales", label: "Vendas", icon: ShoppingBag, secao: "Comercial" },
  { id: "automations", label: "Automações", icon: WalletCards, secao: "Automação" },
  { id: "agents", label: "Agentes IA", icon: Bot, secao: "Automação" },
  { id: "aprovacoes", label: "Esperando você", icon: ShieldCheck, secao: "Automação" },
  { id: "campaigns", label: "Campanhas", icon: Megaphone, secao: "Automação" },
  { id: "settings", label: "Configurações", icon: Settings, secao: "Sistema" },
  { id: "users", label: "Usuários", icon: UserCog, secao: "Sistema" }
] as const;

/** Ordem das secoes na barra lateral, como na referencia do usuario. */
const SECOES = ["Atendimento", "Comercial", "Automação", "Sistema"] as const;

export type ViewId = (typeof menu)[number]["id"];

/** ids validos para a URL. */
const VIEW_IDS = menu.map((m) => m.id) as readonly ViewId[];

export function App() {
  const { user, access, loading, signOut } = useAuth();
  const [activeView, setActiveView] = useViewRoute<ViewId>(VIEW_IDS, "inbox");
  const publicLegalPage = getPublicLegalPage(window.location.pathname);
  // a tela de consentimento do conector OAuth vive fora do app, sem menu
  const consentimento = window.location.pathname === "/oauth/consentimento";
  useEffect(() => { marcarTela(activeView); }, [activeView]);
  useEffect(() => { marcarUsuario({ id: user?.id, email: user?.email ?? undefined }); }, [user]);
  const [definindoSenha, setDefinindoSenha] = useState(() => chegouPorRecuperacao());

  if (publicLegalPage) return <PublicLegalPage page={publicLegalPage} />;
  if (consentimento) return <OAuthConsentView />;
  if (definindoSenha) return <SetPasswordView onPronto={() => setDefinindoSenha(false)} />;

  if (loading) return <div className="app-loading"><span /><strong>Preparando seu ambiente...</strong></div>;
  if (!user) return <LoginView />;
  if (!access?.approved || !access.active) return <PendingAccessView />;
  /* "Esperando você" anda junto de "Agentes IA": quem pode ver a agente
   * pode ver o que ela pediu. Uma permissão separada só para isso daria
   * a chance de alguém ver a agente e não ver o que ela quer fazer --
   * que é o contrário do que a fila existe para garantir. */
  const podeVer = (id: string) =>
    access.permissions[(id === "aprovacoes" ? "agents" : id) as keyof typeof access.permissions];

  const allowedMenu = menu.filter((item) => podeVer(item.id));
  const safeView = podeVer(activeView) ? activeView : allowedMenu[0]?.id || "inbox";

  return (
    <main className="app-shell">
      <aside className="sidebar" aria-label="Menu principal">
        <strong className="brand">MSV</strong>
        <nav>
          {SECOES.map((secao) => {
            const itens = allowedMenu.filter((item) => item.secao === secao);
            if (!itens.length) return null;
            return (
              <div className="nav-secao" key={secao}>
                <span className="nav-secao-titulo">{secao}</span>
                {itens.map((item) => (
                  <button
                    className={item.id === safeView ? "nav-item active" : "nav-item"}
                    key={item.id}
                    onClick={() => setActiveView(item.id)}
                    type="button"
                  >
                    <item.icon size={17} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-user">
          <span>{user.email || user.phone || "Usuário"}</span>
          <small>{roleLabel(access.role)}</small>
        </div>
      </aside>
      <section className="workspace">
        <header className="app-top">
          <span className="app-top-saudacao">
            Olá, <strong>{primeiroNome(user.email || user.phone)}</strong>
            <em className="app-top-papel">{roleLabel(access.role)}</em>
          </span>
          <div className="app-top-acoes">
            <ThemeToggle />
            <button className="app-top-sair" onClick={signOut} type="button">
              <LogOut size={15} />
              <span>Sair</span>
            </button>
          </div>
        </header>
        <div className={safeView === "inbox" ? "workspace-corpo colada" : "workspace-corpo"}>
        <ErrorBoundary tela={safeView} key={safeView}>
        {safeView === "inbox" ? (
          <InboxView2 onNavigate={setActiveView} />
        ) : safeView === "catalog" ? (
          <CatalogView />
        ) : safeView === "orders" ? (
          <OrdersView />
        ) : safeView === "sales" ? (
          <SalesView />
        ) : safeView === "users" ? (
          <UserManagementView />
        ) : safeView === "settings" ? (
          <SettingsView />
        ) : safeView === "customers" ? (
          <CustomersView onNavigate={setActiveView} />
        ) : safeView === "campaigns" ? (
          <CampanhasView />
        ) : safeView === "automations" ? (
          <AutomacoesView />
        ) : safeView === "aprovacoes" ? (
          <AprovacoesView />
        ) : safeView === "agents" ? (
          <AgentesView />
        ) : (
          <ResourceView resource={safeView as ResourceName} />
        )}
        </ErrorBoundary>
        </div>
      </section>
    </main>
  );
}

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const escuro = theme === "dark";
  return (
    <button className="app-top-tema" onClick={toggle} type="button" title={escuro ? "Mudar para tema claro" : "Mudar para tema escuro"} aria-label={escuro ? "Mudar para tema claro" : "Mudar para tema escuro"}>
      {escuro ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

/** "thiagotaz2005@gmail.com" -> "Thiagotaz2005". So para a saudacao. */
function primeiroNome(identidade?: string | null) {
  const bruto = (identidade || "").split("@")[0].split(/[._-]/)[0];
  if (!bruto) return "você";
  return bruto.charAt(0).toUpperCase() + bruto.slice(1);
}

function roleLabel(role: string) {
  return ({ master_admin: "Administrador master", admin: "Administrador", gerente: "Gerente", gestor: "Gestor", vendedor: "Vendedor" } as Record<string, string>)[role] || role;
}
