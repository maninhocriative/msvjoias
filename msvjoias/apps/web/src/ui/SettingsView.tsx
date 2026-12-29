/**
 * Configuracoes com abas. A primeira aba e o API Hub.
 *
 * Cada integracao e um card com todos os campos que ela precisa.
 * Campo do tipo secret tem olhinho: fechado mostra mascarado, aberto mostra
 * o valor real (so para master_admin, e o acesso fica na auditoria).
 * "Publicar no servidor" grava os valores como secrets do Worker na Cloudflare.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen, CheckCircle2, Cloud, CreditCard, Eye, EyeOff, KeyRound, Loader2,
  Bug, Mail, MessageSquare, Monitor, Moon, Plug, RefreshCw, Save, ShieldAlert,
  Sparkles, Sun, TriangleAlert, Upload, Webhook, Copy, Check,
} from "lucide-react";
import { apiJson } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useTheme, type ThemePreference } from "../theme/ThemeContext";
import { WhatsAppConnection } from "./WhatsAppConnection";
import { ConectorGPT } from "./ConectorGPT";
import { RenderPainel } from "./RenderPainel";
import { DiagnosticoView } from "./DiagnosticoView";

type Campo = {
  key: string; label: string; type: "secret" | "text" | "url";
  placeholder?: string; help?: string; required: boolean; workerSecret: boolean;
  pattern?: string; preenchido: boolean; hint: string | null; length: number | null;
  updatedAt: string | null;
};

type Card = {
  provider: string; label: string; description: string; group: string;
  docsUrl?: string; testable: boolean; connection?: string; campos: Campo[];
  configurado: boolean; enabled: boolean;
  ultimoTeste: { em: string | null; ok: boolean; mensagem: string | null } | null;
  ultimaPublicacao: { em: string | null; ok: boolean; mensagem: string | null } | null;
};

const GRUPOS: Record<string, string> = {
  infra: "Infraestrutura",
  mensageria: "Mensageria",
  ia: "Inteligência artificial",
  pagamento: "Pagamento",
  email: "E-mail",
};

const ICONES: Record<string, typeof Cloud> = {
  cloudflare: Cloud, supabase: Cloud, whatsapp: MessageSquare,
  openai: Sparkles, anthropic: Sparkles, resend: Mail, asaas: CreditCard,
};

type Aba = "integracoes" | "webhooks" | "documentacao" | "aparencia" | "diagnostico";

export function SettingsView() {
  const [aba, setAba] = useState<Aba>("integracoes");
  const [cards, setCards] = useState<Card[]>([]);
  const [chaveMestraOk, setChaveMestraOk] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const r = await apiJson<{ integracoes: Card[]; chaveMestraConfigurada: boolean }>("/integrations");
      setCards(r.integracoes);
      setChaveMestraOk(r.chaveMestraConfigurada);
    } catch (e) {
      setErroCarga(e instanceof Error ? e.message : "Falha ao carregar integrações");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  const pendentes = cards.filter((c) => !c.configurado).length;

  return (
    <div className="settings-shell">
      <header className="settings-header">
        <div className="settings-title">
          <span className="settings-title-icon"><Plug size={20} /></span>
          <div>
            <h1>Configurações</h1>
            <p>Integrações, webhooks e aparência do sistema</p>
          </div>
        </div>
        <nav className="settings-tabs" role="tablist">
          <Tab id="integracoes" atual={aba} onClick={setAba} icon={Plug} label="API Hub">
            {pendentes > 0 ? <span className="settings-tab-badge">{pendentes}</span> : null}
          </Tab>
          <Tab id="webhooks" atual={aba} onClick={setAba} icon={Webhook} label="Webhooks" />
          <Tab id="documentacao" atual={aba} onClick={setAba} icon={BookOpen} label="Documentação" />
          <Tab id="aparencia" atual={aba} onClick={setAba} icon={Moon} label="Aparência" />
          <Tab id="diagnostico" atual={aba} onClick={setAba} icon={Bug} label="Diagnóstico" />
        </nav>
      </header>

      <div className="settings-body">
        {aba === "integracoes" ? (
          <AbaIntegracoes
            cards={cards} carregando={carregando} erro={erroCarga}
            chaveMestraOk={chaveMestraOk} onRecarregar={carregar}
          />
        ) : aba === "webhooks" ? (
          <AbaWebhooks />
        ) : aba === "diagnostico" ? (
          <DiagnosticoView />
        ) : aba === "documentacao" ? (
          <AbaDocumentacao />
        ) : (
          <AbaAparencia />
        )}
      </div>
    </div>
  );
}

function Tab({ id, atual, onClick, icon: Icon, label, children }: {
  id: Aba; atual: Aba; onClick: (a: Aba) => void;
  icon: typeof Plug; label: string; children?: React.ReactNode;
}) {
  return (
    <button
      type="button" role="tab" aria-selected={atual === id}
      className={atual === id ? "settings-tab active" : "settings-tab"}
      onClick={() => onClick(id)}
    >
      <Icon size={15} />
      <span>{label}</span>
      {children}
    </button>
  );
}

/* ======================= ABA: API HUB ======================= */

function AbaIntegracoes({ cards, carregando, erro, chaveMestraOk, onRecarregar }: {
  cards: Card[]; carregando: boolean; erro: string | null;
  chaveMestraOk: boolean; onRecarregar: () => void;
}) {
  const porGrupo = useMemo(() => {
    const m = new Map<string, Card[]>();
    for (const c of cards) {
      if (!m.has(c.group)) m.set(c.group, []);
      m.get(c.group)!.push(c);
    }
    return m;
  }, [cards]);

  if (carregando) return <div className="hub-empty"><Loader2 className="spin" size={18} /> Carregando integrações...</div>;
  if (erro) return <div className="hub-alert" data-tone="erro"><TriangleAlert size={18} /><div><strong>Não foi possível carregar</strong>{erro}</div></div>;

  return (
    <>
      {!chaveMestraOk ? (
        <div className="hub-alert" data-tone="aviso">
          <ShieldAlert size={18} />
          <div>
            <strong>Chave mestra não configurada</strong>
            Sem a <code>SECRETS_MASTER_KEY</code> no Worker, nenhum segredo pode ser salvo.
            Rode: <code>npx wrangler secret put SECRETS_MASTER_KEY</code>
          </div>
        </div>
      ) : null}

      <div className="hub-alert" data-tone="info">
        <KeyRound size={18} />
        <div>
          <strong>Como funciona</strong>
          Os valores ficam cifrados no banco. "Publicar no servidor" grava cada campo
          como secret do Worker na Cloudflare — é isso que faz o valor passar a valer de verdade na API.
        </div>
      </div>

      {[...porGrupo.entries()].map(([grupo, lista]) => (
        <section className="hub-group" key={grupo}>
          <h2 className="hub-group-title">{GRUPOS[grupo] ?? grupo}</h2>
          <div className="hub-grid">
            {lista.map((card) => (
              <CardIntegracao key={card.provider} card={card} onMudou={onRecarregar} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function CardIntegracao({ card, onMudou }: { card: Card; onMudou: () => void }) {
  const { access } = useAuth();
  const ehMaster = access?.role === "master_admin";
  const Icone = ICONES[card.provider] ?? Plug;

  const [valores, setValores] = useState<Record<string, string>>({});
  const [revelados, setRevelados] = useState<Record<string, boolean>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<null | "salvando" | "publicando" | "testando" | "revelando">(null);
  const [aviso, setAviso] = useState<{ tom: "ok" | "erro"; texto: string } | null>(null);

  const [aberto, setAberto] = useState(false);
  const sujo = Object.keys(valores).length > 0;

  const estado: "ok" | "pendente" | "erro" =
    card.ultimoTeste && !card.ultimoTeste.ok ? "erro" : card.configurado ? "ok" : "pendente";

  async function revelar() {
    if (!ehMaster) return;
    setOcupado("revelando");
    try {
      const r = await apiJson<{ valores: Record<string, string> }>(`/integrations/${card.provider}/reveal`);
      setValores((v) => ({ ...r.valores, ...v }));
      setRevelados(Object.fromEntries(card.campos.map((c) => [c.key, true])));
      setAviso(null);
    } catch (e) {
      setAviso({ tom: "erro", texto: e instanceof Error ? e.message : "Falha ao revelar" });
    } finally {
      setOcupado(null);
    }
  }

  async function salvar() {
    setOcupado("salvando");
    setErros({});
    try {
      await apiJson(`/integrations/${card.provider}`, {
        method: "PUT",
        body: JSON.stringify({ valores }),
      });
      setValores({});
      setRevelados({});
      setAviso({ tom: "ok", texto: "Salvo. Agora publique no servidor para valer na API." });
      onMudou();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha ao salvar";
      try {
        const parsed = JSON.parse(msg.slice(msg.indexOf("{")));
        if (parsed?.erros) setErros(parsed.erros);
      } catch { /* mensagem nao e JSON */ }
      setAviso({ tom: "erro", texto: msg });
    } finally {
      setOcupado(null);
    }
  }

  async function publicar() {
    setOcupado("publicando");
    try {
      const r = await apiJson<{ ok: boolean; mensagem: string }>(`/integrations/${card.provider}/push`, { method: "POST" });
      setAviso({ tom: r.ok ? "ok" : "erro", texto: r.mensagem });
      onMudou();
    } catch (e) {
      setAviso({ tom: "erro", texto: e instanceof Error ? e.message : "Falha ao publicar" });
    } finally {
      setOcupado(null);
    }
  }

  async function testar() {
    setOcupado("testando");
    try {
      const r = await apiJson<{ ok: boolean; mensagem: string }>(`/integrations/${card.provider}/test`, { method: "POST" });
      setAviso({ tom: r.ok ? "ok" : "erro", texto: r.mensagem });
      onMudou();
    } catch (e) {
      setAviso({ tom: "erro", texto: e instanceof Error ? e.message : "Falha ao testar" });
    } finally {
      setOcupado(null);
    }
  }

  /* Quantos campos já têm valor, de todos — não só dos obrigatórios.
   *
   * Contando só os obrigatórios, um card cujos campos são todos opcionais
   * resumia-se em "sem campos", como se não houvesse nada a configurar. */
  const prontos = card.campos.filter((c) => c.preenchido).length;
  const total = card.campos.length;

  /* O card fechado: igual para toda integração, por isso todos têm a mesma
   * altura. Os campos e os painéis grandes (QR do WhatsApp, deploy do Render)
   * vivem no modal, onde há espaço — antes eles esticavam a linha inteira da
   * grade e os cards vizinhos ficavam com um vazio de dezenas de pixels. */
  if (!aberto) {
    return (
      <article
        className="hub-card"
        data-state={estado}
        role="button"
        tabIndex={0}
        onClick={() => setAberto(true)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(true); } }}
      >
        <div className="hub-card-head">
          <span className="hub-card-logo"><Icone size={20} /></span>
          <div className="hub-card-heading">
            <h3>{card.label}</h3>
            <p>{card.description}</p>
          </div>
          <span className="hub-chip" data-tone={estado === "ok" ? "ok" : estado === "erro" ? "erro" : "pendente"}>
            {estado === "ok" ? <CheckCircle2 size={12} /> : <TriangleAlert size={12} />}
            {estado === "ok" ? "Configurado" : estado === "erro" ? "Com erro" : "Pendente"}
          </span>
        </div>

        <div className="hub-card-resumo">
          <span className="hub-resumo-item">
            <KeyRound size={13} />
            {total === 0
              ? "sem campos"
              : `${prontos} de ${total} ${total === 1 ? "campo" : "campos"}`}
          </span>
          {card.ultimoTeste?.em ? (
            <span className="hub-resumo-item" data-tone={card.ultimoTeste.ok ? "ok" : "erro"}>
              {card.ultimoTeste.ok ? <CheckCircle2 size={13} /> : <TriangleAlert size={13} />}
              {card.ultimoTeste.ok ? "teste passou" : "teste falhou"}
            </span>
          ) : null}
          {card.connection ? (
            <span className="hub-resumo-item"><Plug size={13} /> conexão própria</span>
          ) : null}
        </div>

        <footer className="hub-card-abrir">Abrir<span aria-hidden="true">›</span></footer>
      </article>
    );
  }

  return (
    <div className="modal-fundo" onClick={() => setAberto(false)}>
      <div className="modal-caixa hub-modal" data-state={estado} onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <div className="modal-pessoa">
            <span className="hub-card-logo"><Icone size={20} /></span>
            <div>
              <strong>{card.label}</strong>
              <small>{card.description}</small>
            </div>
          </div>
          <div className="hub-modal-topo-acoes">
            <span className="hub-chip" data-tone={estado === "ok" ? "ok" : estado === "erro" ? "erro" : "pendente"}>
              {estado === "ok" ? <CheckCircle2 size={12} /> : <TriangleAlert size={12} />}
              {estado === "ok" ? "Configurado" : estado === "erro" ? "Com erro" : "Pendente"}
            </span>
            <button type="button" className="hub-fechar" aria-label="Fechar" onClick={() => setAberto(false)}>×</button>
          </div>
        </header>

      <div className="modal-corpo">
      <div className="hub-card-fields">
        {card.campos.map((campo) => {
          const editando = valores[campo.key] !== undefined;
          const aberto = Boolean(revelados[campo.key]);
          const ehSecret = campo.type === "secret";
          /* Campo salvo precisa parecer salvo, inclusive os de texto.
           *
           * Antes só os secretos ganhavam máscara; um Service ID gravado
           * aparecia idêntico a um vazio, porque o placeholder tem a cara de
           * um valor. A pessoa salva, recarrega, vê o campo "vazio" e salva
           * de novo sem saber se funcionou. */
          const mascara = campo.preenchido
            ? ehSecret
              ? `${"•".repeat(Math.min(16, Math.max(6, (campo.length ?? 8) - 4)))}${campo.hint ?? ""}`
              : `salvo · termina em ${campo.hint ?? "…"}`
            : "";

          return (
            <div className="hub-field" key={campo.key}>
              <label htmlFor={`${card.provider}-${campo.key}`}>
                {campo.label}
                {campo.required ? <span className="hub-field-required">*</span> : null}
              </label>
              <div className="hub-input-wrap">
                <input
                  id={`${card.provider}-${campo.key}`}
                  type={ehSecret && !aberto && editando ? "password" : "text"}
                  value={editando ? valores[campo.key] : (ehSecret && !aberto ? mascara : valores[campo.key] ?? "")}
                  placeholder={campo.placeholder ?? (campo.preenchido ? "" : "Não configurado")}
                  aria-invalid={Boolean(erros[campo.key])}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setValores((v) => ({ ...v, [campo.key]: e.target.value }))}
                  onFocus={() => {
                    // ao focar num campo mascarado, limpa para o usuario digitar o novo valor
                    if (!editando && ehSecret && !aberto) setValores((v) => ({ ...v, [campo.key]: "" }));
                  }}
                />
                {ehSecret ? (
                  <button
                    type="button"
                    className="hub-eye"
                    title={!ehMaster ? "Apenas o administrador master pode ver" : aberto ? "Ocultar" : "Ver valor"}
                    aria-label={aberto ? `Ocultar ${campo.label}` : `Ver ${campo.label}`}
                    disabled={!ehMaster || ocupado === "revelando"}
                    onClick={() => {
                      if (aberto) {
                        setRevelados((r) => ({ ...r, [campo.key]: false }));
                      } else if (valores[campo.key] !== undefined) {
                        setRevelados((r) => ({ ...r, [campo.key]: true }));
                      } else {
                        void revelar();
                      }
                    }}
                  >
                    {ocupado === "revelando" ? <Loader2 className="spin" size={15} /> : aberto ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                ) : null}
              </div>
              {erros[campo.key] ? (
                <p className="hub-field-error">{erros[campo.key]}</p>
              ) : campo.help ? (
                <p className="hub-field-help">{campo.help}</p>
              ) : null}
            </div>
          );
        })}
      </div>

      {card.connection === "whatsapp-qr" ? <WhatsAppConnection /> : null}
      {card.connection === "oauth-gpt" ? <ConectorGPT /> : null}
      {card.connection === "render" ? <RenderPainel /> : null}
      </div>

      <div className="hub-card-foot">
        <button type="button" className="hub-btn hub-btn-primary" disabled={!sujo || ocupado !== null} onClick={() => void salvar()}>
          {ocupado === "salvando" ? <Loader2 className="spin" size={14} /> : <Save size={14} />}
          Salvar
        </button>
        <button type="button" className="hub-btn hub-btn-ghost" disabled={!card.configurado || ocupado !== null || !ehMaster} onClick={() => void publicar()} title={!ehMaster ? "Apenas o administrador master" : "Grava os segredos no Worker da Cloudflare"}>
          {ocupado === "publicando" ? <Loader2 className="spin" size={14} /> : <Upload size={14} />}
          Publicar no servidor
        </button>
        {card.testable ? (
          <button type="button" className="hub-btn hub-btn-ghost" disabled={!card.configurado || ocupado !== null} onClick={() => void testar()}>
            {ocupado === "testando" ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}
            Testar
          </button>
        ) : null}
        <span className="hub-spacer" />
        {card.docsUrl ? (
          <a className="hub-btn hub-btn-ghost" href={card.docsUrl} target="_blank" rel="noreferrer noopener">
            <BookOpen size={14} /> Docs
          </a>
        ) : null}

        {aviso ? (
          <p className="hub-card-status" data-tone={aviso.tom}>{aviso.texto}</p>
        ) : card.ultimoTeste?.em ? (
          <p className="hub-card-status" data-tone={card.ultimoTeste.ok ? "ok" : "erro"}>
            Último teste: {card.ultimoTeste.mensagem}
          </p>
        ) : null}
      </div>
      </div>
    </div>
  );
}

/* ======================= ABA: WEBHOOKS ======================= */

function AbaWebhooks() {
  const [dados, setDados] = useState<{ webhooks: any[]; endpointsDoSistema: any[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    apiJson<{ webhooks: any[]; endpointsDoSistema: any[] }>("/integrations/webhooks")
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : "Falha ao carregar"));
  }, []);

  if (erro) return <div className="hub-alert" data-tone="erro"><TriangleAlert size={18} /><div>{erro}</div></div>;
  if (!dados) return <div className="hub-empty"><Loader2 className="spin" size={18} /> Carregando...</div>;

  return (
    <>
      <div className="hub-alert" data-tone="info">
        <Webhook size={18} />
        <div>
          <strong>Endpoints que este sistema expõe</strong>
          Copie a URL e cole no painel do provedor. O Verify Token é o que você cadastrou no card da integração.
        </div>
      </div>

      {dados.endpointsDoSistema.map((e) => (
        <div className="hub-endpoint" key={e.url}>
          <h3>{e.label}</h3>
          <p>{e.descricao}</p>
          <CopiarUrl url={e.url} />
          <p style={{ marginTop: 12, marginBottom: 0 }}>Métodos: {e.metodo}</p>
        </div>
      ))}

      <h2 className="hub-group-title" style={{ marginTop: 28 }}>Webhooks cadastrados</h2>
      {dados.webhooks.length === 0 ? (
        <div className="hub-empty">Nenhum webhook cadastrado ainda.</div>
      ) : (
        dados.webhooks.map((w) => (
          <div className="hub-endpoint" key={w.id}>
            <h3>{w.label}</h3>
            <p>{w.provider} · {w.direction}</p>
            <CopiarUrl url={w.url} />
          </div>
        ))
      )}
    </>
  );
}

function CopiarUrl({ url }: { url: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="hub-url">
      <code>{url}</code>
      <button
        type="button" className="hub-btn hub-btn-ghost"
        onClick={() => {
          void navigator.clipboard.writeText(url).then(() => {
            setCopiado(true);
            window.setTimeout(() => setCopiado(false), 1600);
          });
        }}
      >
        {copiado ? <Check size={14} /> : <Copy size={14} />}
        {copiado ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

/* ======================= ABA: DOCUMENTAÇÃO ======================= */

const ROTAS: Array<{ m: "GET" | "POST" | "PUT"; p: string; d: string }> = [
  { m: "GET", p: "/health", d: "Status da API" },
  { m: "GET", p: "/catalog/categories", d: "Categorias com faixa de preço" },
  { m: "GET", p: "/catalog/search?q=", d: "Busca interpretando a fala do cliente" },
  { m: "POST", p: "/catalog/cards", d: "Monta o lote de cards e agenda o envio" },
  { m: "GET", p: "/catalog/batches/:id", d: "Situação do lote em andamento" },
  { m: "POST", p: "/catalog/batches/:id/interrupt", d: "Cliente escreveu durante o envio" },
  { m: "POST", p: "/catalog/batches/:id/cancel", d: "Cancela o envio restante" },
  { m: "GET", p: "/integrations", d: "Cards do API Hub" },
  { m: "PUT", p: "/integrations/:provider", d: "Salva os segredos (cifrados)" },
  { m: "POST", p: "/integrations/:provider/push", d: "Publica os segredos no Worker" },
  { m: "POST", p: "/integrations/:provider/test", d: "Testa a conexão de verdade" },
  { m: "GET", p: "/conversations", d: "Lista de conversas do inbox" },
  { m: "POST", p: "/webhooks/meta", d: "Recebimento de mensagens da Meta" },
];

function AbaDocumentacao() {
  return (
    <div className="hub-doc">
      <section>
        <h2>Como o API Hub funciona</h2>
        <p>
          Cada integração é um card com todos os campos que ela precisa. O valor digitado
          é cifrado em AES-GCM antes de entrar no banco — o texto puro nunca é gravado.
        </p>
        <h3>O caminho de um segredo</h3>
        <ol>
          <li><strong>Salvar</strong> — o valor é cifrado e guardado no D1.</li>
          <li><strong>Publicar no servidor</strong> — grava o campo como secret do Worker na Cloudflare. É este passo que faz a API enxergar o valor.</li>
          <li><strong>Testar</strong> — faz uma chamada real ao provedor e guarda o resultado no card.</li>
        </ol>
        <h3>Quem pode ver</h3>
        <p>
          O olhinho e a publicação são restritos ao <code>master_admin</code>. Toda
          revelação de valor fica registrada na auditoria, com quem viu e quando.
        </p>
      </section>

      <section>
        <h2>Pré-requisito do servidor</h2>
        <p>A chave mestra que cifra tudo vive só no ambiente do Worker:</p>
        <pre><code>npx wrangler secret put SECRETS_MASTER_KEY</code></pre>
        <p>
          Sem ela, salvar e revelar segredos ficam bloqueados. Trocar esta chave
          torna ilegível tudo que já foi cifrado — então troque apenas junto com um recadastro.
        </p>
      </section>

      <section>
        <h2>Rotas da API</h2>
        {ROTAS.map((r) => (
          <div className="hub-route" key={`${r.m}${r.p}`}>
            <span className="hub-method" data-m={r.m}>{r.m}</span>
            <code>{r.p}</code>
            <span>{r.d}</span>
          </div>
        ))}
      </section>

      <section>
        <h2>Autenticação</h2>
        <p>Todas as rotas, exceto <code>/health</code>, <code>/webhooks/meta</code> e a leitura de mídia, exigem um token do Supabase:</p>
        <pre><code>{`curl -H "Authorization: Bearer <token>" \\
  https://msvjoias-api.workers.dev/catalog/categories`}</code></pre>
      </section>
    </div>
  );
}

/* ======================= ABA: APARÊNCIA ======================= */

function AbaAparencia() {
  const { preference, setPreference, theme } = useTheme();
  const opcoes: Array<{ id: ThemePreference; label: string; icon: typeof Sun }> = [
    { id: "light", label: "Claro", icon: Sun },
    { id: "dark", label: "Escuro", icon: Moon },
    { id: "system", label: "Sistema", icon: Monitor },
  ];

  return (
    <div className="hub-doc">
      <section>
        <h2>Tema do sistema</h2>
        <p>Vale para todas as telas. "Sistema" acompanha a preferência do seu computador.</p>
        <div className="theme-switch" role="group" aria-label="Tema">
          {opcoes.map((o) => (
            <button
              key={o.id} type="button"
              aria-pressed={preference === o.id}
              onClick={() => setPreference(o.id)}
            >
              <o.icon size={14} />
              {o.label}
            </button>
          ))}
        </div>
        <p style={{ marginTop: 14, marginBottom: 0 }}>
          Em uso agora: <code>{theme === "dark" ? "escuro" : "claro"}</code>
          {preference === "system" ? " (seguindo o sistema)" : null}
        </p>
      </section>
    </div>
  );
}
