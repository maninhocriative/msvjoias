/**
 * Vendas — reconstruida no sistema de design.
 *
 * Fecha o fluxo que comeca em Clientes: o cliente orça no WhatsApp, vai ate a
 * loja e compra lá. Ao digitar o telefone, a tela mostra se ele ja conversou
 * com a loja e sugere a origem — assim a venda presencial nao perde o credito
 * do anuncio por esquecimento de quem registra.
 */
import { useEffect, useState } from "react";
import { lerCentavos } from "./moeda";
import {
  Banknote, MessageSquare, Plus, RefreshCw, Store, Target, TrendingUp,
} from "lucide-react";
import { apiJson } from "../api/client";
import { useApiQuery, useBuscaAdiada, comParametros, useInvalidar } from "../ds/useApiQuery";
import { Autocomplete, buscarClientes, buscarProdutos } from "../ds/Autocomplete";
import {
  Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, Input,
  LoadingState, Page, PageBody, PageHeader, SearchInput, Stat, StatRow, Table,
  formatarDataHora, formatarReais, formatarTelefone,
} from "../ds/primitives";

type Venda = {
  id: string;
  customer_name: string;
  customer_phone: string | null;
  product_name: string;
  product_sku: string | null;
  quantity: number;
  total_cents: number;
  channel: string;
  origin: string;
  conversation_id: string | null;
  payment_method: string | null;
  meta_event_status: string | null;
  sold_at: string;
};

type Resposta = {
  vendas: Venda[];
  resumo: {
    total: number;
    faturamentoCents: number;
    presenciais: number;
    doTrafego: number;
    faturamentoTrafegoCents: number;
  };
  porOrigem: Array<{ origin: string; n: number; valor: number }>;
};

const CANAIS: Record<string, string> = {
  presencial: "Presencial", whatsapp: "WhatsApp", delivery: "Delivery", outro: "Outro",
};
const ORIGENS: Record<string, string> = {
  trafego: "Tráfego", organico: "Orgânico", indicacao: "Indicação",
  recorrente: "Recorrente", desconhecida: "Desconhecida",
};

export function SalesView() {
  const { valor: busca, setValor: setBusca, adiado } = useBuscaAdiada();
  const invalidar = useInvalidar();
  const [canal, setCanal] = useState("");
  const [origem, setOrigem] = useState("");
  const [registrando, setRegistrando] = useState(false);

  const { data: dados, isLoading: carregando, error, refetch } =
    useApiQuery<Resposta>(["sales", adiado, canal, origem], comParametros("/sales", { q: adiado, canal, origem }));
  const erro = error ? (error as Error).message : null;
  const carregar = () => { void refetch(); invalidar("sales"); };

  const r = dados?.resumo;

  return (
    <Page>
      <PageHeader
        eyebrow="Resultado comercial"
        title="Vendas"
        subtitle="Onde a venda fechou e de onde o cliente veio — são coisas diferentes."
        actions={
          <>
            <Button icon={<RefreshCw size={15} />} onClick={() => carregar()}>Atualizar</Button>
            <Button icon={<Plus size={15} />} variant="primary" onClick={() => setRegistrando(true)}>
              Registrar venda
            </Button>
          </>
        }
      />

      <PageBody>
        <StatRow>
          <Stat icon={<Banknote size={18} />} label="Faturamento" value={formatarReais(r?.faturamentoCents ?? 0)} tone="destaque" />
          <Stat icon={<TrendingUp size={18} />} label="Vendas" value={r?.total ?? "—"} />
          <Stat icon={<Store size={18} />} label="Presenciais" value={r?.presenciais ?? "—"} hint="Fechadas na loja" />
          <Stat
            icon={<Target size={18} />}
            label="Vindas do tráfego"
            value={r?.doTrafego ?? "—"}
            tone="ok"
            hint={r ? formatarReais(r.faturamentoTrafegoCents) : undefined}
          />
        </StatRow>

        <Card
          title="Vendas registradas"
          subtitle={dados ? `${dados.vendas.length} em exibição` : undefined}
          padded={false}
          actions={
            <>
              <SearchInput value={busca} onChange={setBusca} placeholder="Cliente, telefone ou produto..." />
              <select className="ds-select" onChange={(e) => setCanal(e.target.value)} value={canal}>
                <option value="">Todos os canais</option>
                {Object.entries(CANAIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="ds-select" onChange={(e) => setOrigem(e.target.value)} value={origem}>
                <option value="">Todas as origens</option>
                {Object.entries(ORIGENS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </>
          }
        >
          {carregando && !dados ? (
            <LoadingState label="Carregando vendas..." />
          ) : erro ? (
            <ErrorState message={erro} onRetry={() => carregar()} />
          ) : !dados?.vendas.length ? (
            <EmptyState
              icon={<Banknote size={24} />}
              title="Nenhuma venda registrada"
              description="Registre a primeira venda — inclusive as que fecharam na loja."
              action={<Button icon={<Plus size={15} />} variant="primary" onClick={() => setRegistrando(true)}>Registrar venda</Button>}
            />
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Produto</th>
                  <th className="ds-cell-right">Valor</th>
                  <th className="ds-cell-tight">Onde fechou</th>
                  <th className="ds-cell-tight">Origem</th>
                  <th className="ds-cell-tight">Atendimento</th>
                  <th>Data</th>
                </tr>
              </thead>
              <tbody>
                {dados.vendas.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <span className="ds-cell-strong">{v.customer_name}</span>
                      {v.customer_phone ? <><br /><small style={{ color: "var(--text-faint)" }}>{formatarTelefone(v.customer_phone)}</small></> : null}
                    </td>
                    <td>
                      {v.product_name}
                      {v.quantity > 1 ? <> <Badge>{v.quantity}x</Badge></> : null}
                      {v.product_sku ? <><br /><small className="ds-cell-mono" style={{ color: "var(--text-faint)" }}>{v.product_sku}</small></> : null}
                    </td>
                    <td className="ds-cell-right ds-cell-strong">{formatarReais(v.total_cents)}</td>
                    <td className="ds-cell-tight">
                      <Badge tone={v.channel === "presencial" ? "info" : "neutro"}>{CANAIS[v.channel] ?? v.channel}</Badge>
                    </td>
                    <td className="ds-cell-tight">
                      <Badge tone={v.origin === "trafego" ? "ok" : v.origin === "desconhecida" ? "aviso" : "neutro"} dot>
                        {ORIGENS[v.origin] ?? v.origin}
                      </Badge>
                    </td>
                    <td className="ds-cell-tight">
                      {v.conversation_id
                        ? <Badge tone="destaque"><MessageSquare size={11} /> Vinculado</Badge>
                        : <span style={{ color: "var(--text-faint)" }}>—</span>}
                    </td>
                    <td>{formatarDataHora(v.sold_at)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </PageBody>

      <RegistrarVenda
        aberto={registrando}
        onFechar={() => setRegistrando(false)}
        onSalvo={() => { setRegistrando(false); carregar(); }}
      />
    </Page>
  );
}

/* ================= registro de venda ================= */

function RegistrarVenda({
  aberto, onFechar, onSalvo,
}: { aberto: boolean; onFechar: () => void; onSalvo: () => void }) {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [produto, setProduto] = useState("");
  const [produtoSku, setProdutoSku] = useState<string | null>(null);
  const [produtoId, setProdutoId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [valor, setValor] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [canal, setCanal] = useState("presencial");
  const [origem, setOrigem] = useState("desconhecida");
  const [pagamento, setPagamento] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [contexto, setContexto] = useState<any>(null);

  useEffect(() => {
    if (!aberto) {
      setNome(""); setTelefone(""); setProduto(""); setValor(""); setQuantidade("1");
      setProdutoSku(null); setProdutoId(null); setClienteId(null);
      setCanal("presencial"); setOrigem("desconhecida"); setPagamento("");
      setErros({}); setContexto(null);
    }
  }, [aberto]);

  // ao digitar o telefone, busca o cliente e a conversa e sugere a origem
  useEffect(() => {
    const digitos = telefone.replace(/\D/g, "");
    if (digitos.length < 10) { setContexto(null); return; }
    const t = window.setTimeout(async () => {
      try {
        const c = await apiJson<any>(`/sales/contexto?telefone=${encodeURIComponent(digitos)}`);
        setContexto(c);
        if (c.cliente?.name && !nome) setNome(c.cliente.name);
        if (c.origemSugerida) setOrigem(c.origemSugerida);
      } catch { setContexto(null); }
    }, 450);
    return () => window.clearTimeout(t);
  }, [telefone, nome]);

  async function salvar() {
    setSalvando(true); setErros({});
    try {
      await apiJson("/sales", {
        method: "POST",
        body: JSON.stringify({
          clienteNome: nome,
          clienteTelefone: telefone,
          produtoNome: produto,
          valorCents: lerCentavos(valor) ?? 0,
          quantidade: Number(quantidade) || 1,
          canal, origem, pagamento,
          produtoSku, produtoId,
          conversationId: contexto?.conversa?.id ?? null,
        }),
      });
      onSalvo();
    } catch (e) {
      const err = e as Error & { erros?: Record<string, string> };
      setErros(err.erros ?? { geral: err.message });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Drawer
      open={aberto}
      title="Registrar venda"
      subtitle="Inclusive as que fecharam na loja."
      onClose={onFechar}
      footer={
        <>
          <Button onClick={onFechar}>Cancelar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()}>Registrar</Button>
        </>
      }
    >
      <Field label="Cliente" hint="Digite o nome ou o número. Escolha na lista para vincular ao atendimento.">
        <Autocomplete
          autoFocus
          buscar={buscarClientes}
          inputMode="text"
          onChange={(v) => { setTelefone(v); setClienteId(null); }}
          onEscolher={(s) => {
            setTelefone(s.dados.phone);
            setNome(s.dados.name ?? "");
            setClienteId(s.dados.id);
          }}
          placeholder="Nome ou (92) 99999-9999"
          valor={telefone}
        />
      </Field>

      {contexto?.conversa ? (
        <div className="ds-aviso" data-tone="ok">
          <strong>Cliente já atendido pela loja</strong>
          <p>{contexto.explicacao}</p>
          <ul className="ds-aviso-lista">
            <li>
              <MessageSquare size={13} />
              <span>{contexto.conversa.last_message_text || "Sem prévia"}</span>
              <small>{formatarDataHora(contexto.conversa.last_message_at)}</small>
            </li>
          </ul>
        </div>
      ) : contexto && !contexto.conversa ? (
        <div className="ds-aviso" data-tone="info">
          <strong>Sem atendimento anterior</strong>
          <p>Nenhuma conversa encontrada para este número.</p>
        </div>
      ) : null}

      {contexto?.comprasAnteriores > 0 ? (
        <div className="ds-aviso" data-tone="destaque">
          <strong>Cliente recorrente</strong>
          <p>{contexto.comprasAnteriores} compra(s) anterior(es) registrada(s).</p>
        </div>
      ) : null}

      <Field label="Nome do cliente" required error={erros.clienteNome}>
        <Input onChange={(e) => setNome(e.target.value)} placeholder="Nome completo" value={nome} />
      </Field>

      <Field
        label="Produto"
        required
        error={erros.produtoNome}
        hint={produtoSku ? `Do catálogo · SKU ${produtoSku}` : "Busque no catálogo por nome ou SKU."}
      >
        <Autocomplete
          buscar={buscarProdutos}
          onChange={(v) => { setProduto(v); setProdutoSku(null); setProdutoId(null); }}
          onEscolher={(s) => {
            setProduto(s.dados.name);
            setProdutoSku(s.dados.sku);
            setProdutoId(s.dados.id);
            setValor((s.dados.price_cents / 100).toFixed(2).replace(".", ","));
          }}
          placeholder="Nome ou SKU do produto"
          valor={produto}
        />
      </Field>

      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "2fr 1fr" }}>
        <Field label="Valor unitário" required error={erros.valorCents}>
          <Input inputMode="decimal" onChange={(e) => setValor(e.target.value)} placeholder="549,00" value={valor} />
        </Field>
        <Field label="Qtd.">
          <Input inputMode="numeric" onChange={(e) => setQuantidade(e.target.value)} value={quantidade} />
        </Field>
      </div>

      {valor ? (
        <div className="ds-total">
          <span>Total</span>
          <strong>
            {formatarReais(
              (lerCentavos(valor) ?? 0) * (Number(quantidade) || 1),
            )}
          </strong>
          {Number(quantidade) > 1 ? <small>{quantidade} x {valor}</small> : null}
        </div>
      ) : null}

      <Field label="Onde fechou" hint="Presencial = o cliente veio até a loja.">
        <select className="ds-select" onChange={(e) => setCanal(e.target.value)} style={{ width: "100%" }} value={canal}>
          {Object.entries(CANAIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>

      <Field
        label="De onde o cliente veio"
        hint="Tráfego = veio de anúncio. É isso que dá o crédito da venda à campanha."
      >
        <select className="ds-select" onChange={(e) => setOrigem(e.target.value)} style={{ width: "100%" }} value={origem}>
          {Object.entries(ORIGENS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>

      {canal === "presencial" && origem === "trafego" ? (
        <div className="ds-aviso" data-tone="ok">
          <strong>Venda presencial vinda do anúncio</strong>
          <p>O evento de conversão vai para a Meta como venda na loja física, mantendo a atribuição da campanha.</p>
        </div>
      ) : null}

      <Field label="Pagamento">
        <Input onChange={(e) => setPagamento(e.target.value)} placeholder="Pix, cartão, dinheiro..." value={pagamento} />
      </Field>

      {erros.geral ? <div className="ds-aviso" data-tone="erro"><strong>{erros.geral}</strong></div> : null}
    </Drawer>
  );
}
