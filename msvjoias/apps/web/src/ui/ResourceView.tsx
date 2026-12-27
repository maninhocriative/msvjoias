import { RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchResource, type ResourceName } from "../api/client";

const columns: Record<ResourceName, string[]> = {
  customers: ["name", "whatsapp", "total_orders", "total_purchases", "updated_at"],
  catalog: ["name", "sku", "category", "color", "price", "active", "agent_line"],
  orders: ["customer_name", "customer_phone", "selected_name", "total_price", "status", "created_at"],
  sales: ["customer_name", "customer_phone", "selected_name", "total_price", "status", "created_at"],
  automations: ["name", "is_active", "followup_enabled", "followup_interval_minutes", "followup_max_attempts", "updated_at"],
  agents: ["name", "model", "is_active", "max_products_per_message", "include_price", "send_video_priority"],
  campaigns: ["campaign_id", "phone", "status", "error", "created_at"],
  settings: ["name", "is_active", "model", "followup_enabled", "followup_interval_minutes", "updated_at"],
  users: ["full_name", "phone", "instagram", "role", "approved", "created_at"]
};

const labels: Record<string, string> = {
  active: "Ativo",
  agent_line: "Linha",
  approved: "Aprovado",
  campaign_id: "Campanha",
  category: "Categoria",
  color: "Cor",
  created_at: "Criado",
  customer_name: "Cliente",
  customer_phone: "Telefone",
  error: "Erro",
  followup_enabled: "Follow-up",
  followup_interval_minutes: "Intervalo",
  followup_max_attempts: "Tentativas",
  full_name: "Nome",
  include_price: "Preco",
  instagram: "Instagram",
  is_active: "Ativo",
  max_products_per_message: "Produtos/msg",
  model: "Modelo",
  name: "Nome",
  phone: "Telefone",
  price: "Preco",
  role: "Perfil",
  selected_name: "Produto",
  send_video_priority: "Video",
  sku: "SKU",
  status: "Status",
  total_orders: "Pedidos",
  total_price: "Total",
  total_purchases: "Compras",
  updated_at: "Atualizado",
  whatsapp: "WhatsApp"
};

export function ResourceView({ resource }: { resource: ResourceName }) {
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["resource", resource],
    queryFn: () => fetchResource(resource),
    refetchInterval: 20_000
  });

  const rows = data?.rows ?? [];
  const visibleColumns = columns[resource];
  const summary = useMemo(() => buildSummary(resource, rows), [resource, rows]);

  return (
    <section className="resource-page">
      <header className="resource-header">
        <div>
          <span>Supabase</span>
          <strong>{data?.title ?? titleFallback(resource)}</strong>
        </div>
        <button type="button" onClick={() => refetch()} aria-label="Atualizar">
          <RefreshCw size={17} />
          Atualizar
        </button>
      </header>

      <div className="resource-summary">
        {summary.map((item) => (
          <article className="metric-card" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </article>
        ))}
      </div>

      <div className="resource-table-wrap">
        <table className="resource-table">
          <thead>
            <tr>{visibleColumns.map((column) => <th key={column}>{labels[column] ?? column}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={String(row.id ?? index)}>
                {visibleColumns.map((column) => <td key={column}>{formatCell(column, row[column])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {isFetching ? <div className="table-state">Atualizando dados...</div> : null}
        {!isFetching && rows.length === 0 ? <div className="table-state">Nenhum registro encontrado.</div> : null}
      </div>
    </section>
  );
}

function buildSummary(resource: ResourceName, rows: Array<Record<string, unknown>>) {
  const total = rows.length;
  if (resource === "catalog") {
    return [
      { label: "Itens carregados", value: String(total) },
      { label: "Ativos", value: String(rows.filter((row) => row.active === true).length) },
      { label: "Com imagem", value: String(rows.filter((row) => Boolean(row.image_url)).length) }
    ];
  }
  if (resource === "orders" || resource === "sales") {
    const amount = rows.reduce((sum, row) => sum + Number(row.total_price ?? 0), 0);
    return [
      { label: "Registros", value: String(total) },
      { label: "Valor listado", value: currency(amount) },
      { label: "Pendentes", value: String(rows.filter((row) => String(row.status ?? "").includes("pending")).length) }
    ];
  }
  return [
    { label: "Registros", value: String(total) },
    { label: "Ativos", value: String(rows.filter((row) => row.is_active === true || row.active === true || row.approved === true).length) },
    { label: "Atualizacao", value: new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date()) }
  ];
}

function formatCell(column: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Sim" : "Nao";
  if (column.includes("_at") && typeof value === "string") return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  if ((column === "price" || column === "total_price" || column === "total_purchases") && typeof value !== "boolean") return currency(Number(value));
  return String(value);
}

function currency(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

function titleFallback(resource: ResourceName): string {
  return labels[resource] ?? resource;
}
