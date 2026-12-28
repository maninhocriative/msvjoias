import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, LoaderCircle, Rocket, TriangleAlert } from "lucide-react";
import { apiJson } from "../api/client";

/**
 * Painel do Render, dentro do card.
 *
 * Responde à pergunta que importa: a versão no ar é a que publicamos? Por
 * isso mostra o commit, e não só "no ar" — um serviço pode estar no ar há
 * uma semana com a correção de hoje parada no GitHub, que foi exatamente o
 * que aconteceu aqui.
 */

type Deploy = {
  id: string;
  estado: string;
  commit: string | null;
  mensagem: string | null;
  quando: string | null;
};

type Status = {
  servico: {
    nome: string | null;
    plano: string | null;
    url: string | null;
    suspenso: boolean;
    autoDeploy: string | null;
    branch: string | null;
    repo: string | null;
  };
  ultimoDeploy: (Deploy & { estadoBruto: string | null; disparo: string | null }) | null;
  deploys: Deploy[];
};

const NO_AR = ["no ar"];
const ANDANDO = ["na fila", "compilando", "subindo", "preparando"];

function tomDoEstado(estado: string): "ok" | "andando" | "erro" {
  if (NO_AR.includes(estado)) return "ok";
  if (ANDANDO.includes(estado)) return "andando";
  return "erro";
}

function quando(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h}h`;
  return d.toLocaleDateString("pt-BR");
}

export function RenderPainel() {
  const queryClient = useQueryClient();

  const status = useQuery({
    queryKey: ["render-status"],
    queryFn: () => apiJson<Status>("/render/status"),
    staleTime: 15_000,
    /* Enquanto um deploy anda, repuxa sozinho: sem isso a pessoa fica
     * clicando em atualizar para saber se terminou. */
    refetchInterval: (q) => {
      const d = (q.state.data as Status | undefined)?.ultimoDeploy?.estado;
      return d && ANDANDO.includes(d) ? 10_000 : false;
    },
    retry: false,
  });

  const publicar = useMutation({
    mutationFn: () => apiJson<{ ok: boolean; via: string; aviso?: string }>("/render/deploy", { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["render-status"] });
    },
  });

  if (status.isLoading) {
    return <p className="render-vazio"><LoaderCircle className="spin" size={15} /> Consultando o Render...</p>;
  }

  if (status.error) {
    /* A API responde "preencha em Configurações > API Hub" — que é onde a
     * pessoa já está quando lê isto. Mandar alguém para a tela em que ele
     * está é o tipo de recado que faz o sistema parecer bobo. Aqui a frase
     * aponta para os campos logo acima. */
    const bruto = status.error instanceof Error ? status.error.message : "Falha ao consultar";
    const faltaPreencher = /não configurad|nao configurad/i.test(bruto);
    return (
      <p className="render-vazio erro">
        <CircleAlert size={15} />
        {faltaPreencher
          ? "Preencha a API Key e o Service ID acima e salve para ver os deploys aqui."
          : bruto}
      </p>
    );
  }

  const d = status.data!;
  const ultimo = d.ultimoDeploy;
  const tom = ultimo ? tomDoEstado(ultimo.estado) : "erro";

  return (
    <div className="render-painel">
      <div className="render-linha">
        <span>Serviço</span>
        <strong>{d.servico.nome ?? "—"}</strong>
        {d.servico.plano ? <em>{d.servico.plano}</em> : null}
      </div>

      {ultimo ? (
        <div className={`render-deploy tom-${tom}`}>
          <div className="render-deploy-topo">
            {tom === "ok" ? <CheckCircle2 size={15} /> : tom === "andando" ? <LoaderCircle className="spin" size={15} /> : <CircleAlert size={15} />}
            <strong>{ultimo.estado}</strong>
            {ultimo.commit ? <code>{ultimo.commit}</code> : null}
            <span className="render-quando">{quando(ultimo.quando)}</span>
          </div>
          {ultimo.mensagem ? <p className="render-msg">{ultimo.mensagem}</p> : null}
        </div>
      ) : (
        <p className="render-vazio">Nenhum deploy ainda.</p>
      )}

      {/* O aviso que explica por que o deploy "automático" não acontecia. */}
      {d.servico.autoDeploy === "yes" ? (
        <p className="render-aviso">
          <TriangleAlert size={13} />
          O Render está marcado para publicar a cada commit, mas o repositório foi ligado por URL
          pública — sem a integração do GitHub ele não recebe aviso de push. Use o botão abaixo,
          ou ligue o GitHub no Render para ele passar a subir sozinho.
        </p>
      ) : null}

      <button
        className="render-publicar"
        disabled={publicar.isPending || (ultimo ? ANDANDO.includes(ultimo.estado) : false)}
        onClick={() => publicar.mutate()}
        type="button"
      >
        {publicar.isPending ? <LoaderCircle className="spin" size={15} /> : <Rocket size={15} />}
        Publicar a versão mais recente
      </button>

      {publicar.data?.aviso ? <p className="render-aviso">{publicar.data.aviso}</p> : null}
      {publicar.error ? (
        <p className="render-vazio erro">
          <CircleAlert size={14} /> {publicar.error instanceof Error ? publicar.error.message : "Falhou"}
        </p>
      ) : null}

      {d.deploys.length > 1 ? (
        <details className="render-historico">
          <summary>Deploys anteriores</summary>
          {d.deploys.slice(1).map((dep) => (
            <div className="render-item" key={dep.id}>
              <span className={`render-ponto tom-${tomDoEstado(dep.estado)}`} />
              <code>{dep.commit ?? "—"}</code>
              <span className="render-item-msg">{dep.mensagem ?? dep.estado}</span>
              <span className="render-quando">{quando(dep.quando)}</span>
            </div>
          ))}
        </details>
      ) : null}
    </div>
  );
}
