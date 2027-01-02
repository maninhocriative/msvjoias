/**
 * Clientes — reconstruida no padrao da referencia (tabela densa, acao por linha).
 *
 * Atende o fluxo da loja: o cliente orça no WhatsApp, nao compra no delivery,
 * vai ate a loja e fecha lá. Por isso o cadastro de balcao pede SO nome e
 * telefone, e ao salvar ja mostra a conversa daquele numero — e o que permite
 * marcar a venda como presencial sem perder a origem (trafego).
 */
import { useEffect, useState } from "react";
import {
  Gift, MapPin, MessageSquare, Pencil, Phone, Plus, RefreshCw, ShoppingBag,
  Store, Tag, UserPlus, Users, Wallet, X,
} from "lucide-react";
import { apiJson } from "../api/client";
import { useApiQuery, useBuscaAdiada, comParametros, useInvalidar } from "../ds/useApiQuery";
import {
  Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, Input,
  LoadingState, Page, PageBody, SearchInput,
  formatarDataHora, formatarTelefone,
} from "../ds/primitives";
import type { ViewId } from "./App";

type Cliente = {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  area_code: string | null;
  city: string | null;
  source: string | null;
  notes: string | null;
  stage: string | null;
  stage_at: string | null;
  interest: string | null;
  address_city: string | null;
  address_state: string | null;
  marketing_opt_out: number;
  last_interaction_at: string | null;
  created_at: string;
  tags: string[];
  compras: number;
  gasto_cents: number;
  ultima_compra: string | null;
  cashback_cents: number;
};

type Conversa = {
  id: string;
  channel: string;
  customer_name: string | null;
  last_message_text: string | null;
  last_message_at: string | null;
  fonte: string;
};

type Resposta = {
  clientes: Cliente[];
  resumo: { total: number; elegiveis: number; balcao: number; semNome: number };
  paginacao: { limite: number; offset: number; total: number; pagina: number; paginas: number };
};

/** 20 por pagina, como pedido: a lista inteira numa tela so nao da para ler. */
const POR_PAGINA = 20;

export function CustomersView({ onNavigate }: { onNavigate?: (v: ViewId) => void }) {
  const { valor: busca, setValor: setBusca, adiado } = useBuscaAdiada();
  const invalidar = useInvalidar();
  const [pagina, setPagina] = useState(1);
  // buscar manda de volta para a pagina 1: continuar na 7 depois de filtrar
  // costuma cair numa pagina que nao existe mais
  useEffect(() => { setPagina(1); }, [adiado]);

  const { data: dados, isLoading: carregando, error, refetch } =
    useApiQuery<Resposta>(
      ["customers", adiado, pagina],
      comParametros("/customers", { q: adiado, limit: POR_PAGINA, offset: (pagina - 1) * POR_PAGINA }),
    );
  const erro = error ? (error as Error).message : null;
  const carregar = () => { void refetch(); invalidar("customers"); };

  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [selecionado, setSelecionado] = useState<Cliente | null>(null);

  const resumo = dados?.resumo;

  return (
    <Page>
      <PageBody>
      <header className="cli-hero">
        <div className="cli-hero-texto">
          <span className="cli-hero-eyebrow">Base comercial</span>
          <h1>Clientes</h1>
          <p>Cadastro, histórico de atendimento e cashback no mesmo lugar. A etiqueta marcada no chat chega aqui.</p>
        </div>
        <div className="cli-hero-acoes">
          <Button icon={<RefreshCw size={15} />} onClick={() => carregar()}>Atualizar</Button>
          <Button icon={<UserPlus size={15} />} variant="primary" onClick={() => setCadastroAberto(true)}>
            Cadastro de balcão
          </Button>
        </div>
        <dl className="cli-hero-numeros">
          <div className="destaque">
            <dt>Clientes</dt>
            <dd>{resumo?.total ?? "—"}</dd>
          </div>
          <div>
            <dt>Elegíveis</dt>
            <dd>{resumo?.elegiveis ?? "—"}<small>sem opt-out</small></dd>
          </div>
          <div>
            <dt>Do balcão</dt>
            <dd>{resumo?.balcao ?? "—"}<small>cadastro presencial</small></dd>
          </div>
          <div className={resumo?.semNome ? "aviso" : undefined}>
            <dt>Sem nome</dt>
            <dd>{resumo?.semNome ?? "—"}<small>precisam de complemento</small></dd>
          </div>
        </dl>
      </header>

        <Card
          title="Base de clientes"
          subtitle={dados ? `${dados.paginacao.total} cliente${dados.paginacao.total === 1 ? "" : "s"}` : undefined}
          padded={false}
          actions={<SearchInput value={busca} onChange={setBusca} placeholder="Nome ou telefone..." />}
        >
          {carregando && !dados ? (
            <LoadingState label="Carregando clientes..." />
          ) : erro ? (
            <ErrorState message={erro} onRetry={carregar} />
          ) : !dados?.clientes.length ? (
            <EmptyState
              icon={<Users size={24} />}
              title={busca ? "Nenhum cliente encontrado" : "Nenhum cliente cadastrado"}
              description={busca ? "Tente outro nome ou número." : "Cadastre o primeiro cliente de balcão."}
              action={!busca ? <Button icon={<Plus size={15} />} variant="primary" onClick={() => setCadastroAberto(true)}>Cadastrar</Button> : undefined}
            />
          ) : (
            <div className="cli-grade">
              {dados.clientes.map((c) => (
                <article
                  className="cli-card"
                  data-etapa={c.stage ?? "sem"}
                  key={c.id}
                  onClick={() => setSelecionado(c)}
                  onKeyDown={(evento) => {
                    if (evento.key === "Enter" || evento.key === " ") {
                      evento.preventDefault();
                      setSelecionado(c);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ficha de ${c.name || formatarTelefone(c.phone)}`}
                >
                  <header>
                    <span className="cli-avatar">{iniciais(c.name, c.phone)}</span>
                    <div className="cli-card-nome">
                      <strong>{c.name || "Sem nome"}</strong>
                      <small><Phone size={11} />{formatarTelefone(c.phone)}</small>
                    </div>
                    <span className="cli-abrir" aria-hidden="true"><Pencil size={14} /></span>
                  </header>

                  {c.stage || c.tags.length ? (
                    <div className="cli-marcadores">
                      {c.stage ? <span className="cli-etapa" data-etapa={c.stage}><i />{rotuloEtapa(c.stage)}</span> : null}
                      {c.tags.filter((t) => t !== c.stage).slice(0, 3).map((tag) => <span className="cli-tag" key={tag}>{tag}</span>)}
                      {c.tags.filter((t) => t !== c.stage).length > 3
                        ? <span className="cli-tag mais">+{c.tags.filter((t) => t !== c.stage).length - 3}</span>
                        : null}
                    </div>
                  ) : null}

                  {/* Sem compra, sem gasto e sem cashback: as tres caixas
                    * viram so tracinhos. Na base dele isso e quase todo
                    * cliente, e a tela vira uma parede de "—" em que quem
                    * TEM numero nao se distingue de quem nao tem. */}
                  <dl className={!c.compras && !c.gasto_cents && !c.cashback_cents ? "cli-numeros vazia" : "cli-numeros"}>
                    <div>
                      <dt><ShoppingBag size={12} />Compras</dt>
                      <dd>{c.compras || "—"}</dd>
                    </div>
                    <div>
                      <dt><Wallet size={12} />Gasto</dt>
                      <dd>{c.gasto_cents ? reais(c.gasto_cents) : "—"}</dd>
                    </div>
                    <div className={c.cashback_cents > 0 ? "destaque" : undefined}>
                      <dt><Gift size={12} />Cashback</dt>
                      <dd>{c.cashback_cents ? reais(c.cashback_cents) : "—"}</dd>
                    </div>
                  </dl>

                  <footer>
                    <span className="cli-rodape">
                      <MapPin size={11} />
                      {c.address_city || c.city || "Sem cidade"}
                      {c.last_interaction_at ? ` · ${formatarDataHora(c.last_interaction_at)}` : ""}
                    </span>
                    {c.marketing_opt_out ? <Badge tone="erro" dot>Não enviar</Badge> : null}
                  </footer>
                </article>
              ))}
            </div>
          )}
          {dados && dados.paginacao.paginas > 1 ? (
            <nav className="cli-paginas" aria-label="Páginas de clientes">
              <Button
                size="sm"
                disabled={pagina <= 1}
                onClick={() => setPagina((atual) => Math.max(1, atual - 1))}
              >
                Anterior
              </Button>
              <span>
                Página <strong>{dados.paginacao.pagina}</strong> de {dados.paginacao.paginas}
                {" · "}
                {dados.paginacao.total} cliente{dados.paginacao.total === 1 ? "" : "s"}
              </span>
              <Button
                size="sm"
                disabled={pagina >= dados.paginacao.paginas}
                onClick={() => setPagina((atual) => Math.min(dados.paginacao.paginas, atual + 1))}
              >
                Próxima
              </Button>
            </nav>
          ) : null}
        </Card>
      </PageBody>

      <CadastroBalcao
        aberto={cadastroAberto}
        onFechar={() => setCadastroAberto(false)}
        onSalvo={() => { setCadastroAberto(false); carregar(); }}
      />

      <FichaCliente
        cliente={selecionado}
        onFechar={() => setSelecionado(null)}
        onAtualizado={() => carregar()}
        onIrParaInbox={() => onNavigate?.("inbox")}
      />
    </Page>
  );
}

/** A etapa guardada e um slug; na tela aparece o nome. */
function rotuloEtapa(slug: string): string {
  return ({
    novo: "Novo", interesse: "Interesse", negociando: "Negociando",
    aguardando: "Aguardando pagamento", comprou: "Comprou",
    "sem-resposta": "Sem resposta", perdido: "Perdido",
  } as Record<string, string>)[slug] ?? slug;
}

/** Centavos inteiros -> "R$ 1.234,56". O valor nunca vira float no caminho. */
function reais(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/* ================= cadastro de balcao ================= */

function CadastroBalcao({
  aberto, onFechar, onSalvo,
}: { aberto: boolean; onFechar: () => void; onSalvo: () => void }) {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState("");
  const [achado, setAchado] = useState<{ conversas: Conversa[]; cliente: any } | null>(null);

  useEffect(() => {
    if (!aberto) {
      setNome(""); setTelefone(""); setObservacao("");
      setErros({}); setErroGeral(""); setAchado(null);
    }
  }, [aberto]);

  // enquanto digita o telefone, ja procura se esse numero tem conversa
  useEffect(() => {
    const digitos = telefone.replace(/\D/g, "");
    if (digitos.length < 10) { setAchado(null); return; }
    const t = window.setTimeout(async () => {
      try {
        setAchado(await apiJson(`/customers/buscar-por-telefone?telefone=${encodeURIComponent(digitos)}`));
      } catch { setAchado(null); }
    }, 450);
    return () => window.clearTimeout(t);
  }, [telefone]);

  async function salvar() {
    setSalvando(true); setErros({}); setErroGeral("");
    try {
      await apiJson("/customers", {
        method: "POST",
        body: JSON.stringify({ nome, telefone, observacao }),
      });
      onSalvo();
    } catch (e) {
      const err = e as Error & { erros?: Record<string, string> };
      if (err.erros) setErros(err.erros);
      else setErroGeral(err.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Drawer
      open={aberto}
      title="Cadastro de balcão"
      subtitle="Só nome e telefone. O resto o sistema completa."
      onClose={onFechar}
      footer={
        <>
          <Button onClick={onFechar}>Cancelar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()} icon={<Plus size={15} />}>
            Cadastrar cliente
          </Button>
        </>
      }
    >
      <Field label="Nome" required error={erros.nome}>
        <Input autoFocus onChange={(e) => setNome(e.target.value)} placeholder="Nome do cliente" value={nome} />
      </Field>

      <Field label="Telefone" required error={erros.telefone} hint="Com DDD. O sistema normaliza o formato.">
        <Input
          inputMode="tel"
          onChange={(e) => setTelefone(e.target.value)}
          placeholder="(92) 99999-9999"
          value={telefone}
        />
      </Field>

      <Field label="Observação" hint="Opcional. Ex: veio pelo anúncio, quer aliança de tungstênio.">
        <Input onChange={(e) => setObservacao(e.target.value)} placeholder="Anotação rápida" value={observacao} />
      </Field>

      {/* o ponto central do fluxo: avisar que esse numero ja falou com a loja */}
      {achado?.cliente ? (
        <div className="ds-aviso" data-tone="aviso">
          <strong>Este telefone já está cadastrado</strong>
          <p>{achado.cliente.name || "Sem nome"} · salvar vai completar o cadastro, não duplicar.</p>
        </div>
      ) : null}

      {achado?.conversas?.length ? (
        <div className="ds-aviso" data-tone="ok">
          <strong>{achado.conversas.length} conversa(s) encontrada(s) no WhatsApp</strong>
          <p>Este cliente já foi atendido. Ao registrar a venda, marque como presencial para manter a origem do anúncio.</p>
          <ul className="ds-aviso-lista">
            {achado.conversas.slice(0, 3).map((c) => (
              <li key={c.id}>
                <MessageSquare size={13} />
                <span>{c.last_message_text || "Sem prévia"}</span>
                <small>{formatarDataHora(c.last_message_at)}</small>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {erroGeral ? <div className="ds-aviso" data-tone="erro"><strong>{erroGeral}</strong></div> : null}
    </Drawer>
  );
}

/* ================= ficha do cliente ================= */

type Compra = {
  id: string; product_name: string; product_sku: string | null; quantity: number;
  total_cents: number; discount_cents: number; payment_method: string | null;
  channel: string; origin: string; status: string; sold_by: string | null; sold_at: string;
};

type Movimento = { id: string; cents: number; kind: string; sale_id: string | null; note: string | null; created_at: string };

type MensagemFicha = {
  id: string; direction: string; body: string | null; message_type: string;
  media_url: string | null; created_at: string;
};

type Detalhe = {
  cliente: Record<string, any>;
  tags: string[];
  conversas: Conversa[];
  compras: Compra[];
  cashback: { saldoCents: number; movimentos: Movimento[] };
  resumo: { compras: number; gastoCents: number; ultimaCompra: string | null };
  mensagens: MensagemFicha[];
};

type AbaFicha = "dados" | "compras" | "cashback" | "conversa";

/**
 * Ficha do cliente, em modal no centro da tela.
 *
 * Tudo que se sabe sobre a pessoa numa so janela: dados, compras, extrato de
 * cashback e o que ela falou no WhatsApp. Antes era uma gaveta lateral so com
 * nome e observacao — para saber se o cliente ja comprou era preciso sair da
 * tela e procurar em Vendas.
 */
function FichaCliente({
  cliente, onFechar, onAtualizado, onIrParaInbox,
}: {
  cliente: Cliente | null;
  onFechar: () => void;
  onAtualizado: () => void;
  onIrParaInbox: () => void;
}) {
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [aba, setAba] = useState<AbaFicha>("dados");
  const [form, setForm] = useState<Record<string, string>>({});
  const [optOut, setOptOut] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!cliente) { setDetalhe(null); return; }
    setAba("dados");
    setErro("");
    setOptOut(Boolean(cliente.marketing_opt_out));
    setDetalhe(null);
    void apiJson<Detalhe>(`/customers/${cliente.id}`)
      .then((dados) => {
        setDetalhe(dados);
        const c = dados.cliente;
        setForm({
          nome: c.name ?? "", email: c.email ?? "", documento: c.document ?? "",
          aniversario: c.birthday ?? "", cidade: c.city ?? "", observacao: c.notes ?? "",
          cep: c.address_zip ?? "", logradouro: c.address_street ?? "", numero: c.address_number ?? "",
          complemento: c.address_complement ?? "", bairro: c.address_district ?? "",
          cidadeEndereco: c.address_city ?? "", estado: c.address_state ?? "",
        });
      })
      .catch((e) => setErro(e instanceof Error ? e.message : "Falha ao carregar a ficha."));
  }, [cliente]);

  // Esc fecha, como em qualquer modal
  useEffect(() => {
    if (!cliente) return;
    const aoTeclar = (evento: KeyboardEvent) => { if (evento.key === "Escape") onFechar(); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [cliente, onFechar]);

  const mudar = (campo: string) => (evento: React.ChangeEvent<HTMLInputElement>) =>
    setForm((atual) => ({ ...atual, [campo]: evento.target.value }));

  async function salvar() {
    if (!cliente) return;
    setSalvando(true);
    setErro("");
    try {
      await apiJson(`/customers/${cliente.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...form, marketingOptOut: optOut }),
      });
      onAtualizado();
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function lancarCashback(valor: string, tipo: string, observacao: string) {
    if (!cliente) return;
    await apiJson(`/customers/${cliente.id}/cashback`, {
      method: "POST",
      body: JSON.stringify({ valor, tipo, observacao }),
    });
    const atualizado = await apiJson<Detalhe>(`/customers/${cliente.id}`);
    setDetalhe(atualizado);
    onAtualizado();
  }

  if (!cliente) return null;

  const abas: Array<[AbaFicha, string, number | null]> = [
    ["dados", "Dados", null],
    ["compras", "Compras", detalhe?.resumo.compras ?? null],
    ["cashback", "Cashback", detalhe?.cashback.movimentos.length ?? null],
    ["conversa", "Conversa", detalhe?.mensagens.length ?? null],
  ];

  return (
    <div className="cli-modal-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <section className="cli-modal" role="dialog" aria-modal="true" aria-label="Ficha do cliente">
        <header>
          <span className="cli-avatar grande">{iniciais(cliente.name, cliente.phone)}</span>
          <div className="cli-modal-titulo">
            <strong>{cliente.name || "Cliente sem nome"}</strong>
            <small>{formatarTelefone(cliente.phone)}{cliente.stage ? ` · ${cliente.stage}` : ""}</small>
          </div>
          <div className="cli-modal-resumo">
            <span><b>{detalhe?.resumo.compras ?? "—"}</b> compras</span>
            <span><b>{detalhe ? reais(detalhe.resumo.gastoCents) : "—"}</b> gasto</span>
            <span className="cashback"><b>{detalhe ? reais(detalhe.cashback.saldoCents) : "—"}</b> cashback</span>
          </div>
          <button onClick={onFechar} type="button" aria-label="Fechar"><X size={20} /></button>
        </header>

        <nav className="cli-abas" role="tablist">
          {abas.map(([id, rotulo, contagem]) => (
            <button
              aria-selected={aba === id}
              className={aba === id ? "ativa" : ""}
              key={id}
              onClick={() => setAba(id)}
              role="tab"
              type="button"
            >
              {rotulo}
              {contagem ? <b>{contagem}</b> : null}
            </button>
          ))}
        </nav>

        <div className="cli-modal-corpo">
          {!detalhe && !erro ? <LoadingState label="Carregando ficha..." /> : null}
          {erro ? <div className="ds-aviso" data-tone="erro">{erro}</div> : null}

          {detalhe && aba === "dados" ? (
            <AbaDados
              form={form}
              mudar={mudar}
              optOut={optOut}
              setOptOut={setOptOut}
              tags={detalhe.tags}
              cliente={detalhe.cliente}
            />
          ) : null}

          {detalhe && aba === "compras" ? <AbaCompras compras={detalhe.compras} /> : null}

          {detalhe && aba === "cashback" ? (
            <AbaCashback
              saldoCents={detalhe.cashback.saldoCents}
              movimentos={detalhe.cashback.movimentos}
              onLancar={lancarCashback}
            />
          ) : null}

          {detalhe && aba === "conversa" ? (
            <AbaConversa mensagens={detalhe.mensagens} conversas={detalhe.conversas} onIrParaInbox={onIrParaInbox} />
          ) : null}
        </div>

        <footer className="cli-modal-rodape">
          <Button onClick={onFechar}>Fechar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()}>Salvar alterações</Button>
        </footer>
      </section>
    </div>
  );
}

function AbaDados({ form, mudar, optOut, setOptOut, tags, cliente }: {
  form: Record<string, string>;
  mudar: (campo: string) => (e: React.ChangeEvent<HTMLInputElement>) => void;
  optOut: boolean;
  setOptOut: (v: boolean) => void;
  tags: string[];
  cliente: Record<string, any>;
}) {
  return (
    <>
      {tags.length ? (
        <section className="cli-bloco">
          <h4><Tag size={13} /> Etiquetas <small>vêm do chat, em tempo real</small></h4>
          <div className="cli-tags">{tags.map((t) => <span key={t}>{t}</span>)}</div>
        </section>
      ) : null}

      {cliente.interest ? (
        <section className="cli-bloco">
          <h4>Interesse</h4>
          <p className="cli-interesse">{cliente.interest}</p>
        </section>
      ) : null}

      <section className="cli-bloco">
        <h4>Dados pessoais</h4>
        <div className="cli-campos">
          <Field label="Nome"><Input onChange={mudar("nome")} value={form.nome ?? ""} /></Field>
          <Field label="E-mail"><Input onChange={mudar("email")} value={form.email ?? ""} placeholder="cliente@email.com" /></Field>
          <Field label="CPF"><Input onChange={mudar("documento")} value={form.documento ?? ""} placeholder="Opcional" /></Field>
          <Field label="Aniversário"><Input onChange={mudar("aniversario")} value={form.aniversario ?? ""} placeholder="AAAA-MM-DD" type="date" /></Field>
        </div>
      </section>

      <section className="cli-bloco">
        <h4>Endereço <small>para entrega e nota</small></h4>
        <div className="cli-campos">
          <Field label="CEP"><Input onChange={mudar("cep")} value={form.cep ?? ""} placeholder="69000-000" /></Field>
          <Field label="Logradouro"><Input onChange={mudar("logradouro")} value={form.logradouro ?? ""} /></Field>
          <Field label="Número"><Input onChange={mudar("numero")} value={form.numero ?? ""} /></Field>
          <Field label="Complemento"><Input onChange={mudar("complemento")} value={form.complemento ?? ""} /></Field>
          <Field label="Bairro"><Input onChange={mudar("bairro")} value={form.bairro ?? ""} /></Field>
          <Field label="Cidade"><Input onChange={mudar("cidadeEndereco")} value={form.cidadeEndereco ?? ""} /></Field>
          <Field label="Estado"><Input onChange={mudar("estado")} value={form.estado ?? ""} placeholder="AM" maxLength={2} /></Field>
        </div>
      </section>

      <section className="cli-bloco">
        <h4>Observação</h4>
        <Field label=""><Input onChange={mudar("observacao")} value={form.observacao ?? ""} placeholder="Anotação interna sobre este cliente" /></Field>
        <label className="ds-switch">
          <input checked={optOut} onChange={(e) => setOptOut(e.target.checked)} type="checkbox" />
          <span>
            <strong>Não enviar campanhas</strong>
            <small>O cliente pediu para não receber mensagens de marketing.</small>
          </span>
        </label>
      </section>
    </>
  );
}

function AbaCompras({ compras }: { compras: Compra[] }) {
  if (!compras.length) {
    return <EmptyState icon={<ShoppingBag size={22} />} title="Nenhuma compra registrada" description="Quando a venda for registrada, ela aparece aqui." />;
  }
  return (
    <div className="cli-linhas">
      {compras.map((compra) => (
        <article className={compra.status === "cancelada" ? "cli-linha cancelada" : "cli-linha"} key={compra.id}>
          <div>
            <strong>{compra.product_name}</strong>
            <small>
              {compra.quantity > 1 ? `${compra.quantity}× · ` : ""}
              {compra.product_sku || "sem SKU"}
              {compra.payment_method ? ` · ${compra.payment_method}` : ""}
              {` · ${compra.channel}`}
            </small>
          </div>
          <div className="cli-linha-valor">
            <strong>{reais(compra.total_cents)}</strong>
            <small>{formatarDataHora(compra.sold_at)}</small>
          </div>
          {compra.status !== "confirmada" ? <Badge tone={compra.status === "cancelada" ? "erro" : "aviso"}>{compra.status}</Badge> : null}
        </article>
      ))}
    </div>
  );
}

function AbaCashback({ saldoCents, movimentos, onLancar }: {
  saldoCents: number;
  movimentos: Movimento[];
  onLancar: (valor: string, tipo: string, observacao: string) => Promise<void>;
}) {
  const [valor, setValor] = useState("");
  const [tipo, setTipo] = useState("venda");
  const [observacao, setObservacao] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  async function lancar() {
    if (!valor.trim() || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      await onLancar(valor, tipo, observacao);
      setValor("");
      setObservacao("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível lançar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <div className="cli-saldo">
        <span>Saldo de cashback</span>
        <strong>{reais(saldoCents)}</strong>
      </div>

      <section className="cli-bloco">
        <h4>Lançar <small>crédito ou resgate</small></h4>
        <div className="cli-lancar">
          <Input onChange={(e) => setValor(e.target.value)} placeholder="0,00" value={valor} />
          <select onChange={(e) => setTipo(e.target.value)} value={tipo}>
            <option value="venda">Crédito por venda</option>
            <option value="ajuste">Ajuste manual</option>
            <option value="resgate">Resgate (usou na loja)</option>
            <option value="expiracao">Expiração</option>
          </select>
          <Input onChange={(e) => setObservacao(e.target.value)} placeholder="Motivo (opcional)" value={observacao} />
          <Button variant="primary" loading={enviando} onClick={() => void lancar()}>Lançar</Button>
        </div>
        {erro ? <p className="ds-field-hint" style={{ color: "var(--danger)" }}>{erro}</p> : null}
      </section>

      {movimentos.length ? (
        <div className="cli-linhas">
          {movimentos.map((m) => (
            <article className="cli-linha" key={m.id}>
              <div>
                <strong>{rotuloCashback(m.kind)}</strong>
                <small>{m.note || "Sem observação"}</small>
              </div>
              <div className="cli-linha-valor">
                <strong className={m.cents > 0 ? "positivo" : "negativo"}>
                  {m.cents > 0 ? "+" : "−"}{reais(Math.abs(m.cents))}
                </strong>
                <small>{formatarDataHora(m.created_at)}</small>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="ds-field-hint">Nenhum lançamento ainda.</p>
      )}
    </>
  );
}

function AbaConversa({ mensagens, conversas, onIrParaInbox }: {
  mensagens: MensagemFicha[];
  conversas: Conversa[];
  onIrParaInbox: () => void;
}) {
  if (!mensagens.length) {
    return (
      <EmptyState
        icon={<MessageSquare size={22} />}
        title="Nenhuma mensagem encontrada"
        description="Este telefone ainda não tem conversa registrada no inbox."
      />
    );
  }
  return (
    <>
      <div className="cli-conversa">
        {mensagens.map((m) => (
          <div className={m.direction === "outbound" ? "cli-msg saiu" : "cli-msg entrou"} key={m.id}>
            <span>{m.body || `[${m.message_type}]`}</span>
            <time>{formatarDataHora(m.created_at)}</time>
          </div>
        ))}
      </div>
      <Button size="sm" icon={<MessageSquare size={14} />} onClick={onIrParaInbox} style={{ marginTop: 12 }}>
        Abrir no inbox {conversas.length > 1 ? `(${conversas.length} conversas)` : ""}
      </Button>
    </>
  );
}

function rotuloCashback(kind: string): string {
  return ({ venda: "Crédito por venda", resgate: "Resgate", ajuste: "Ajuste manual", expiracao: "Expiração" } as Record<string, string>)[kind] ?? kind;
}

/* ================= apoio ================= */

function iniciais(nome: string | null, telefone: string): string {
  const n = (nome ?? "").trim();
  if (n) {
    const partes = n.split(/\s+/).filter(Boolean);
    return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
  }
  return telefone.slice(-2);
}

function rotuloOrigem(source: string | null): string {
  if (!source) return "—";
  if (source.startsWith("balcao")) return "Balcão";
  if (source.startsWith("legado")) return "Histórico";
  return source;
}
