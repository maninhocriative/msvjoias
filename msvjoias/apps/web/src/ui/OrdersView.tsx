import { useEffect, useState } from "react";
import { lerCentavos, centavosParaCampo } from "./moeda";
import {
  AlertTriangle, Check, ClipboardList, LoaderCircle, Package, Plus, RefreshCw, X,
} from "lucide-react";
import { apiJson } from "../api/client";
import { useApiQuery, useBuscaAdiada, comParametros, useInvalidar } from "../ds/useApiQuery";
import {
  Button, Card, EmptyState, ErrorState, Field, Input, LoadingState,
  Page, PageBody, SearchInput, formatarDataHora, formatarTelefone,
} from "../ds/primitives";

/**
 * Pedidos.
 *
 * A tela antiga lia "intenção identificada na conversa" da base velha — que é
 * palpite sobre interesse, não pedido. Pedido tem produto, valor, prazo e, o
 * que mais importa aqui, uma ETAPA.
 *
 * O card mostra o caminho inteiro do pedido, com a etapa atual acesa. É o que
 * permite ver de relance onde cada um travou — quase sempre entre a prévia e
 * o pagamento, que é o caso que vamos automatizar depois.
 */

type Etapa = {
  slug: string; name: string; color: string;
  sort_order: number; is_final: number; alerta_dias: number | null;
};

type Pedido = {
  id: string; code: string; customer_name: string; customer_phone: string | null;
  product_name: string; product_sku: string | null; quantity: number;
  size: string | null; engraving: string | null;
  total_cents: number; paid_cents: number; payment_method: string | null;
  stage: string; stage_at: string; due_at: string | null;
  channel: string; origin: string; notes: string | null;
  etapa_nome: string; etapa_cor: string; etapa_ordem: number; etapa_final: boolean;
  dias_na_etapa: number; tempo_na_etapa: string; atrasado: boolean;
  falta_pagar_cents: number;
};

type Resposta = {
  pedidos: Pedido[];
  etapas: Etapa[];
  resumo: {
    por_etapa: Array<{ etapa: string; nome: string; cor: string; quantidade: number; valor_cents: number }>;
    atrasados: number;
  };
  paginacao: { limite: number; offset: number; total: number; pagina: number; paginas: number };
};

const POR_PAGINA = 20;

const reais = (cents: number) =>
  (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function OrdersView() {
  const { valor: busca, setValor: setBusca, adiado } = useBuscaAdiada();
  const invalidar = useInvalidar();
  const [pagina, setPagina] = useState(1);
  const [filtroEtapa, setFiltroEtapa] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Pedido | null>(null);
  const [criando, setCriando] = useState(false);

  useEffect(() => { setPagina(1); }, [adiado, filtroEtapa]);

  const { data, isLoading, error, refetch } = useApiQuery<Resposta>(
    ["orders", adiado, pagina, filtroEtapa],
    comParametros("/orders", {
      q: adiado,
      etapa: filtroEtapa ?? undefined,
      limit: POR_PAGINA,
      offset: (pagina - 1) * POR_PAGINA,
    }),
  );

  const recarregar = () => { void refetch(); invalidar("orders"); };
  const erro = error ? (error as Error).message : null;
  const etapas = data?.etapas ?? [];
  const porEtapa = new Map((data?.resumo.por_etapa ?? []).map((e) => [e.etapa, e]));

  return (
    <Page>
      <PageBody>
        <header className="ped-hero">
          <div className="ped-hero-texto">
            <span className="ped-hero-eyebrow">Produção</span>
            <h1>Pedidos</h1>
            <p>Onde cada pedido está no caminho até a entrega. O que fica parado além do normal aparece marcado.</p>
          </div>
          <div className="ped-hero-acoes">
            <Button icon={<RefreshCw size={15} />} onClick={recarregar}>Atualizar</Button>
            <Button icon={<Plus size={15} />} variant="primary" onClick={() => setCriando(true)}>Novo pedido</Button>
          </div>

          {/* O funil é também o filtro: clicar numa etapa mostra só ela. */}
          <nav className="ped-funil" aria-label="Etapas do pedido">
            <button
              className={filtroEtapa === null ? "ped-funil-item ativo" : "ped-funil-item"}
              onClick={() => setFiltroEtapa(null)}
              type="button"
            >
              <span className="ped-funil-qtd">{data?.paginacao.total ?? "—"}</span>
              <span className="ped-funil-nome">Todos</span>
            </button>
            {etapas.filter((e) => !e.is_final).map((etapa) => {
              const resumo = porEtapa.get(etapa.slug);
              return (
                <button
                  className={filtroEtapa === etapa.slug ? "ped-funil-item ativo" : "ped-funil-item"}
                  key={etapa.slug}
                  onClick={() => setFiltroEtapa(filtroEtapa === etapa.slug ? null : etapa.slug)}
                  style={{ "--etapa": etapa.color } as React.CSSProperties}
                  type="button"
                >
                  <span className="ped-funil-qtd">{resumo?.quantidade ?? 0}</span>
                  <span className="ped-funil-nome">{etapa.name}</span>
                  {resumo?.valor_cents ? <small>{reais(resumo.valor_cents)}</small> : null}
                </button>
              );
            })}
          </nav>

          {data?.resumo.atrasados ? (
            <p className="ped-alerta">
              <AlertTriangle size={14} />
              {data.resumo.atrasados} pedido{data.resumo.atrasados === 1 ? "" : "s"} parado
              {data.resumo.atrasados === 1 ? "" : "s"} na mesma etapa além do normal.
            </p>
          ) : null}
        </header>

        <Card
          title="Pedidos"
          subtitle={data ? `${data.paginacao.total} no total` : undefined}
          padded={false}
          actions={<SearchInput value={busca} onChange={setBusca} placeholder="Cliente, código ou produto..." />}
        >
          {isLoading && !data ? (
            <LoadingState label="Carregando pedidos..." />
          ) : erro ? (
            <ErrorState message={erro} onRetry={recarregar} />
          ) : !data?.pedidos.length ? (
            <EmptyState
              icon={<ClipboardList size={24} />}
              title={busca || filtroEtapa ? "Nenhum pedido neste filtro" : "Nenhum pedido ainda"}
              description={
                busca || filtroEtapa
                  ? "Tente outro termo ou limpe o filtro de etapa."
                  : "Crie o primeiro pedido a partir de um atendimento."
              }
              action={
                !busca && !filtroEtapa
                  ? <Button icon={<Plus size={15} />} variant="primary" onClick={() => setCriando(true)}>Novo pedido</Button>
                  : undefined
              }
            />
          ) : (
            <div className="ped-grade">
              {data.pedidos.map((pedido) => (
                <CardPedido
                  etapas={etapas}
                  key={pedido.id}
                  onAbrir={() => setAberto(pedido)}
                  pedido={pedido}
                />
              ))}
            </div>
          )}

          {data && data.paginacao.paginas > 1 ? (
            <nav className="ped-paginas">
              <Button size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}>Anterior</Button>
              <span>Página <strong>{data.paginacao.pagina}</strong> de {data.paginacao.paginas}</span>
              <Button size="sm" disabled={pagina >= data.paginacao.paginas} onClick={() => setPagina((p) => p + 1)}>Próxima</Button>
            </nav>
          ) : null}
        </Card>
      </PageBody>

      {aberto ? (
        <FichaPedido
          etapas={etapas}
          pedido={aberto}
          onFechar={() => setAberto(null)}
          onSalvo={() => { setAberto(null); recarregar(); }}
        />
      ) : null}

      {criando ? (
        <NovoPedido
          etapas={etapas}
          onFechar={() => setCriando(false)}
          onCriado={() => { setCriando(false); recarregar(); }}
        />
      ) : null}
    </Page>
  );
}

/** O card traz o caminho inteiro, com a etapa atual acesa e as vencidas marcadas. */
function CardPedido({ pedido, etapas, onAbrir }: { pedido: Pedido; etapas: Etapa[]; onAbrir: () => void }) {
  const caminho = etapas.filter((e) => !e.is_final);
  const atual = caminho.findIndex((e) => e.slug === pedido.stage);
  const cancelado = pedido.stage === "cancelado";

  return (
    <article
      className={`ped-card${pedido.atrasado ? " atrasado" : ""}${cancelado ? " cancelado" : ""}`}
      onClick={onAbrir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAbrir(); } }}
      role="button"
      style={{ "--etapa": pedido.etapa_cor } as React.CSSProperties}
      tabIndex={0}
      aria-label={`Abrir pedido ${pedido.code}`}
    >
      <header>
        <div className="ped-card-nome">
          <strong>{pedido.customer_name}</strong>
          <small>{pedido.customer_phone ? formatarTelefone(pedido.customer_phone) : "Sem telefone"}</small>
        </div>
        <code className="ped-codigo">{pedido.code}</code>
      </header>

      <div className="ped-produto">
        <Package size={14} />
        <span>
          {pedido.quantity > 1 ? `${pedido.quantity}× ` : ""}{pedido.product_name}
          {pedido.size ? ` · tam ${pedido.size}` : ""}
        </span>
      </div>
      {pedido.engraving ? <p className="ped-gravacao">Gravação: “{pedido.engraving}”</p> : null}

      {/* o mapa de etapas: um traço por etapa, as passadas preenchidas */}
      <div className="ped-mapa" aria-label={`Etapa: ${pedido.etapa_nome}`}>
        {caminho.map((etapa, indice) => (
          <span
            className={
              cancelado ? "ped-passo cancelado"
                : indice < atual ? "ped-passo feito"
                : indice === atual ? "ped-passo atual"
                : "ped-passo"
            }
            key={etapa.slug}
            style={{ "--passo": etapa.color } as React.CSSProperties}
            title={etapa.name}
          />
        ))}
      </div>

      <div className="ped-etapa-linha">
        <span className="ped-etapa"><i />{pedido.etapa_nome}</span>
        <span className={pedido.atrasado ? "ped-tempo atrasado" : "ped-tempo"}>
          {pedido.atrasado ? <AlertTriangle size={11} /> : null}
          {pedido.tempo_na_etapa}
        </span>
      </div>

      <footer>
        <div className="ped-valores">
          <strong>{reais(pedido.total_cents)}</strong>
          {pedido.falta_pagar_cents > 0 && pedido.total_cents > 0 ? (
            <small className="falta">falta {reais(pedido.falta_pagar_cents)}</small>
          ) : pedido.total_cents > 0 ? (
            <small className="quitado"><Check size={10} />pago</small>
          ) : null}
        </div>
        {pedido.due_at ? <small className="ped-prazo">entrega {formatarDataHora(pedido.due_at)}</small> : null}
      </footer>
    </article>
  );
}

/* ================= ficha do pedido ================= */

function FichaPedido({ pedido, etapas, onFechar, onSalvo }: {
  pedido: Pedido; etapas: Etapa[]; onFechar: () => void; onSalvo: () => void;
}) {
  const [etapa, setEtapa] = useState(pedido.stage);
  const [valor, setValor] = useState(centavosParaCampo(pedido.total_cents));
  const [pago, setPago] = useState(centavosParaCampo(pedido.paid_cents));
  const [gravacao, setGravacao] = useState(pedido.engraving ?? "");
  const [tamanho, setTamanho] = useState(pedido.size ?? "");
  const [prazo, setPrazo] = useState(pedido.due_at?.slice(0, 10) ?? "");
  const [observacao, setObservacao] = useState(pedido.notes ?? "");
  const [historico, setHistorico] = useState<any[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    void apiJson<{ historico: any[] }>(`/orders/${pedido.id}`)
      .then((d) => setHistorico(d.historico ?? []))
      .catch(() => setHistorico([]));
  }, [pedido.id]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  async function salvar() {
    setSalvando(true);
    setErro("");
    try {
      await apiJson(`/orders/${pedido.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          etapa,
          valorCents: lerCentavos(valor) ?? 0,
          pagoCents: lerCentavos(pago) ?? 0,
          gravacao, tamanho, prazo: prazo || null, observacao,
        }),
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
      setSalvando(false);
    }
  }

  return (
    <div className="ped-modal-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <section className="ped-modal" role="dialog" aria-modal="true" aria-label={`Pedido ${pedido.code}`}>
        <header>
          <div>
            <strong>{pedido.customer_name}</strong>
            <small>{pedido.code} · {pedido.product_name}</small>
          </div>
          <button onClick={onFechar} type="button" aria-label="Fechar"><X size={20} /></button>
        </header>

        <div className="ped-modal-corpo">
          <section className="ped-bloco">
            <h4>Etapa <small>mudar aqui registra no histórico</small></h4>
            <div className="ped-etapas-escolha">
              {etapas.map((opcao) => (
                <button
                  className={etapa === opcao.slug ? "ped-etapa-op ativa" : "ped-etapa-op"}
                  key={opcao.slug}
                  onClick={() => setEtapa(opcao.slug)}
                  style={{ "--etapa": opcao.color } as React.CSSProperties}
                  type="button"
                >
                  <i />{opcao.name}
                </button>
              ))}
            </div>
            <p className="ped-dica">
              Está nesta etapa {pedido.tempo_na_etapa}
              {pedido.atrasado ? " — além do normal para ela." : "."}
            </p>
          </section>

          <section className="ped-bloco">
            <h4>Valores</h4>
            <div className="ped-campos">
              <Field label="Total do pedido"><Input inputMode="decimal" onChange={(e) => setValor(e.target.value)} value={valor} /></Field>
              <Field label="Já pago" hint="Entrada ou pagamento parcial"><Input inputMode="decimal" onChange={(e) => setPago(e.target.value)} value={pago} /></Field>
              <Field label="Prazo de entrega"><Input onChange={(e) => setPrazo(e.target.value)} type="date" value={prazo} /></Field>
            </div>
          </section>

          <section className="ped-bloco">
            <h4>Peça</h4>
            <div className="ped-campos">
              <Field label="Tamanho"><Input onChange={(e) => setTamanho(e.target.value)} value={tamanho} /></Field>
              <Field label="Gravação" hint="O que vai gravado"><Input onChange={(e) => setGravacao(e.target.value)} value={gravacao} /></Field>
            </div>
            <Field label="Observação"><Input onChange={(e) => setObservacao(e.target.value)} value={observacao} /></Field>
          </section>

          {historico.length ? (
            <section className="ped-bloco">
              <h4>Histórico</h4>
              <div className="ped-historico">
                {historico.map((h) => (
                  <div key={h.id}>
                    <span>
                      {h.from_stage ? `${rotulo(etapas, h.from_stage)} → ` : ""}
                      <strong>{rotulo(etapas, h.to_stage)}</strong>
                    </span>
                    <small>{formatarDataHora(h.created_at)}{h.changed_by ? ` · ${h.changed_by}` : ""}</small>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {erro ? <p className="ped-erro">{erro}</p> : null}
        </div>

        <footer className="ped-modal-rodape">
          <Button onClick={onFechar}>Fechar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()}>Salvar</Button>
        </footer>
      </section>
    </div>
  );
}

function NovoPedido({ etapas, onFechar, onCriado }: { etapas: Etapa[]; onFechar: () => void; onCriado: () => void }) {
  const [form, setForm] = useState({
    clienteNome: "", clienteTelefone: "", produtoNome: "", quantidade: "1",
    tamanho: "", gravacao: "", valor: "", pago: "", prazo: "", observacao: "",
  });
  const [etapa, setEtapa] = useState("orcamento");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const mudar = (campo: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((atual) => ({ ...atual, [campo]: e.target.value }));

  async function criar() {
    setSalvando(true);
    setErro("");
    try {
      await apiJson("/orders", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          etapa,
          quantidade: Number(form.quantidade) || 1,
          valorCents: lerCentavos(form.valor) ?? 0,
          pagoCents: lerCentavos(form.pago) ?? 0,
          prazo: form.prazo || null,
        }),
      });
      onCriado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível criar o pedido.");
      setSalvando(false);
    }
  }

  return (
    <div className="ped-modal-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <section className="ped-modal" role="dialog" aria-modal="true" aria-label="Novo pedido">
        <header>
          <div><strong>Novo pedido</strong><small>O código é gerado automaticamente</small></div>
          <button onClick={onFechar} type="button" aria-label="Fechar"><X size={20} /></button>
        </header>

        <div className="ped-modal-corpo">
          <section className="ped-bloco">
            <h4>Cliente</h4>
            <div className="ped-campos">
              <Field label="Nome *"><Input onChange={mudar("clienteNome")} value={form.clienteNome} /></Field>
              <Field label="Telefone"><Input onChange={mudar("clienteTelefone")} value={form.clienteTelefone} placeholder="(92) 90000-0000" /></Field>
            </div>
          </section>

          <section className="ped-bloco">
            <h4>Peça</h4>
            <div className="ped-campos">
              <Field label="Produto *"><Input onChange={mudar("produtoNome")} value={form.produtoNome} /></Field>
              <Field label="Quantidade"><Input inputMode="numeric" onChange={mudar("quantidade")} value={form.quantidade} /></Field>
              <Field label="Tamanho"><Input onChange={mudar("tamanho")} value={form.tamanho} /></Field>
              <Field label="Gravação"><Input onChange={mudar("gravacao")} value={form.gravacao} /></Field>
            </div>
          </section>

          <section className="ped-bloco">
            <h4>Valores e prazo</h4>
            <div className="ped-campos">
              <Field label="Total"><Input inputMode="decimal" onChange={mudar("valor")} value={form.valor} placeholder="0,00" /></Field>
              <Field label="Já pago"><Input inputMode="decimal" onChange={mudar("pago")} value={form.pago} placeholder="0,00" /></Field>
              <Field label="Entrega"><Input onChange={mudar("prazo")} type="date" value={form.prazo} /></Field>
            </div>
          </section>

          <section className="ped-bloco">
            <h4>Começa em</h4>
            <div className="ped-etapas-escolha">
              {etapas.filter((e) => !e.is_final).map((opcao) => (
                <button
                  className={etapa === opcao.slug ? "ped-etapa-op ativa" : "ped-etapa-op"}
                  key={opcao.slug}
                  onClick={() => setEtapa(opcao.slug)}
                  style={{ "--etapa": opcao.color } as React.CSSProperties}
                  type="button"
                >
                  <i />{opcao.name}
                </button>
              ))}
            </div>
          </section>

          {erro ? <p className="ped-erro">{erro}</p> : null}
        </div>

        <footer className="ped-modal-rodape">
          <Button onClick={onFechar}>Cancelar</Button>
          <Button
            variant="primary"
            loading={salvando}
            disabled={!form.clienteNome.trim() || !form.produtoNome.trim()}
            onClick={() => void criar()}
          >
            {salvando ? <LoaderCircle className="spin" size={15} /> : null}Criar pedido
          </Button>
        </footer>
      </section>
    </div>
  );
}

function rotulo(etapas: Etapa[], slug: string): string {
  return etapas.find((e) => e.slug === slug)?.name ?? slug;
}
