import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Power, RefreshCw, ShieldCheck, Zap } from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Card, EmptyState, Page, PageBody } from "../ds/primitives";

/**
 * Automações: os gatilhos que fazem o sistema propor mensagem sozinho.
 *
 * A tela era uma tabela genérica lendo uma tabela do sistema antigo, que
 * nem existe mais. Agora mostra os gatilhos de verdade — todos nascem
 * desligados, e ligar um é o que faz o CRM passar a falar com cliente sem
 * alguém pedir.
 *
 * Por isso cada um diz o que faz em uma frase, e o aviso de que o rascunho
 * ainda espera aprovação fica à vista: a pessoa precisa saber onde para o
 * automático e onde começa a decisão dela.
 */

type Gatilho = {
  slug: string;
  nome: string;
  descricao: string;
  ligado: boolean;
  execucoes: number;
  ultima_execucao: string | null;
};

type Resposta = { gatilhos: Gatilho[]; aviso: string };

export function AutomacoesView() {
  const queryClient = useQueryClient();

  const dados = useQuery({
    queryKey: ["automacoes"],
    queryFn: () => apiJson<Resposta>("/automacoes"),
    staleTime: 30_000,
  });

  const alternar = useMutation({
    mutationFn: ({ slug, ligado }: { slug: string; ligado: boolean }) =>
      apiJson(`/automacoes/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ligado }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["automacoes"] }),
  });

  const gatilhos = dados.data?.gatilhos ?? [];
  const ligados = gatilhos.filter((g) => g.ligado).length;

  return (
    <Page>
      <PageBody>
        <header className="camp-hero">
          <div className="camp-hero-texto">
            <span className="camp-hero-eyebrow">Automação</span>
            <h1>Automações</h1>
            <p>
              O que faz o sistema propor uma mensagem sozinho. Ligar um gatilho não envia
              nada direto: ele cria um rascunho, que continua esperando aprovação.
            </p>
          </div>
          <div className="camp-hero-acoes">
            <Button icon={<RefreshCw size={15} />} onClick={() => void dados.refetch()}>
              Atualizar
            </Button>
            <Badge dot tone={ligados ? "ok" : "neutro"}>
              {ligados ? `${ligados} ligado${ligados === 1 ? "" : "s"}` : "Nenhum ligado"}
            </Badge>
          </div>
        </header>

        {dados.data?.aviso ? (
          <p className="camp-regras">
            <ShieldCheck size={15} />
            <span>{dados.data.aviso}</span>
          </p>
        ) : null}

        <Card
          title="Gatilhos"
          subtitle={gatilhos.length ? `${gatilhos.length} disponíveis` : undefined}
        >
          {!dados.isLoading && !gatilhos.length ? (
            <EmptyState
              icon={<Zap size={22} />}
              title="Nenhum gatilho cadastrado"
              description="Os gatilhos vêm com o sistema. Se a lista está vazia, a migração das rotinas não rodou."
            />
          ) : null}

          <div className="auto-lista">
            {gatilhos.map((g) => (
              <article className={g.ligado ? "auto-item ligado" : "auto-item"} key={g.slug}>
                <div className="auto-item-texto">
                  <div className="auto-item-topo">
                    <strong>{g.nome}</strong>
                    <Badge tone={g.ligado ? "ok" : "neutro"}>
                      {g.ligado ? "ligado" : "desligado"}
                    </Badge>
                  </div>
                  <p>{g.descricao}</p>

                  {/* Gatilho ligado há dias sem execução nenhuma quer dizer
                    * que a condição nunca bate — e isso não aparece se a tela
                    * só mostrar ligado/desligado. */}
                  {g.ligado ? (
                    <small className="auto-item-uso">
                      <Clock size={12} />
                      {g.execucoes
                        ? `${g.execucoes} execução${g.execucoes === 1 ? "" : "ões"} até agora`
                        : "Ligado, mas ainda não rodou nenhuma vez"}
                    </small>
                  ) : null}
                </div>

                <Button
                  icon={<Power size={15} />}
                  variant={g.ligado ? "secondary" : "primary"}
                  loading={alternar.isPending && alternar.variables?.slug === g.slug}
                  onClick={() => alternar.mutate({ slug: g.slug, ligado: !g.ligado })}
                >
                  {g.ligado ? "Desligar" : "Ligar"}
                </Button>
              </article>
            ))}
          </div>

          {alternar.error ? (
            <p className="camp-nota erro">{alternar.error.message}</p>
          ) : null}
        </Card>
      </PageBody>
    </Page>
  );
}
