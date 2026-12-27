import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, LoaderCircle, Plus, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { API_URL, apiJson } from "../api/client";

/**
 * Painel do conector OAuth, dentro do card do ChatGPT.
 *
 * Cada pessoa ganha o SEU conector, com credencial propria. Assim dá para
 * cortar o acesso de uma sem derrubar o de todas — que é a razão de usar
 * OAuth em vez de uma chave de API única.
 *
 * O Client Secret aparece UMA vez. Depois só o hash fica no banco: nem nós
 * conseguimos mostrá-lo de novo.
 */

type Conector = {
  id: string;
  client_id: string;
  name: string;
  redirect_uris: string;
  created_at: string;
  last_used_at: string | null;
  revoked: number;
  sessoes: number;
};

/** O que a pessoa cola no ChatGPT: dele sai toda a descoberta. */
const MCP_URL = `${API_URL}/mcp`;

/** Pagina de plugins do ChatGPT: dali sai o botao Adicionar.
 *
 * Conferido na tela em 27/12. O endereco anterior (#settings/Connectors)
 * caia na lista de plugins sem o menu de adicionar. Nao existe link que ja
 * abra o formulario — o maximo honesto e levar ate a porta certa. */
const CONECTORES_CHATGPT = "https://chatgpt.com/plugins";

const RETORNOS_CHATGPT = [
  "https://chat.openai.com/aip/oauth/callback",
  "https://chatgpt.com/aip/oauth/callback",
  "https://chatgpt.com/connector_platform_oauth_redirect"
];

export function ConectorGPT() {
  const queryClient = useQueryClient();
  const [nome, setNome] = useState("");
  const [novo, setNovo] = useState<{ client_id: string; client_secret: string } | null>(null);
  const [copiado, setCopiado] = useState("");

  const lista = useQuery({
    queryKey: ["conectores"],
    queryFn: () => apiJson<{ conectores: Conector[] }>("/conectores").then((r) => r.conectores),
    staleTime: 30_000
  });

  const criar = useMutation({
    mutationFn: (name: string) =>
      apiJson<{ client_id: string; client_secret: string }>("/conectores", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, redirect_uris: RETORNOS_CHATGPT })
      }),
    onSuccess: (dados) => {
      setNovo(dados);
      setNome("");
      void queryClient.invalidateQueries({ queryKey: ["conectores"] });
    }
  });

  const revogar = useMutation({
    mutationFn: (id: string) => apiJson(`/conectores/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["conectores"] })
  });

  function copiar(texto: string, marca: string) {
    void navigator.clipboard.writeText(texto).then(() => {
      setCopiado(marca);
      window.setTimeout(() => setCopiado(""), 1800);
    });
  }

  /* Copiar e abrir no mesmo clique: o endereco precisa estar na area de
   * transferencia quando a pessoa chegar la, senao ela volta para buscar. */
  function abrirNoChatGPT() {
    copiar(MCP_URL, "mcp-abrir");
    window.open(CONECTORES_CHATGPT, "_blank", "noopener,noreferrer");
  }

  const conectores = lista.data ?? [];

  return (
    <div className="gpt-painel">
      <section className="gpt-conectar">
        <h5>Conectar o ChatGPT</h5>
        <p className="gpt-conectar-texto">
          O ChatGPT descobre tudo sozinho a partir deste endereço: credencial, login e permissões.
          Não há nada para preencher.
        </p>
        <div className="gpt-url destaque">
          <span>Endereço do CRM</span>
          <code>{MCP_URL}</code>
          <button onClick={() => copiar(MCP_URL, "mcp")} type="button" aria-label="Copiar endereço do CRM">
            {copiado === "mcp" ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
        <button className="gpt-abrir" onClick={abrirNoChatGPT} type="button">
          {copiado === "mcp-abrir" ? <Check size={16} /> : <ExternalLink size={16} />}
          Copiar endereço e abrir o ChatGPT
        </button>
        <ol className="gpt-passos">
          <li>O endereço acima já vai copiado.</li>
          <li>Lá no ChatGPT: <strong>Adicionar</strong> → <strong>Adicionar servidor MCP personalizado</strong>.</li>
          <li>Dê um nome (ex: <em>CRM MSV Joias</em>) e cole o endereço em <strong>Conexão</strong>.</li>
          <li>Deixe a autenticação em <strong>OAuth</strong> e marque <em>Entendo e quero continuar</em>.</li>
          <li>Entre com a sua conta do CRM e autorize.</li>
        </ol>
        <p className="gpt-dica">
          Quem entrar define o que o conector enxerga: o seu vê tudo, o do Marcelo vê o que o papel
          dele permite. Para dar só consulta, crie o usuário dele com perfil de leitura.
        </p>
      </section>

      {novo ? (
        <section className="gpt-novo">
          <strong><TriangleAlert size={16} /> Copie agora: o segredo não aparece de novo</strong>
          <div className="gpt-url">
            <span>Client ID</span>
            <code>{novo.client_id}</code>
            <button onClick={() => copiar(novo.client_id, "cid")} type="button" aria-label="Copiar Client ID">
              {copiado === "cid" ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div className="gpt-url">
            <span>Client Secret</span>
            <code>{novo.client_secret}</code>
            <button onClick={() => copiar(novo.client_secret, "cs")} type="button" aria-label="Copiar Client Secret">
              {copiado === "cs" ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <button className="gpt-guardei" onClick={() => setNovo(null)} type="button">Já guardei</button>
        </section>
      ) : null}

      <section className="gpt-lista">
        <h5>Conectores</h5>
        {lista.isLoading ? <p className="gpt-vazio"><LoaderCircle className="spin" size={15} /> Carregando...</p> : null}
        {!lista.isLoading && !conectores.length ? <p className="gpt-vazio">Nenhum conector criado ainda.</p> : null}
        {conectores.map((conector) => (
          <div className={conector.revoked ? "gpt-item revogado" : "gpt-item"} key={conector.id}>
            <span className="gpt-item-icone"><ShieldCheck size={16} /></span>
            <div>
              <strong>{conector.name}</strong>
              <small>
                <code>{conector.client_id}</code>
                {conector.revoked
                  ? " · revogado"
                  : conector.sessoes > 0
                    ? ` · ${conector.sessoes} sessão${conector.sessoes === 1 ? "" : "es"} ativa${conector.sessoes === 1 ? "" : "s"}`
                    : " · nunca conectado"}
              </small>
            </div>
            {conector.revoked ? null : (
              <button
                disabled={revogar.isPending}
                onClick={() => revogar.mutate(conector.id)}
                type="button"
                title="Revogar: corta o acesso deste conector agora"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))}
      </section>

      <section className="gpt-criar">
        <h5>Credencial na mão</h5>
        <p className="gpt-conectar-texto">
          Só para outro agente que não seja o ChatGPT. Para o ChatGPT, use o botão acima.
        </p>
        <input
          maxLength={60}
          onChange={(event) => setNome(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && nome.trim()) criar.mutate(nome.trim()); }}
          placeholder="Nome do conector (ex: ChatGPT do Marcelo)"
          value={nome}
        />
        <button disabled={!nome.trim() || criar.isPending} onClick={() => criar.mutate(nome.trim())} type="button">
          {criar.isPending ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
          Gerar credencial
        </button>
      </section>
      {criar.error ? <p className="gpt-erro">{criar.error.message}</p> : null}
    </div>
  );
}
