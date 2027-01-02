import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Check, Clock, ShieldCheck, X } from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Card, EmptyState, Page, PageBody, PageHeader } from "../ds/primitives";

/**
 * A fila de aprovações: o que ela preparou e espera o seu "sim".
 *
 * A regra central das duas agentes é *ela prepara, ele confirma*. A prévia
 * já existia e o "sim" já funcionava — pelo WhatsApp. Faltava a tela.
 *
 * Duas coisas que esta tela faz de propósito:
 *
 * 1. **Mostra as VENCIDAS.** No WhatsApp elas somem; aqui ele vê o que
 *    deixou passar. É assim que se descobre que a agente está preparando
 *    coisa que ninguém quer.
 * 2. **A prévia aparece inteira, palavra por palavra.** Resumir o que vai
 *    ser feito é o jeito mais fácil de ele aprovar outra coisa.
 */

type Linha = {
  id: string; agente: string; acao: string; titulo: string; previa: string;
  dados: Record<string, unknown>; situacao: string; criada: string;
  vencida: boolean; resultado: string | null;
};

type Dados = { linhas: Linha[]; esperando: number; vencidas: number; validadeMin: number };

const COR: Record<string, "ok" | "erro" | "aviso" | "neutro" | "destaque"> = {
  esperando: "destaque",
  confirmada: "ok",
  recusada: "neutro",
  feita: "ok",
  falhou: "erro",
};

function quandoFoi(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h}h`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

export function AprovacoesView() {
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["aprovacoes"],
    queryFn: () => apiJson<Dados>("/aprovacoes"),
    /* Vale a pena olhar sozinho: uma prévia que chega enquanto ele está na
     * tela e só aparece depois de um F5 é uma prévia que vence à toa. */
    refetchInterval: 20_000,
    retry: 1,
  });

  const decidir = useMutation({
    mutationFn: ({ id, decisao }: { id: string; decisao: "confirmar" | "recusar" }) =>
      apiJson<{ ok: true }>(`/aprovacoes/${id}`, {
        method: "POST",
        body: JSON.stringify({ decisao }),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["aprovacoes"] }),
  });

  const d = q.data;
  const esperando = (d?.linhas ?? []).filter((l) => l.situacao === "esperando" && !l.vencida);
  const vencidas = (d?.linhas ?? []).filter((l) => l.vencida);
  const decididas = (d?.linhas ?? []).filter((l) => l.situacao !== "esperando");

  function Cartao({ l, acoes }: { l: Linha; acoes?: boolean }) {
    return (
      <article className={l.vencida ? "apr-card vencida" : "apr-card"}>
        <header>
          <div>
            <strong>{l.titulo}</strong>
            <small>
              {l.agente} · {quandoFoi(l.criada)}
            </small>
          </div>
          <Badge tone={l.vencida ? "aviso" : COR[l.situacao] ?? "neutro"}>
            {l.vencida ? "venceu" : l.situacao}
          </Badge>
        </header>

        {/* A prévia INTEIRA, palavra por palavra. Resumir o que vai ser
            feito é o jeito mais fácil de ele aprovar outra coisa. */}
        <pre className="apr-previa">{l.previa}</pre>

        {l.resultado ? <p className="apr-resultado">{l.resultado}</p> : null}

        {l.vencida ? (
          <p className="apr-aviso">
            <AlarmClock size={13} />
            Passou de {d?.validadeMin ?? 60} minutos. Não dá para confirmar: os dados
            podem ter mudado desde que ela escreveu isto. Peça para ela refazer.
          </p>
        ) : null}

        {acoes && !l.vencida ? (
          <div className="apr-botoes">
            <Button
              variant="primary"
              icon={<Check size={14} />}
              loading={decidir.isPending && decidir.variables?.id === l.id}
              onClick={() => decidir.mutate({ id: l.id, decisao: "confirmar" })}
            >
              Pode fazer
            </Button>
            <Button
              icon={<X size={14} />}
              onClick={() => decidir.mutate({ id: l.id, decisao: "recusar" })}
            >
              Não
            </Button>
          </div>
        ) : null}

        {l.vencida ? (
          <div className="apr-botoes">
            <Button icon={<X size={14} />} onClick={() => decidir.mutate({ id: l.id, decisao: "recusar" })}>
              Descartar
            </Button>
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <Page>
      {/* A etiqueta em cima é o que faz esta tela pertencer ao mesmo
        * sistema das outras. Automações e Campanhas usam "Automação". */}
      <PageHeader
        eyebrow="Automação"
        title="Esperando você"
        subtitle="O que as agentes prepararam e não sai sem o seu sim."
      />
      <PageBody>
        {q.isLoading ? (
          <div className="apr-esqueleto">
            {[0, 1, 2].map((i) => <div key={i} className="apr-falso" />)}
          </div>
        ) : q.isError ? (
          <div className="apr-vazio">
            <p>Não deu para abrir a fila.</p>
            <Button variant="secondary" onClick={() => q.refetch()}>Tentar de novo</Button>
          </div>
        ) : (
          <>
            {esperando.length === 0 && vencidas.length === 0 ? (
              /* O MESMO VAZIO DAS OUTRAS TELAS.
                *
                * Eu tinha escrito um proprio (`apr-limpo`), e ele ficava solto
                * no fundo enquanto Pedidos e Vendas mostram o deles dentro de
                * um cartao. Mesma falha do cabecalho: inventar em vez de usar o
                * que ja existe e o que faz as telas deixarem de combinar. */
              /* Dentro de um cartao, como em Pedidos e Vendas. Solto no
               * fundo ele flutuava no meio do nada. */
              <Card title="A fila" subtitle="0 esperando">
                <EmptyState
                  icon={<ShieldCheck size={24} />}
                  title="Nada esperando"
                  description="Quando uma agente quiser fazer algo que mexe com alguém de fora, ela escreve a prévia aqui e para. Nada sai sozinho."
                />
              </Card>
            ) : null}

            {esperando.length ? (
              <section className="apr-bloco">
                <header>
                  <h3><Clock size={15} /> Esperando o seu sim ({esperando.length})</h3>
                </header>
                {esperando.map((l) => <Cartao key={l.id} l={l} acoes />)}
              </section>
            ) : null}

            {/* As vencidas aparecem. No WhatsApp elas somem, e prévia que
                vence calada é como se ela nunca tivesse perguntado. */}
            {vencidas.length ? (
              <section className="apr-bloco">
                <header>
                  <h3><AlarmClock size={15} /> Venceram sem resposta ({vencidas.length})</h3>
                  <p>
                    Ela perguntou e ninguém respondeu a tempo. Se isto encher, é sinal
                    de que ela está preparando coisa que você não quer.
                  </p>
                </header>
                {vencidas.map((l) => <Cartao key={l.id} l={l} />)}
              </section>
            ) : null}

            {decididas.length ? (
              <section className="apr-bloco">
                <header><h3>Já decididas</h3></header>
                {decididas.slice(0, 20).map((l) => <Cartao key={l.id} l={l} />)}
              </section>
            ) : null}
          </>
        )}

        {decidir.error ? <p className="apr-erro">{(decidir.error as Error).message}</p> : null}
      </PageBody>
    </Page>
  );
}
