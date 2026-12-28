import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot, CheckCircle2, Clock, Megaphone, RefreshCw,
  ShieldCheck, TriangleAlert, Users,
} from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Card, EmptyState, Field, Input, Page, PageBody } from "../ds/primitives";

/**
 * Campanhas.
 *
 * A tela abre pelo risco, não pelo botão de enviar: a base tem 2.005
 * contatos parados há mais de 90 dias, importados do sistema antigo, e
 * disparar para eles é como se perde o número.
 *
 * Quem decide a estratégia é o conector do ChatGPT — esta tela mostra o que
 * ele vê, deixa conferir antes de aprovar, e guarda a orientação que vai
 * para o agente que dispara.
 */

type Analise = {
  resumo: string;
  base: {
    total: number;
    falaram_ate_7_dias: number;
    parados_7_a_30_dias: number;
    parados_30_a_90_dias: number;
    parados_mais_de_90_dias: number;
    pediram_para_sair: number;
  };
  agora_pode_enviar: boolean;
  motivo_se_nao_pode: string | null;
  enviadas_nas_ultimas_24h: number;
  teto_por_dia: number;
  intervalo_minimo_dias: number;
};

type Previa = {
  total: number; vao_receber: number; recusados: number;
  por_motivo: { motivo: string; quantos: number }[];
  amostra: { nome: string | null; telefone: string; ultima_interacao: string | null }[];
};

type Campanha = {
  id: string; nome: string; objetivo: string | null; status: string;
  mensagem: string | null; product_sku: string | null; orientacao_agente: string | null;
  total_previsto: number; total_enviado: number; total_pulado: number;
  criada_por: string | null; aprovada_por: string | null; created_at: string;
};

const TOM: Record<string, "neutro" | "ok" | "aviso" | "erro" | "info"> = {
  rascunho: "info", revisao: "aviso", aprovada: "ok",
  rodando: "ok", pausada: "aviso", concluida: "neutro", recusada: "erro",
};

export function CampanhasView() {
  const queryClient = useQueryClient();
  const [filtros, setFiltros] = useState({ paradoHaDias: 30, limite: 100 });
  const [form, setForm] = useState({ nome: "", objetivo: "", mensagem: "", orientacao: "", teto: 30 });
  const [abriuForm, setAbriuForm] = useState(false);

  const analise = useQuery({
    queryKey: ["campanhas-analise"],
    queryFn: () => apiJson<Analise>("/campanhas/analise"),
    staleTime: 60_000,
  });

  const campanhas = useQuery({
    queryKey: ["campanhas"],
    queryFn: () => apiJson<{ campanhas: Campanha[] }>("/campanhas").then((r) => r.campanhas),
    staleTime: 30_000,
  });

  const previa = useMutation({
    mutationFn: () =>
      apiJson<Previa>("/campanhas/previa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ filtros }),
      }),
  });

  const criar = useMutation({
    mutationFn: () =>
      apiJson<{ id: string }>("/campanhas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nome: form.nome, objetivo: form.objetivo, mensagem: form.mensagem,
          orientacao_agente: form.orientacao, teto_por_dia: form.teto, filtros,
        }),
      }),
    onSuccess: () => {
      setAbriuForm(false);
      setForm({ nome: "", objetivo: "", mensagem: "", orientacao: "", teto: 30 });
      void queryClient.invalidateQueries({ queryKey: ["campanhas"] });
    },
  });

  const aprovar = useMutation({
    mutationFn: (id: string) => apiJson(`/campanhas/${encodeURIComponent(id)}/aprovar`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campanhas"] }),
  });

  const a = analise.data;
  const frios = a?.base.parados_mais_de_90_dias ?? 0;
  const proporcaoFria = a?.base.total ? Math.round((frios / a.base.total) * 100) : 0;

  const faixas = useMemo(() => a ? [
    { rotulo: "Falaram em 7 dias", valor: a.base.falaram_ate_7_dias, nota: "conversa rende aqui", tom: "destaque" },
    { rotulo: "Parados 7–30 dias", valor: a.base.parados_7_a_30_dias, nota: "ainda lembram da loja", tom: "" },
    { rotulo: "Parados 30–90 dias", valor: a.base.parados_30_a_90_dias, nota: "exige cuidado", tom: "" },
    { rotulo: "Parados +90 dias", valor: a.base.parados_mais_de_90_dias, nota: "risco de bloqueio", tom: "aviso" },
  ] : [], [a]);

  return (
    <Page>
      <PageBody>
        <header className="camp-hero">
          <div className="camp-hero-texto">
            <span className="camp-hero-eyebrow">Automação</span>
            <h1>Campanhas</h1>
            <p>
              Quem está na hora de receber, quem não está, e por quê. A estratégia vem do
              conector do ChatGPT; aqui você confere e aprova.
            </p>
          </div>
          <div className="camp-hero-acoes">
            <Button icon={<RefreshCw size={15} />} onClick={() => { void analise.refetch(); void campanhas.refetch(); }}>
              Atualizar
            </Button>
            {a ? (
              <Badge dot tone={a.agora_pode_enviar ? "ok" : "aviso"}>
                {a.agora_pode_enviar ? "Dá para enviar agora" : "Fora da hora"}
              </Badge>
            ) : null}
          </div>
          <dl className="camp-hero-numeros">
            {faixas.map((f) => (
              <div className={f.tom || undefined} key={f.rotulo}>
                <dt>{f.rotulo}</dt>
                <dd>{f.valor.toLocaleString("pt-BR")}<small>{f.nota}</small></dd>
              </div>
            ))}
          </dl>
        </header>

        {/* O risco antes de qualquer coisa que envie mensagem. */}
        {a && proporcaoFria >= 50 ? (
          <div className="camp-alerta">
            <TriangleAlert size={18} />
            <div>
              <strong>{frios.toLocaleString("pt-BR")} contatos ({proporcaoFria}%) parados há mais de 90 dias</strong>
              <p>
                São da base importada do sistema antigo. Disparar para eles é o jeito mais rápido
                de o número ser bloqueado: quem nunca conversou com a loja responde “quem é você?”
                ou denuncia como spam. Comece pelos que falaram há pouco.
              </p>
            </div>
          </div>
        ) : null}

        {a ? (
          <p className="camp-regras">
            <ShieldCheck size={15} />
            <span>
              Hoje saíram <b>{a.enviadas_nas_ultimas_24h}</b> de <b>{a.teto_por_dia}</b> ·
              {" "}mesma pessoa só a cada <b>{a.intervalo_minimo_dias} dias</b> ·
              {" "}{a.base.pediram_para_sair > 0
                ? <><b>{a.base.pediram_para_sair}</b> pediram para não receber</>
                : "ninguém pediu para sair"}
              {!a.agora_pode_enviar && a.motivo_se_nao_pode ? <em> · {a.motivo_se_nao_pode}</em> : null}
            </span>
          </p>
        ) : null}

        <Card
          title="Montar público"
          subtitle="Veja quem receberia antes de criar qualquer coisa"
          actions={
            <Button
              icon={<Users size={15} />}
              loading={previa.isPending}
              onClick={() => previa.mutate()}
              variant="primary"
            >
              Ver quem receberia
            </Button>
          }
        >
          <div className="camp-filtros">
            <Field label="Parados há pelo menos" hint="em dias">
              <Input
                type="number" min={0} max={999} value={filtros.paradoHaDias}
                onChange={(e) => setFiltros((f) => ({ ...f, paradoHaDias: Number(e.target.value) }))}
              />
            </Field>
            <Field label="No máximo" hint="pessoas nesta campanha">
              <Input
                type="number" min={1} max={5000} value={filtros.limite}
                onChange={(e) => setFiltros((f) => ({ ...f, limite: Number(e.target.value) }))}
              />
            </Field>
          </div>

          {previa.data ? (
            <div className="camp-previa">
              <div className="camp-previa-conta">
                <b>{previa.data.vao_receber}</b>
                <span>receberiam · {previa.data.recusados} ficam de fora</span>
              </div>

              {previa.data.por_motivo.length ? (
                <ul className="camp-motivos">
                  {previa.data.por_motivo.map((m) => (
                    <li key={m.motivo}><b>{m.quantos}</b> {m.motivo}</li>
                  ))}
                </ul>
              ) : null}

              {previa.data.vao_receber > 0 ? (
                <Button variant="primary" onClick={() => setAbriuForm(true)}>
                  Criar campanha para estes {previa.data.vao_receber}
                </Button>
              ) : (
                <p className="camp-nota">Ninguém pode receber com esses filtros agora.</p>
              )}
            </div>
          ) : null}

          {previa.error ? <p className="camp-nota erro">{previa.error.message}</p> : null}
        </Card>

        {abriuForm ? (
          <Card title="Nova campanha" subtitle="Nasce em rascunho — criar não envia nada">
            <div className="camp-form">
              <Field label="Nome" required>
                <Input
                  placeholder="Ex: Volta do pessoal parado"
                  value={form.nome}
                  onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                />
              </Field>
              <Field label="Objetivo" hint="Uma frase sobre para que serve">
                <Input
                  placeholder="Ex: trazer de volta quem orçou e sumiu"
                  value={form.objetivo}
                  onChange={(e) => setForm((f) => ({ ...f, objetivo: e.target.value }))}
                />
              </Field>
              <Field label="Mensagem" hint="Use {{primeiro_nome}} para o nome de quem recebe" required>
                <textarea
                  className="ds-input"
                  rows={4}
                  placeholder="Oi {{primeiro_nome}}! ..."
                  value={form.mensagem}
                  onChange={(e) => setForm((f) => ({ ...f, mensagem: e.target.value }))}
                />
              </Field>

              {/* O que o agente precisa saber para conduzir a conversa depois
                * que a pessoa responder. Sem isto, a campanha entrega o
                * cliente a um agente que não sabe por que ele foi procurado. */}
              <Field
                label="Orientação ao agente"
                hint="Como conduzir quem responder: tom, o que oferecer, quando passar para uma pessoa"
              >
                <textarea
                  className="ds-input"
                  rows={3}
                  placeholder="Ex: cliente antigo, não assume que lembra da loja. Se perguntar preço, mandar o card. Se falar em parcelamento, chamar atendente."
                  value={form.orientacao}
                  onChange={(e) => setForm((f) => ({ ...f, orientacao: e.target.value }))}
                />
              </Field>

              <Field label="No máximo por dia" hint="quantas mensagens desta campanha saem por dia">
                <Input
                  type="number" min={1} max={200} value={form.teto}
                  onChange={(e) => setForm((f) => ({ ...f, teto: Number(e.target.value) }))}
                />
              </Field>

              <div className="camp-form-acoes">
                <Button onClick={() => setAbriuForm(false)}>Cancelar</Button>
                <Button
                  variant="primary"
                  disabled={!form.nome.trim() || !form.mensagem.trim()}
                  loading={criar.isPending}
                  onClick={() => criar.mutate()}
                >
                  Criar em rascunho
                </Button>
              </div>
              {criar.error ? <p className="camp-nota erro">{criar.error.message}</p> : null}
            </div>
          </Card>
        ) : null}

        <Card
          title="Campanhas"
          subtitle={campanhas.data?.length ? `${campanhas.data.length} no total` : undefined}
        >
          {!campanhas.isLoading && !campanhas.data?.length ? (
            <EmptyState
              icon={<Megaphone size={22} />}
              title="Nenhuma campanha ainda"
              description="Monte um público acima, ou peça ao conector do ChatGPT para analisar a base e propor a primeira."
            />
          ) : null}

          <div className="camp-lista">
            {campanhas.data?.map((c) => (
              <article className="camp-item" key={c.id}>
                <div className="camp-item-topo">
                  <strong>{c.nome}</strong>
                  <Badge tone={TOM[c.status] ?? "neutro"}>{c.status}</Badge>
                </div>
                {c.objetivo ? <p className="camp-item-objetivo">{c.objetivo}</p> : null}
                {c.orientacao_agente ? (
                  <p className="camp-item-orientacao">
                    <Bot size={13} /> {c.orientacao_agente}
                  </p>
                ) : null}
                <dl className="camp-item-numeros">
                  <div><dt>previstos</dt><dd>{c.total_previsto}</dd></div>
                  <div><dt>enviados</dt><dd>{c.total_enviado}</dd></div>
                  <div><dt>fora</dt><dd>{c.total_pulado}</dd></div>
                </dl>
                {c.aprovada_por ? (
                  <small className="camp-item-quem"><CheckCircle2 size={12} /> Aprovada por {c.aprovada_por}</small>
                ) : c.status === "rascunho" ? (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={aprovar.isPending}
                    onClick={() => aprovar.mutate(c.id)}
                  >
                    Aprovar e pôr na fila
                  </Button>
                ) : null}
              </article>
            ))}
          </div>
        </Card>
      </PageBody>
    </Page>
  );
}
