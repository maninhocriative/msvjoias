import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2, CircleAlert, Clock, LoaderCircle, Megaphone,
  ShieldCheck, TriangleAlert, Users,
} from "lucide-react";
import { apiJson } from "../api/client";

/**
 * Campanhas.
 *
 * A tela começa pelo risco, não pelo botão de criar. A base da loja tem
 * 2.005 contatos parados há mais de 90 dias, importados do sistema antigo —
 * disparar para eles é o jeito mais rápido de perder o número. Então o
 * primeiro que se vê aqui é quem está quente, quem está frio e se agora é
 * hora de enviar.
 *
 * E toda campanha mostra quem NÃO vai receber, com o motivo. "Mandei para
 * 2.000 e só 300 saíram" sem explicação é o que faz alguém desligar as
 * travas por achar que estão quebradas.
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
  total: number;
  vao_receber: number;
  recusados: number;
  por_motivo: { motivo: string; quantos: number }[];
  amostra: { nome: string | null; telefone: string; ultima_interacao: string | null }[];
};

type Campanha = {
  id: string; nome: string; objetivo: string | null; status: string;
  mensagem: string | null; product_sku: string | null;
  total_previsto: number; total_enviado: number; total_pulado: number;
  criada_por: string | null; aprovada_por: string | null; created_at: string;
};

const TOM: Record<string, string> = {
  rascunho: "neutro", revisao: "atencao", aprovada: "ok",
  rodando: "ok", pausada: "atencao", concluida: "neutro", recusada: "erro",
};

export function CampanhasView() {
  const queryClient = useQueryClient();
  const [filtros, setFiltros] = useState({ parado_ha_dias: 30, limite: 100 });
  const [form, setForm] = useState({ nome: "", objetivo: "", mensagem: "", teto_por_dia: 30 });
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
        body: JSON.stringify({
          filtros: { paradoHaDias: filtros.parado_ha_dias, limite: filtros.limite },
        }),
      }),
  });

  const criar = useMutation({
    mutationFn: () =>
      apiJson<{ id: string; vao_receber: number }>("/campanhas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nome: form.nome, objetivo: form.objetivo, mensagem: form.mensagem,
          teto_por_dia: form.teto_por_dia,
          filtros: { paradoHaDias: filtros.parado_ha_dias, limite: filtros.limite },
        }),
      }),
    onSuccess: () => {
      setAbriuForm(false);
      setForm({ nome: "", objetivo: "", mensagem: "", teto_por_dia: 30 });
      void queryClient.invalidateQueries({ queryKey: ["campanhas"] });
    },
  });

  const aprovar = useMutation({
    mutationFn: (id: string) => apiJson(`/campanhas/${encodeURIComponent(id)}/aprovar`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campanhas"] }),
  });

  const a = analise.data;
  const frias = a?.base.parados_mais_de_90_dias ?? 0;
  const proporcaoFria = a?.base.total ? Math.round((frias / a.base.total) * 100) : 0;

  const faixas = useMemo(() => a ? [
    { rotulo: "Falaram em 7 dias", valor: a.base.falaram_ate_7_dias, tom: "quente" },
    { rotulo: "Parados 7–30 dias", valor: a.base.parados_7_a_30_dias, tom: "morno" },
    { rotulo: "Parados 30–90 dias", valor: a.base.parados_30_a_90_dias, tom: "frio" },
    { rotulo: "Parados +90 dias", valor: a.base.parados_mais_de_90_dias, tom: "gelado" },
  ] : [], [a]);

  return (
    <div className="camp-tela">
      <header className="camp-hero">
        <div className="camp-hero-icone"><Megaphone size={20} /></div>
        <div>
          <h2>Campanhas</h2>
          <p>Quem está na hora de receber, quem não está, e por quê.</p>
        </div>
        {a ? (
          <span className={`camp-janela ${a.agora_pode_enviar ? "ok" : "fechada"}`}>
            <Clock size={14} />
            {a.agora_pode_enviar ? "Dá para enviar agora" : "Fora da hora de enviar"}
          </span>
        ) : null}
      </header>

      {analise.isLoading ? (
        <p className="camp-vazio"><LoaderCircle className="spin" size={16} /> Lendo a base...</p>
      ) : null}

      {a ? (
        <>
          {/* O risco vem antes do botão de criar, de propósito. */}
          {proporcaoFria >= 50 ? (
            <div className="camp-alerta">
              <TriangleAlert size={18} />
              <div>
                <strong>{frias} contatos ({proporcaoFria}%) estão parados há mais de 90 dias.</strong>
                <p>
                  São da base importada do sistema antigo. Disparar para eles é o jeito mais
                  rápido de o número ser bloqueado: quem nunca conversou com a loja responde
                  "quem é você?" ou denuncia como spam. Comece pelos que falaram há pouco.
                </p>
              </div>
            </div>
          ) : null}

          <section className="camp-faixas">
            {faixas.map((f) => (
              <div className={`camp-faixa tom-${f.tom}`} key={f.rotulo}>
                <b>{f.valor.toLocaleString("pt-BR")}</b>
                <span>{f.rotulo}</span>
              </div>
            ))}
          </section>

          <section className="camp-regras">
            <ShieldCheck size={15} />
            <span>
              Hoje saíram <b>{a.enviadas_nas_ultimas_24h}</b> de <b>{a.teto_por_dia}</b> ·
              mesma pessoa só a cada <b>{a.intervalo_minimo_dias} dias</b> ·
              {a.base.pediram_para_sair > 0 ? <> <b>{a.base.pediram_para_sair}</b> pediram para não receber</> : " ninguém pediu para sair"}
            </span>
            {!a.agora_pode_enviar && a.motivo_se_nao_pode ? (
              <em className="camp-motivo">{a.motivo_se_nao_pode}</em>
            ) : null}
          </section>
        </>
      ) : null}

      <section className="camp-montar">
        <h3><Users size={16} /> Montar público</h3>
        <div className="camp-filtros">
          <label>
            Parados há pelo menos
            <input
              type="number" min={0} max={999}
              value={filtros.parado_ha_dias}
              onChange={(e) => setFiltros((f) => ({ ...f, parado_ha_dias: Number(e.target.value) }))}
            />
            dias
          </label>
          <label>
            No máximo
            <input
              type="number" min={1} max={5000}
              value={filtros.limite}
              onChange={(e) => setFiltros((f) => ({ ...f, limite: Number(e.target.value) }))}
            />
            pessoas
          </label>
          <button onClick={() => previa.mutate()} disabled={previa.isPending} type="button">
            {previa.isPending ? <LoaderCircle className="spin" size={15} /> : null}
            Ver quem receberia
          </button>
        </div>

        {previa.data ? (
          <div className="camp-previa">
            <div className="camp-previa-conta">
              <b>{previa.data.vao_receber}</b> receberiam ·
              <span> {previa.data.recusados} ficam de fora</span>
            </div>
            {previa.data.por_motivo.length ? (
              <ul className="camp-motivos">
                {previa.data.por_motivo.map((m) => (
                  <li key={m.motivo}><b>{m.quantos}</b> {m.motivo}</li>
                ))}
              </ul>
            ) : null}
            {previa.data.vao_receber > 0 ? (
              <button className="camp-criar" onClick={() => setAbriuForm(true)} type="button">
                Criar campanha para estes {previa.data.vao_receber}
              </button>
            ) : (
              <p className="camp-vazio">Ninguém pode receber com esses filtros agora.</p>
            )}
          </div>
        ) : null}

        {previa.error ? (
          <p className="camp-vazio erro"><CircleAlert size={14} /> {previa.error.message}</p>
        ) : null}
      </section>

      {abriuForm ? (
        <section className="camp-form">
          <h3>Nova campanha</h3>
          <input
            placeholder="Nome (ex: Volta do pessoal parado)"
            value={form.nome}
            onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
          />
          <input
            placeholder="Objetivo em uma frase (opcional)"
            value={form.objetivo}
            onChange={(e) => setForm((f) => ({ ...f, objetivo: e.target.value }))}
          />
          <textarea
            placeholder="Mensagem. Use {{primeiro_nome}} para o nome de quem recebe."
            rows={4}
            value={form.mensagem}
            onChange={(e) => setForm((f) => ({ ...f, mensagem: e.target.value }))}
          />
          <label className="camp-teto">
            No máximo
            <input
              type="number" min={1} max={200}
              value={form.teto_por_dia}
              onChange={(e) => setForm((f) => ({ ...f, teto_por_dia: Number(e.target.value) }))}
            />
            por dia
          </label>
          <div className="camp-form-acoes">
            <button onClick={() => setAbriuForm(false)} type="button">Cancelar</button>
            <button
              className="primario"
              disabled={!form.nome.trim() || !form.mensagem.trim() || criar.isPending}
              onClick={() => criar.mutate()}
              type="button"
            >
              {criar.isPending ? <LoaderCircle className="spin" size={15} /> : null}
              Criar em rascunho
            </button>
          </div>
          <p className="camp-nota">
            Criar não envia. A campanha nasce em rascunho e precisa de aprovação.
          </p>
          {criar.error ? <p className="camp-vazio erro"><CircleAlert size={14} /> {criar.error.message}</p> : null}
        </section>
      ) : null}

      <section className="camp-lista">
        <h3>Campanhas</h3>
        {campanhas.isLoading ? <p className="camp-vazio"><LoaderCircle className="spin" size={15} /> Carregando...</p> : null}
        {!campanhas.isLoading && !campanhas.data?.length ? (
          <p className="camp-vazio">Nenhuma campanha ainda.</p>
        ) : null}
        {campanhas.data?.map((c) => (
          <article className="camp-item" key={c.id}>
            <div className="camp-item-topo">
              <strong>{c.nome}</strong>
              <span className={`camp-chip tom-${TOM[c.status] ?? "neutro"}`}>{c.status}</span>
            </div>
            {c.objetivo ? <p className="camp-item-objetivo">{c.objetivo}</p> : null}
            <div className="camp-item-numeros">
              <span><b>{c.total_previsto}</b> previstos</span>
              <span><b>{c.total_enviado}</b> enviados</span>
              <span><b>{c.total_pulado}</b> fora</span>
            </div>
            {c.aprovada_por ? (
              <small className="camp-item-quem"><CheckCircle2 size={12} /> Aprovada por {c.aprovada_por}</small>
            ) : c.status === "rascunho" ? (
              <button
                className="camp-aprovar"
                disabled={aprovar.isPending}
                onClick={() => aprovar.mutate(c.id)}
                type="button"
              >
                Aprovar e pôr na fila
              </button>
            ) : null}
          </article>
        ))}
      </section>
    </div>
  );
}
