/**
 * Definir senha nova.
 *
 * Aparece quando o usuario chega pelo link de recuperacao. O Supabase ja cria a
 * sessao a partir do endereco (detectSessionInUrl), entao aqui so falta gravar
 * a senha — sem isso a pessoa entra e nunca consegue trocar.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { supabase } from "../auth/supabase";

/** O link de recuperacao chega com type=recovery no fragmento do endereco. */
export function chegouPorRecuperacao(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.replace(/^#/, "");
  const busca = new URLSearchParams(window.location.search);
  return new URLSearchParams(hash).get("type") === "recovery" || busca.get("type") === "recovery";
}

export function SetPasswordView({ onPronto }: { onPronto: () => void }) {
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);

  // limpa o token do endereco para nao ficar no historico do navegador
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const curta = senha.length > 0 && senha.length < 8;
  const diferente = confirmacao.length > 0 && senha !== confirmacao;
  const podeSalvar = senha.length >= 8 && senha === confirmacao && !salvando;

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro("");
    setSalvando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setSalvando(false);
    if (error) {
      setErro(error.message);
      return;
    }
    setOk(true);
    window.setTimeout(onPronto, 1200);
  }

  return (
    <main className="login-shell">
      <section className="login-panel" style={{ gridColumn: "1 / -1" }}>
        <div className="login-card">
          <header>
            <span className="login-mobile-logo">MSV</span>
            <h2>{ok ? "Senha definida" : "Defina sua senha"}</h2>
            <p>{ok ? "Entrando no sistema..." : "Escolha uma senha de pelo menos 8 caracteres."}</p>
          </header>

          {ok ? (
            <div className="login-aviso" style={{ alignItems: "center", display: "flex", gap: 8 }}>
              <Check size={18} /> Tudo certo! Já pode usar esta senha para entrar.
            </div>
          ) : (
            <form onSubmit={salvar}>
              <label>
                Nova senha
                <div className="login-input">
                  <LockKeyhole size={18} />
                  <input
                    autoComplete="new-password"
                    autoFocus
                    minLength={8}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder="Pelo menos 8 caracteres"
                    required
                    type={mostrar ? "text" : "password"}
                    value={senha}
                  />
                  <button onClick={() => setMostrar((v) => !v)} type="button" aria-label={mostrar ? "Ocultar senha" : "Ver senha"}>
                    {mostrar ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>

              <label>
                Repita a senha
                <div className="login-input">
                  <LockKeyhole size={18} />
                  <input
                    autoComplete="new-password"
                    onChange={(e) => setConfirmacao(e.target.value)}
                    placeholder="Digite de novo"
                    required
                    type={mostrar ? "text" : "password"}
                    value={confirmacao}
                  />
                </div>
              </label>

              {curta ? <div className="login-error">A senha precisa de pelo menos 8 caracteres.</div> : null}
              {diferente ? <div className="login-error">As duas senhas não são iguais.</div> : null}
              {erro ? <div className="login-error">{erro}</div> : null}

              <button className="login-submit" disabled={!podeSalvar} type="submit">
                {salvando ? "Salvando..." : "Salvar senha"}
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
