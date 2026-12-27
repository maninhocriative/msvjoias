import { useEffect, useState } from "react";
import { Check, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { API_URL } from "../api/client";
import { supabase } from "../auth/supabase";

/**
 * Tela de consentimento do conector.
 *
 * A API nao tem tela de login — quem sabe de sessao e este app. Entao o
 * /oauth/authorize manda a pessoa para ca, ela confirma, e so entao a API
 * emite o codigo que o ChatGPT vai trocar por um token.
 *
 * O codigo volta pela URL de retorno que o conector cadastrou, nunca por uma
 * URL vinda do pedido: e por isso que a API confere a lista antes.
 */
export function OAuthConsentView() {
  const params = new URLSearchParams(window.location.search);
  const clientId = params.get("client_id") ?? "";
  const conector = params.get("conector") ?? "Conector";
  const redirectUri = params.get("redirect_uri") ?? "";
  const state = params.get("state") ?? "";
  const challenge = params.get("code_challenge") ?? "";
  const scope = params.get("scope") ?? "crm.read";

  const [email, setEmail] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? null);
      setCarregando(false);
    });
  }, []);

  async function permitir() {
    setEnviando(true);
    setErro("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre de novo e repita a conexão.");

      const resposta = await fetch(`${API_URL}/oauth/autorizar`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, scope })
      });
      const corpo = (await resposta.json()) as { code?: string; error?: string };
      if (!resposta.ok || !corpo.code) throw new Error(corpo.error || "Não foi possível autorizar.");

      const destino = new URL(redirectUri);
      destino.searchParams.set("code", corpo.code);
      if (state) destino.searchParams.set("state", state);
      window.location.replace(destino.toString());
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao autorizar.");
      setEnviando(false);
    }
  }

  function recusar() {
    if (!redirectUri) return window.close();
    const destino = new URL(redirectUri);
    destino.searchParams.set("error", "access_denied");
    if (state) destino.searchParams.set("state", state);
    window.location.replace(destino.toString());
  }

  const leitura = !scope.split(/[\s,]+/).includes("crm.write");

  if (carregando) return <div className="consent-fundo"><div className="consent-caixa"><LoaderCircle className="spin" /></div></div>;

  if (!email) {
    return (
      <div className="consent-fundo">
        <section className="consent-caixa">
          <h1>Entre para continuar</h1>
          <p>Faça login no MSV Joias nesta aba e volte para autorizar <strong>{conector}</strong>.</p>
          <a className="consent-permitir" href="/">Ir para o login</a>
        </section>
      </div>
    );
  }

  return (
    <div className="consent-fundo">
      <section className="consent-caixa">
        <span className="consent-icone"><ShieldCheck size={26} /></span>
        <h1>Conectar {conector}</h1>
        <p className="consent-quem">Em nome de <strong>{email}</strong></p>

        <ul className="consent-lista">
          <li><Check size={15} /> Consultar relatórios, vendas e pedidos</li>
          <li><Check size={15} /> Consultar clientes e o catálogo</li>
          <li><Check size={15} /> Ler conversas do inbox</li>
          {leitura
            ? <li className="nao"><X size={15} /> <strong>Não</strong> pode enviar mensagem nem alterar dados</li>
            : <li><Check size={15} /> Registrar vendas e enviar mensagens</li>}
        </ul>

        <p className="consent-aviso">
          O acesso vale por 8 horas e se renova enquanto estiver em uso.
          Você pode cortar a qualquer momento em <strong>Configurações › API Hub › Conectores</strong>.
        </p>

        {erro ? <p className="consent-erro">{erro}</p> : null}

        <div className="consent-botoes">
          <button className="consent-recusar" onClick={recusar} type="button" disabled={enviando}>Cancelar</button>
          <button className="consent-permitir" onClick={() => void permitir()} type="button" disabled={enviando}>
            {enviando ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />}
            Permitir
          </button>
        </div>
      </section>
    </div>
  );
}
