import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, LoaderCircle, Plus, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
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

  const conectores = lista.data ?? [];

  return (
    <div className="gpt-painel">
      <section className="gpt-urls">
        <h5>Endereços para colar no ChatGPT</h5>
        {[
          ["URL de autorização", `${API_URL}/oauth/authorize`],
          ["URL do token", `${API_URL}/oauth/token`],
          ["Escopo", "crm.read"]
        ].map(([rotulo, valor]) => (
          <div className="gpt-url" key={rotulo}>
            <span>{rotulo}</span>
            <code>{valor}</code>
            <button onClick={() => copiar(valor, rotulo)} type="button" aria-label={`Copiar ${rotulo}`}>
              {copiado === rotulo ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
        ))}
        <p className="gpt-dica">
          Use <strong>crm.read</strong> para consulta e relatório. Só troque por <strong>crm.write</strong>
          {" "}se quiser que o ChatGPT registre venda e envie mensagem.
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
