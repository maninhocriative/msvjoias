/**
 * Sistema de design do MSV Joias.
 *
 * Toda tela nova se monta com estes blocos. A regra e simples:
 * se uma tela precisa de um estilo que nao esta aqui, o estilo entra AQUI,
 * nao no CSS da tela. E assim que o sistema para de virar colcha de retalhos.
 *
 * Referencia visual: painel escuro, verde como cor de acao, tabela densa.
 */
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import { Loader2, Search, X } from "lucide-react";

/* ============== cabecalho de pagina ============== */
export function PageHeader({
  eyebrow, title, subtitle, actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="ds-page-head">
      <div className="ds-page-head-copy">
        {eyebrow ? <span className="ds-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="ds-page-head-actions">{actions}</div> : null}
    </header>
  );
}

/* ============== pagina ============== */
export function Page({ children }: { children: ReactNode }) {
  return <div className="ds-page">{children}</div>;
}

export function PageBody({ children }: { children: ReactNode }) {
  return <div className="ds-page-body">{children}</div>;
}

/* ============== indicadores ============== */
export function StatRow({ children }: { children: ReactNode }) {
  return <div className="ds-stat-row">{children}</div>;
}

export function Stat({
  label, value, hint, tone = "neutro", icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "neutro" | "ok" | "aviso" | "erro" | "destaque";
  icon?: ReactNode;
}) {
  return (
    <article className="ds-stat" data-tone={tone}>
      {icon ? <span className="ds-stat-icon">{icon}</span> : null}
      <div>
        <span className="ds-stat-label">{label}</span>
        <strong className="ds-stat-value">{value}</strong>
        {hint ? <small className="ds-stat-hint">{hint}</small> : null}
      </div>
    </article>
  );
}

/* ============== cartao ============== */
export function Card({
  title, subtitle, actions, children, padded = true,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  padded?: boolean;
}) {
  return (
    <section className="ds-card">
      {title || actions ? (
        <header className="ds-card-head">
          <div>
            {title ? <h2>{title}</h2> : null}
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {actions ? <div className="ds-card-actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className={padded ? "ds-card-body" : "ds-card-body flush"}>{children}</div>
    </section>
  );
}

/* ============== botao ============== */
type BotaoProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant = "secondary", size = "md", loading, icon, children, disabled, ...resto
}: BotaoProps) {
  return (
    <button
      className="ds-btn"
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      type="button"
      {...resto}
    >
      {loading ? <Loader2 className="ds-spin" size={15} /> : icon}
      {children}
    </button>
  );
}

/* ============== etiqueta de estado ============== */
export function Badge({
  children, tone = "neutro", dot,
}: {
  children: ReactNode;
  tone?: "neutro" | "ok" | "aviso" | "erro" | "info" | "destaque";
  dot?: boolean;
}) {
  return (
    <span className="ds-badge" data-tone={tone}>
      {dot ? <i className="ds-badge-dot" /> : null}
      {children}
    </span>
  );
}

/* ============== campo de busca ============== */
export function SearchInput({
  value, onChange, placeholder = "Buscar...", onClear,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onClear?: () => void;
}) {
  return (
    <div className="ds-search">
      <Search size={16} />
      <input
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        value={value}
      />
      {value ? (
        <button onClick={() => (onClear ? onClear() : onChange(""))} type="button" aria-label="Limpar busca">
          <X size={15} />
        </button>
      ) : null}
    </div>
  );
}

/* ============== campo de formulario ============== */
export function Field({
  label, hint, error, required, children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="ds-field">
      <span className="ds-field-label">
        {label}
        {required ? <i>*</i> : null}
      </span>
      {children}
      {error ? <small className="ds-field-error">{error}</small> : hint ? <small className="ds-field-hint">{hint}</small> : null}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="ds-input" spellCheck={false} {...props} />;
}

/* ============== tabela densa ============== */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="ds-table-wrap">
      <table className="ds-table">{children}</table>
    </div>
  );
}

export function EmptyState({
  icon, title, description, action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-empty">
      {icon ? <span className="ds-empty-icon">{icon}</span> : null}
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

export function LoadingState({ label = "Carregando..." }: { label?: string }) {
  return (
    <div className="ds-empty">
      <Loader2 className="ds-spin" size={22} />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="ds-empty" data-tone="erro">
      <strong>Não foi possível carregar</strong>
      <p>{message}</p>
      {onRetry ? <Button onClick={onRetry} variant="secondary">Tentar de novo</Button> : null}
    </div>
  );
}

/* ============== gaveta lateral ============== */
export function Drawer({
  open, title, subtitle, onClose, footer, children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="ds-drawer-backdrop" onClick={onClose} role="presentation">
      <aside className="ds-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="ds-drawer-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button onClick={onClose} type="button" aria-label="Fechar"><X size={18} /></button>
        </header>
        <div className="ds-drawer-body">{children}</div>
        {footer ? <footer className="ds-drawer-foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}

/* ============== utilidades de formato ============== */
export const formatarReais = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function formatarTelefone(bruto: string | null | undefined): string {
  const d = String(bruto ?? "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
    return `(${ddd}) ${meio}-${resto.slice(-4)}`;
  }
  if (d.length === 10 || d.length === 11) {
    const ddd = d.slice(0, 2);
    const resto = d.slice(2);
    const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
    return `(${ddd}) ${meio}-${resto.slice(-4)}`;
  }
  return d;
}

export function formatarData(valor: string | null | undefined): string {
  if (!valor) return "—";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function formatarDataHora(valor: string | null | undefined): string {
  if (!valor) return "—";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

/* ============== interruptor ==============
 *
 * Marcar uma caixa diz "selecionei"; um interruptor diz "está ligado". Para
 * acesso de pessoa e módulo do sistema, é o segundo que se entende de
 * relance — e é o que o resto do sistema já usa.
 */
export function Toggle({
  checked, onChange, disabled, label,
}: {
  checked: boolean;
  onChange: (valor: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <span className="ds-toggle">
      <input
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        type="checkbox"
      />
      <i />
    </span>
  );
}
