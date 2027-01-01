import { MemoriasDoAgente } from "./MemoriasDoAgente";
import { CerebroDoAgente } from "./CerebroDoAgente";
import { MemoriaDaAgente } from "./MemoriaDaAgente";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Camera, MessageSquare, Plus, Power, RefreshCw, Trash2 , BookOpen } from "lucide-react";
import { API_URL, apiJson } from "../api/client";
import { Badge, Button, Card, EmptyState, Field, Input, Page, PageBody } from "../ds/primitives";

/**
 * Agentes de IA, em cards com foto.
 *
 * Rodam na Cloudflare e leem o que entra de agora em diante — o histórico
 * antigo fica no Supabase, para consulta em campanha.
 *
 * Todo agente nasce DESLIGADO. Criar e ligar são dois gestos: quem cria
 * está escrevendo as instruções, quem liga está decidindo que ele pode
 * falar com cliente sozinho.
 */

type Agente = {
  id: string; nome: string; papel: string | null; foto: string | null;
  modelo: string; instrucoes: string | null; ativo: boolean; memorias?: number;
  limite_conversas: number; conversas_agora: number; atende_cliente?: boolean;
  criado_por: string | null;
};

const MODELOS = [
  { id: "gpt-4.1-mini", nome: "GPT-4.1 mini", nota: "rápido e barato, bom para atendimento" },
  { id: "gpt-4.1", nome: "GPT-4.1", nota: "mais caro, para conversa difícil" },
  { id: "claude-sonnet-5-6", nome: "Claude Sonnet 5.6", nota: "bom em seguir instrução longa" },
  { id: "claude-haiku-5-5", nome: "Claude Haiku 5.5", nota: "o mais rápido" },
];

export function AgentesView() {
  const queryClient = useQueryClient();
  const [abriuForm, setAbriuForm] = useState(false);
  const [vendoMemorias, setVendoMemorias] = useState<{ id: string; nome: string } | null>(null);
  /* A memória aberta por inteiro, com as gavetas. O `vendoMemorias` antigo
   * abria só a lista crua; este abre a tela de verdade. */
  const [abrindoMemoria, setAbrindoMemoria] = useState<{ id: string; nome: string } | null>(null);
  const [form, setForm] = useState({ nome: "", papel: "", modelo: "gpt-4.1-mini", instrucoes: "" });
  const [fotoKey, setFotoKey] = useState<string | null>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);

  const lista = useQuery({
    queryKey: ["agentes"],
    queryFn: () => apiJson<{ agentes: Agente[] }>("/agentes").then((r) => r.agentes),
    staleTime: 30_000,
  });

  const criar = useMutation({
    mutationFn: () =>
      apiJson<{ agente: Agente }>("/agentes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, foto_key: fotoKey }),
      }),
    onSuccess: () => {
      setAbriuForm(false);
      setForm({ nome: "", papel: "", modelo: "gpt-4.1-mini", instrucoes: "" });
      setFotoKey(null);
      void queryClient.invalidateQueries({ queryKey: ["agentes"] });
    },
  });

  const alternar = useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) =>
      apiJson(`/agentes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ativo }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agentes"] }),
  });

  const apagar = useMutation({
    mutationFn: (id: string) => apiJson(`/agentes/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agentes"] }),
  });

  /** Sobe a foto para o R2 e guarda a chave — a URL nasce na hora de mostrar. */
  async function enviarFoto(arquivo: File) {
    setEnviandoFoto(true);
    try {
      const corpo = new FormData();
      corpo.append("file", arquivo);
      const r = await fetch(`${API_URL}/media/upload`, {
        method: "POST",
        body: corpo,
        headers: await (async () => {
          const { supabase } = await import("../auth/supabase");
          const { data } = await supabase.auth.getSession();
          return { authorization: `Bearer ${data.session?.access_token ?? ""}` };
        })(),
      });
      const j = await r.json();
      if (j?.key) setFotoKey(j.key);
    } finally {
      setEnviandoFoto(false);
    }
  }

  const agentes = lista.data ?? [];
  const ativos = agentes.filter((a) => a.ativo).length;

  return (
    <Page>
      <PageBody>
        <header className="camp-hero">
          <div className="camp-hero-texto">
            <span className="camp-hero-eyebrow">Automação</span>
            <h1>Agentes de IA</h1>
            <p>
              Quem o ChatGPT veste para falar com o cliente. Pelo conector, ele lê a persona e
              as memórias daqui antes de escrever — é isso que impede a IA de inventar preço,
              prazo e desconto que a loja não pratica.
            </p>
          </div>
          <div className="camp-hero-acoes">
            <Button icon={<RefreshCw size={15} />} onClick={() => void lista.refetch()}>Atualizar</Button>
            <Button icon={<Plus size={15} />} variant="primary" onClick={() => setAbriuForm(true)}>
              Novo agente
            </Button>
          </div>
          <dl className="camp-hero-numeros">
            <div className={ativos ? "destaque" : undefined}>
              <dt>Ligados</dt>
              {/* "atendendo agora" era mentira: sem chave de IA ninguém atende
                * sozinho. O que o ligado significa hoje é que o conector pode
                * vestir este agente. */}
              <dd>{ativos}<small>o conector pode vestir</small></dd>
            </div>
            <div>
              <dt>Cadastrados</dt>
              <dd>{agentes.length}<small>no total</small></dd>
            </div>
            <div>
              <dt>Conversas com IA</dt>
              <dd>{agentes.reduce((s, a) => s + a.conversas_agora, 0)}<small>neste momento</small></dd>
            </div>
          </dl>
        </header>

        {abriuForm ? (
          <Card title="Novo agente" subtitle="Nasce desligado — você liga quando estiver pronto">
            <div className="camp-form">
              <div className="agente-foto-campo">
                <button
                  className="agente-foto-botao"
                  onClick={() => inputFoto.current?.click()}
                  type="button"
                  disabled={enviandoFoto}
                >
                  {fotoKey ? (
                    <img alt="" src={`${API_URL}/media/${fotoKey.split("/").map(encodeURIComponent).join("/")}`} />
                  ) : (
                    <><Camera size={20} /><span>{enviandoFoto ? "Enviando..." : "Foto"}</span></>
                  )}
                </button>
                <input
                  accept="image/*"
                  hidden
                  ref={inputFoto}
                  type="file"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void enviarFoto(f); }}
                />
                <small>A foto aparece no card e no chat, no lugar do avatar genérico.</small>
              </div>

              <Field label="Nome" required hint="É assim que ele se apresenta ao cliente">
                <Input
                  placeholder="Ex: Marina"
                  value={form.nome}
                  onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                />
              </Field>

              <Field label="Papel" hint="O que ele faz, em uma frase">
                <Input
                  placeholder="Ex: primeiro atendimento e dúvida de catálogo"
                  value={form.papel}
                  onChange={(e) => setForm((f) => ({ ...f, papel: e.target.value }))}
                />
              </Field>

              {/* Texto livre, não lista fechada: modelo novo sai toda
                * semana, e uma lista fixa viraria a razão de não poder usar
                * o que acabou de sair. O provedor sai do nome — nomes que
                * começam com "claude" vão para a Anthropic, o resto para a
                * OpenAI. */}
              <Field
                label="Modelo"
                hint="O nome exato do modelo. Começando com 'claude' usa a Anthropic; o resto, a OpenAI."
              >
                <Input
                  list="modelos-sugeridos"
                  placeholder="gpt-4.1-mini"
                  value={form.modelo}
                  onChange={(e) => setForm((f) => ({ ...f, modelo: e.target.value }))}
                />
              </Field>
              <datalist id="modelos-sugeridos">
                {MODELOS.map((m) => <option key={m.id} value={m.id}>{m.nota}</option>)}
              </datalist>

              <Field
                label="Instruções"
                hint="Como ele fala, o que pode oferecer, e quando chamar uma pessoa"
              >
                <textarea
                  className="ds-input"
                  rows={6}
                  placeholder="Ex: Você atende a MSV Joias, em Manaus. Fale como vendedora de loja..."
                  value={form.instrucoes}
                  onChange={(e) => setForm((f) => ({ ...f, instrucoes: e.target.value }))}
                />
              </Field>

              <div className="camp-form-acoes">
                <Button onClick={() => setAbriuForm(false)}>Cancelar</Button>
                <Button
                  variant="primary"
                  disabled={!form.nome.trim()}
                  loading={criar.isPending}
                  onClick={() => criar.mutate()}
                >
                  Criar desligado
                </Button>
              </div>
              {criar.error ? <p className="camp-nota erro">{criar.error.message}</p> : null}
            </div>
          </Card>
        ) : null}

        {!lista.isLoading && !agentes.length && !abriuForm ? (
          <Card>
            <EmptyState
              icon={<Bot size={22} />}
              title="Nenhum agente ainda"
              description="Os agentes antigos foram apagados. Crie o primeiro quando as instruções estiverem prontas."
              action={<Button icon={<Plus size={15} />} variant="primary" onClick={() => setAbriuForm(true)}>Novo agente</Button>}
            />
          </Card>
        ) : null}

        {abrindoMemoria ? (
          <MemoriaDaAgente
            agenteId={abrindoMemoria.id}
            nome={abrindoMemoria.nome}
            onFechar={() => setAbrindoMemoria(null)}
          />
        ) : null}

        <div className="agentes-grade">
          {agentes.map((a) => (
            <article className={a.ativo ? "agente-card ligado" : "agente-card"} key={a.id}>
              <div className="agente-card-topo">
                <span className="agente-avatar">
                  {a.foto ? <img alt={a.nome} src={a.foto} /> : <Bot size={22} />}
                </span>
                <div className="agente-card-nome">
                  <strong>{a.nome}</strong>
                  {a.papel ? <small>{a.papel}</small> : null}
                </div>
                <Badge tone={a.ativo ? "ok" : "neutro"} dot={a.ativo}>
                  {a.ativo ? "ligado" : "desligado"}
                </Badge>
              </div>

              <dl className="agente-card-dados">
                {/* O modelo só vale se um dia houver chave de IA. Hoje quem
                  * escreve é o ChatGPT pelo conector, então não é o número
                  * que explica o agente. */}
                <div><dt>Memórias</dt><dd>{a.memorias ?? 0}</dd></div>
                <div>
                  <dt><MessageSquare size={11} /> Conversas</dt>
                  <dd>{a.conversas_agora}</dd>
                </div>
              </dl>

              <div className="agente-card-miolo">
                {a.instrucoes ? <p className="agente-card-instrucoes">{a.instrucoes}</p> : (
                  <p className="agente-card-instrucoes vazio">
                    Sem instruções. Ligar assim faz ele atender sem saber o que dizer.
                  </p>
                )}

                {/* O cérebro só faz sentido para quem não atende cliente. O
                  * componente pergunta ao servidor e conta o motivo quando
                  * não dá -- esconder o botão sem explicação faz a pessoa
                  * procurar onde não tem. */}
                <CerebroDoAgente agenteId={a.id} nome={a.nome} />
              </div>

              <div className="agente-card-acoes">
                {/* Primeiro botão de propósito: antes de ligar, alguém precisa
                  * ter ensinado o que ela pode prometer. */}
                <Button
                  size="sm"
                  icon={<BookOpen size={14} />}
                  onClick={() => setAbrindoMemoria({ id: a.id, nome: a.nome })}
                >
                  O que ela sabe
                </Button>
                <Button
                  size="sm"
                  icon={<Power size={14} />}
                  variant={a.ativo ? "secondary" : "primary"}
                  loading={alternar.isPending && alternar.variables?.id === a.id}
                  onClick={() => alternar.mutate({ id: a.id, ativo: !a.ativo })}
                >
                  {a.ativo ? "Desligar" : "Ligar"}
                </Button>
                {!a.ativo ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={14} />}
                    loading={apagar.isPending && apagar.variables === a.id}
                    onClick={() => apagar.mutate(a.id)}
                  >
                    Apagar
                  </Button>
                ) : null}
              </div>
            </article>
          ))}
        </div>

        {alternar.error ? <p className="camp-nota erro">{alternar.error.message}</p> : null}
        {apagar.error ? <p className="camp-nota erro">{apagar.error.message}</p> : null}
        {vendoMemorias ? (
          <MemoriasDoAgente
            agenteId={vendoMemorias.id}
            agenteNome={vendoMemorias.nome}
            onFechar={() => { setVendoMemorias(null); void lista.refetch(); }}
          />
        ) : null}
      </PageBody>
    </Page>
  );
}
