/**
 * Catalogo — reconstruida no sistema de design.
 *
 * A tela antiga lia o catalogo do Supabase e empilhava os cards. Esta le o
 * catalogo do D1 (a fonte da verdade agora) e tem duas visoes: tabela densa,
 * que e a referencia do sistema, e grade com foto, para conferir imagem.
 */
import { useEffect, useState } from "react";
import { lerCentavos, centavosParaCampo } from "./moeda";
import {
  Boxes, Camera, CircleSlash, Grid2x2, LayoutList, Package, Plus, RefreshCw, Search, Trash2, Sparkles, X,
} from "lucide-react";
import { apiJson, API_URL } from "../api/client";
import { GaleriaProduto } from "./GaleriaProduto";
import { useApiQuery, useBuscaAdiada, comParametros, useInvalidar } from "../ds/useApiQuery";
import {
  Badge, Button, Card, EmptyState, ErrorState, Field, Input,
  LoadingState, Page, PageBody, PageHeader, SearchInput, Stat, StatRow, Table,
  formatarReais,
} from "../ds/primitives";

type Produto = {
  id: string;
  sku: string;
  name: string;
  category_slug: string;
  material: string | null;
  color: string | null;
  finish: string | null;
  shape: string | null;
  thickness_mm: number | null;
  price_cents: number;
  sold_per_unit: number;
  active: number;
  image_key: string | null;
  estoque: number;
  tamanhos: string | null;
};

type Categoria = { slug: string; label: string; produtos: number };

type Resposta = {
  produtos: Produto[];
  resumo: { total: number; ativos: number; semFoto: number; semEstoque: number };
  categorias: Categoria[];
};

const imagemDe = (key: string | null) =>
  key ? `${API_URL}/media/${encodeURIComponent(key)}` : null;

export function CatalogView() {
  const { valor: busca, setValor: setBusca, adiado } = useBuscaAdiada();
  const invalidar = useInvalidar();
  const [categoria, setCategoria] = useState("");
  const [situacao, setSituacao] = useState("");
  const [visao, setVisao] = useState<"tabela" | "grade">("tabela");
  const [aberto, setAberto] = useState<Produto | null>(null);
  const [criando, setCriando] = useState(false);

  const { data: dados, isLoading: carregando, error, refetch } =
    useApiQuery<Resposta>(["catalog", adiado, categoria, situacao], comParametros("/catalog/products", { q: adiado, categoria, situacao }));
  const erro = error ? (error as Error).message : null;
  const carregar = () => { void refetch(); invalidar("catalog"); };

  const resumo = dados?.resumo;

  return (
    <Page>
      <PageHeader
        eyebrow="Produtos"
        title="Catálogo"
        subtitle="O que o agente consulta para montar os cards no WhatsApp."
        actions={
          <>
            <div className="ds-seg">
              <button data-ativo={visao === "tabela"} onClick={() => setVisao("tabela")} type="button" title="Tabela">
                <LayoutList size={15} />
              </button>
              <button data-ativo={visao === "grade"} onClick={() => setVisao("grade")} type="button" title="Grade">
                <Grid2x2 size={15} />
              </button>
            </div>
            <Button icon={<RefreshCw size={15} />} onClick={() => carregar()}>Atualizar</Button>
            <Button icon={<Plus size={15} />} variant="primary" onClick={() => setCriando(true)}>Novo produto</Button>
          </>
        }
      />

      <PageBody>
        <StatRow>
          <Stat icon={<Package size={18} />} label="Produtos" value={resumo?.total ?? "—"} tone="destaque" />
          <Stat icon={<Boxes size={18} />} label="Ativos" value={resumo?.ativos ?? "—"} tone="ok" />
          <Stat icon={<Camera size={18} />} label="Sem foto" value={resumo?.semFoto ?? "—"} tone={resumo?.semFoto ? "aviso" : "neutro"} hint="Não viram card" />
          <Stat icon={<CircleSlash size={18} />} label="Sem estoque" value={resumo?.semEstoque ?? "—"} tone={resumo?.semEstoque ? "aviso" : "neutro"} />
        </StatRow>

        <Card
          title="Produtos"
          subtitle={dados ? `${dados.produtos.length} em exibição` : undefined}
          padded={false}
          actions={
            <>
              <SearchInput value={busca} onChange={setBusca} placeholder="Nome ou SKU..." />
              <select className="ds-select" onChange={(e) => setCategoria(e.target.value)} value={categoria}>
                <option value="">Todas as categorias</option>
                {dados?.categorias.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.label} ({c.produtos})</option>
                ))}
              </select>
              <select className="ds-select" onChange={(e) => setSituacao(e.target.value)} value={situacao}>
                <option value="">Qualquer situação</option>
                <option value="ativo">Só ativos</option>
                <option value="inativo">Só inativos</option>
                <option value="sem_foto">Sem foto</option>
                <option value="sem_estoque">Sem estoque</option>
              </select>
            </>
          }
        >
          {carregando && !dados ? (
            <LoadingState label="Carregando catálogo..." />
          ) : erro ? (
            <ErrorState message={erro} onRetry={() => carregar()} />
          ) : !dados?.produtos.length ? (
            <EmptyState icon={<Search size={24} />} title="Nenhum produto encontrado" description="Ajuste a busca ou os filtros." />
          ) : visao === "tabela" ? (
            <Table>
              <thead>
                <tr>
                  <th className="ds-cell-tight">Foto</th>
                  <th>SKU</th>
                  <th>Produto</th>
                  <th>Categoria</th>
                  <th>Material</th>
                  <th>Cor</th>
                  <th className="ds-cell-right">Preço</th>
                  <th className="ds-cell-right">Estoque</th>
                  <th className="ds-cell-tight">Situação</th>
                  <th className="ds-cell-tight" />
                </tr>
              </thead>
              <tbody>
                {dados.produtos.map((p) => (
                  <tr key={p.id}>
                    <td className="ds-cell-tight">
                      {imagemDe(p.image_key)
                        ? <img alt="" className="ds-thumb" loading="lazy" src={imagemDe(p.image_key)!} />
                        : <span className="ds-thumb ds-thumb-vazio"><Camera size={14} /></span>}
                    </td>
                    <td className="ds-cell-mono">{p.sku}</td>
                    <td className="ds-cell-strong">{p.name}</td>
                    <td>{p.category_slug}</td>
                    <td>{p.material ? <Badge tone="neutro">{p.material}</Badge> : "—"}</td>
                    <td>{p.color ?? "—"}</td>
                    <td className="ds-cell-right ds-cell-strong">{formatarReais(p.price_cents)}</td>
                    <td className="ds-cell-right">{p.estoque > 0 ? p.estoque : <span style={{ color: "var(--warning)" }}>0</span>}</td>
                    <td className="ds-cell-tight">
                      {p.active ? <Badge tone="ok" dot>Ativo</Badge> : <Badge tone="neutro" dot>Inativo</Badge>}
                    </td>
                    <td className="ds-cell-tight">
                      <Button size="sm" variant="ghost" onClick={() => setAberto(p)}>Abrir</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <div className="ds-grid-produtos">
              {dados.produtos.map((p) => (
                <button className="ds-produto" key={p.id} onClick={() => setAberto(p)} type="button">
                  <span className="ds-produto-foto">
                    {imagemDe(p.image_key)
                      ? <img alt={p.name} loading="lazy" src={imagemDe(p.image_key)!} />
                      : <span className="ds-produto-sem-foto"><Camera size={20} />Sem foto</span>}
                    {!p.active ? <em className="ds-produto-inativo">Inativo</em> : null}
                  </span>
                  <span className="ds-produto-copy">
                    <strong>{p.name}</strong>
                    <small>{p.sku}</small>
                    <b>{formatarReais(p.price_cents)}</b>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>
      </PageBody>

      <FichaProduto produto={aberto} onFechar={() => setAberto(null)} onAtualizado={() => carregar()} />

      <NovoProduto
        aberto={criando}
        categorias={dados?.categorias ?? []}
        onFechar={() => setCriando(false)}
        onSalvo={() => { setCriando(false); carregar(); }}
      />
    </Page>
  );
}

/* ================= ficha do produto ================= */

function FichaProduto({
  produto, onFechar, onAtualizado,
}: { produto: Produto | null; onFechar: () => void; onAtualizado: () => void }) {
  const [detalhe, setDetalhe] = useState<any>(null);
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [editTamanhos, setEditTamanhos] = useState<LinhaTamanho[]>([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!produto) { setDetalhe(null); return; }
    setNome(produto.name);
    setPreco(centavosParaCampo(produto.price_cents));
    setAtivo(Boolean(produto.active));
    void apiJson<any>(`/catalog/products/${produto.id}`).then((d) => {
      setDetalhe(d);
      setEditTamanhos((d.tamanhos ?? []).map((t: any) => ({ tamanho: String(t.size), estoque: String(t.stock) })));
    }).catch(() => setDetalhe(null));
  }, [produto]);

  async function salvar() {
    if (!produto) return;
    setSalvando(true);
    try {
      await apiJson(`/catalog/products/${produto.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          nome,
          precoCents: lerCentavos(preco) ?? 0,
          ativo,
        }),
      });
      // estoque vai numa chamada propria: a tabela de tamanhos e substituida inteira
      await apiJson(`/catalog/products/${produto.id}/sizes`, {
        method: "PUT",
        body: JSON.stringify({
          tamanhos: editTamanhos
            .filter((t) => t.tamanho.trim())
            .map((t) => ({ tamanho: t.tamanho.trim(), estoque: Number(t.estoque) || 0 })),
        }),
      });
      onAtualizado();
      onFechar();
    } finally {
      setSalvando(false);
    }
  }

  const tamanhos: Array<{ size: string; stock: number }> = detalhe?.tamanhos ?? [];

  return (
    <ModalCatalogo
      aberto={Boolean(produto)}
      titulo={produto?.name ?? ""}
      subtitulo={produto?.sku}
      onFechar={onFechar}
      rodape={
        <>
          <Button onClick={onFechar}>Fechar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()}>Salvar</Button>
        </>
      }
    >
      {produto ? <GaleriaProduto produtoId={produto.id} onMudou={onAtualizado} /> : null}

      <Field label="Nome"><Input onChange={(e) => setNome(e.target.value)} value={nome} /></Field>
      <Field label="Preço (unidade)" hint={produto?.sold_per_unit ? "Aliança: o par sai pelo dobro." : undefined}>
        <Input inputMode="decimal" onChange={(e) => setPreco(e.target.value)} value={preco} />
      </Field>

      <label className="ds-switch">
        <input checked={ativo} onChange={(e) => setAtivo(e.target.checked)} type="checkbox" />
        <span>
          <strong>Produto ativo</strong>
          <small>Inativo não aparece para o agente nem vira card.</small>
        </span>
      </label>

      <div>
        <span className="ds-field-label" style={{ display: "block", marginBottom: 8 }}>Atributos</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {produto?.material ? <Badge tone="destaque">{produto.material}</Badge> : null}
          {produto?.color ? <Badge>{produto.color}</Badge> : null}
          {produto?.finish ? <Badge>{produto.finish}</Badge> : null}
          {produto?.shape ? <Badge>{produto.shape}</Badge> : null}
          {produto?.thickness_mm ? <Badge>{String(produto.thickness_mm).replace(".", ",")}mm</Badge> : null}
          {!produto?.material && !produto?.color ? <span className="ds-field-hint">Sem atributos cadastrados.</span> : null}
        </div>
      </div>

      <div>
        <span className="ds-field-label" style={{ display: "block", marginBottom: 8 }}>
          Tamanhos e estoque
        </span>
        <TamanhosEditor tamanhos={editTamanhos} onChange={setEditTamanhos} />
      </div>

    </ModalCatalogo>
  );
}

/* ================= novo produto ================= */

type LinhaTamanho = { tamanho: string; estoque: string };

function NovoProduto({
  aberto, categorias, onFechar, onSalvo,
}: {
  aberto: boolean;
  categorias: Categoria[];
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [sku, setSku] = useState("");
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState("");
  const [preco, setPreco] = useState("");
  const [material, setMaterial] = useState("");
  const [cor, setCor] = useState("");
  const [acabamento, setAcabamento] = useState("");
  const [descricao, setDescricao] = useState("");
  const [sinonimos, setSinonimos] = useState("");
  const [tamanhos, setTamanhos] = useState<LinhaTamanho[]>([{ tamanho: "", estoque: "0" }]);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!aberto) {
      setSku(""); setNome(""); setCategoria(""); setPreco("");
      setMaterial(""); setCor(""); setAcabamento(""); setDescricao(""); setSinonimos("");
      setTamanhos([{ tamanho: "", estoque: "0" }]);
      setErros({});
    }
  }, [aberto]);

  const tamanhosValidos = tamanhos.filter((t) => t.tamanho.trim());
  // o agente só consegue oferecer bem o produto com atributo e tamanho
  const prontoParaAgente = Boolean((material || cor) && tamanhosValidos.length);

  async function salvar() {
    setSalvando(true); setErros({});
    try {
      await apiJson("/catalog/products", {
        method: "POST",
        body: JSON.stringify({
          sku, nome, categoria, descricao,
          precoCents: lerCentavos(preco) ?? 0,
          material: material || undefined,
          cor: cor || undefined,
          acabamento: acabamento || undefined,
          sinonimos: sinonimos.split(",").map((s) => s.trim()).filter(Boolean),
          tamanhos: tamanhosValidos.map((t) => ({ tamanho: t.tamanho.trim(), estoque: Number(t.estoque) || 0 })),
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
    <ModalCatalogo
      aberto={aberto}
      titulo="Novo produto"
      subtitulo="A foto entra depois de salvar o produto"
      onFechar={onFechar}
      rodape={
        <>
          <Button onClick={onFechar}>Cancelar</Button>
          <Button variant="primary" loading={salvando} onClick={() => void salvar()}>Cadastrar</Button>
        </>
      }
    >

      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "1fr 1fr" }}>
        <Field label="SKU" required error={erros.sku}>
          <Input onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="E0614001" value={sku} />
        </Field>
        <Field label="Preço (unidade)" required error={erros.precoCents}>
          <Input inputMode="decimal" onChange={(e) => setPreco(e.target.value)} placeholder="549,00" value={preco} />
        </Field>
      </div>

      <Field label="Nome" required error={erros.nome} hint="O agente usa o nome para achar o produto na fala do cliente.">
        <Input onChange={(e) => setNome(e.target.value)} placeholder="Aliança de Tungstênio Abaulada Dourada 6mm" value={nome} />
      </Field>

      <Field label="Categoria" required error={erros.categoria}>
        <select className="ds-select" onChange={(e) => setCategoria(e.target.value)} style={{ width: "100%" }} value={categoria}>
          <option value="">Escolha a categoria</option>
          {categorias.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </select>
      </Field>

      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "1fr 1fr 1fr" }}>
        <Field label="Material" hint="Deixe vazio para deduzir do nome.">
          <select className="ds-select" onChange={(e) => setMaterial(e.target.value)} style={{ width: "100%" }} value={material}>
            <option value="">Deduzir</option>
            <option value="tungstenio">Tungstênio</option>
            <option value="aco">Aço</option>
            <option value="prata">Prata</option>
            <option value="ouro">Ouro</option>
          </select>
        </Field>
        <Field label="Cor">
          <select className="ds-select" onChange={(e) => setCor(e.target.value)} style={{ width: "100%" }} value={cor}>
            <option value="">Deduzir</option>
            <option value="dourada">Dourada</option>
            <option value="prata">Prata</option>
            <option value="preta">Preta</option>
            <option value="azul">Azul</option>
            <option value="rose">Rosê</option>
          </select>
        </Field>
        <Field label="Acabamento">
          <select className="ds-select" onChange={(e) => setAcabamento(e.target.value)} style={{ width: "100%" }} value={acabamento}>
            <option value="">Deduzir</option>
            <option value="polido">Polido</option>
            <option value="escovado">Escovado</option>
            <option value="diamantado">Diamantado</option>
            <option value="abaulado">Abaulado</option>
            <option value="reta">Reta</option>
          </select>
        </Field>
      </div>

      <TamanhosEditor tamanhos={tamanhos} onChange={setTamanhos} />

      <Field label="Outros nomes" hint="Separe por vírgula. Ex: aliança reta, modelo clássico.">
        <Input onChange={(e) => setSinonimos(e.target.value)} placeholder="aliança clássica, modelo liso" value={sinonimos} />
      </Field>

      <Field label="Descrição">
        <Input onChange={(e) => setDescricao(e.target.value)} placeholder="Detalhes do produto" value={descricao} />
      </Field>

      <div className="ds-aviso" data-tone={prontoParaAgente ? "ok" : "aviso"}>
        <strong><Sparkles size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
          {prontoParaAgente ? "O agente vai saber oferecer este produto" : "Faltam dados para o agente"}
        </strong>
        <p>
          {prontoParaAgente
            ? `Com ${tamanhosValidos.length} tamanho(s) e os atributos, ele consegue filtrar por cor, material e preço.`
            : "Sem material/cor ou sem tamanhos, o agente não consegue filtrar nem informar disponibilidade."}
        </p>
      </div>

      {erros.geral ? <div className="ds-aviso" data-tone="erro"><strong>{erros.geral}</strong></div> : null}
    </ModalCatalogo>
  );
}

/* ================= editor de tamanhos ================= */

function TamanhosEditor({
  tamanhos, onChange,
}: { tamanhos: LinhaTamanho[]; onChange: (t: LinhaTamanho[]) => void }) {
  return (
    <div>
      <span className="ds-field-label" style={{ display: "block", marginBottom: 7 }}>
        Tamanhos e estoque
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        {tamanhos.map((t, i) => (
          <div key={i} style={{ display: "grid", gap: 7, gridTemplateColumns: "1fr 110px 36px" }}>
            <Input
              onChange={(e) => onChange(tamanhos.map((x, j) => (j === i ? { ...x, tamanho: e.target.value } : x)))}
              placeholder="Tamanho (ex: 18)"
              value={t.tamanho}
            />
            <Input
              inputMode="numeric"
              onChange={(e) => onChange(tamanhos.map((x, j) => (j === i ? { ...x, estoque: e.target.value } : x)))}
              placeholder="Estoque"
              value={t.estoque}
            />
            <Button
              size="sm"
              variant="ghost"
              icon={<Trash2 size={14} />}
              onClick={() => onChange(tamanhos.length > 1 ? tamanhos.filter((_, j) => j !== i) : [{ tamanho: "", estoque: "0" }])}
              aria-label="Remover tamanho"
            />
          </div>
        ))}
      </div>
      <Button size="sm" icon={<Plus size={14} />} onClick={() => onChange([...tamanhos, { tamanho: "", estoque: "0" }])} style={{ marginTop: 8 }}>
        Adicionar tamanho
      </Button>
    </div>
  );
}


/**
 * Modal no centro da tela.
 *
 * Era uma gaveta na lateral: estreita demais para o que o produto precisa
 * (foto grande, tamanhos, estoque) e empurrava a lista para o lado enquanto
 * se editava. No centro, a foto cabe no tamanho em que será vista.
 */
function ModalCatalogo({ aberto, titulo, subtitulo, rodape, children, onFechar }: {
  aberto: boolean;
  titulo: string;
  subtitulo?: string;
  rodape?: React.ReactNode;
  children: React.ReactNode;
  onFechar: () => void;
}) {
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (evento: KeyboardEvent) => { if (evento.key === "Escape") onFechar(); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aberto, onFechar]);

  if (!aberto) return null;

  return (
    <div className="cat-modal-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <section className="cat-modal" role="dialog" aria-modal="true" aria-label={titulo}>
        <header>
          <div>
            <strong>{titulo}</strong>
            {subtitulo ? <small>{subtitulo}</small> : null}
          </div>
          <button onClick={onFechar} type="button" aria-label="Fechar"><X size={20} /></button>
        </header>
        <div className="cat-modal-corpo">{children}</div>
        {rodape ? <footer className="cat-modal-rodape">{rodape}</footer> : null}
      </section>
    </div>
  );
}
