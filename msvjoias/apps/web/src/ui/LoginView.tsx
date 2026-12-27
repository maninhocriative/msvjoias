import { ArrowRight, Eye, EyeOff, Facebook, KeyRound, LockKeyhole, Mail, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";
import { useState, type FormEvent } from "react";
import { isAuthConfigured, supabase } from "../auth/supabase";

type LoginMode = "email" | "phone";

export function LoginView() {
  const [mode, setMode] = useState<LoginMode>("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviandoReset, setEnviandoReset] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (mode === "email") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signInError) throw signInError;
      } else if (!otpSent) {
        const { error: otpError } = await supabase.auth.signInWithOtp({ phone: normalizePhone(phone) });
        if (otpError) throw otpError;
        setOtpSent(true);
      } else {
        const { error: verifyError } = await supabase.auth.verifyOtp({ phone: normalizePhone(phone), token: otp, type: "sms" });
        if (verifyError) throw verifyError;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  }

  async function social(provider: "google" | "facebook") {
    setError("");
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin }
    });
    if (oauthError) setError(oauthError.message);
  }

  return (
    <main className="login-shell">
      <section className="login-story">
        <div className="login-brand"><span>MS</span><strong>MSV</strong></div>
        <div className="login-story-copy">
          <span className="login-kicker"><Sparkles size={16} /> CRM inteligente para vendas reais</span>
          <h1>Atendimento, equipe e inteligência em um só lugar.</h1>
          <p>Acesse conversas, catálogo, pedidos e agentes com segurança e permissões sob medida.</p>
          <div className="login-proof">
            <span><ShieldCheck size={18} /> Acesso protegido</span>
            <span><MessageCircle size={18} /> Atendimento multicanal</span>
          </div>
        </div>
        <small>MSV · Plataforma comercial</small>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <header>
            <span className="login-mobile-logo">MSV</span>
            <h2>Bem-vindo de volta</h2>
            <p>Entre com sua conta para continuar.</p>
          </header>
          <div className="login-tabs">
            <button className={mode === "email" ? "active" : ""} onClick={() => setMode("email")} type="button"><Mail size={16} /> E-mail</button>
            <button className={mode === "phone" ? "active" : ""} onClick={() => setMode("phone")} type="button"><MessageCircle size={16} /> Celular</button>
          </div>
          <form onSubmit={submit}>
            {mode === "email" ? (
              <>
                <label>E-mail<div className="login-input"><Mail size={18} /><input autoComplete="email" onChange={(event) => setEmail(event.target.value)} placeholder="voce@msv.com.br" required type="email" value={email} /></div></label>
                <label>Senha<div className="login-input"><LockKeyhole size={18} /><input autoComplete="current-password" minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder="Sua senha" required type={showPassword ? "text" : "password"} value={password} /><button onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
              </>
            ) : (
              <>
                <label>Celular<div className="login-input"><MessageCircle size={18} /><input autoComplete="tel" disabled={otpSent} onChange={(event) => setPhone(event.target.value)} placeholder="+55 92 99999-9999" required value={phone} /></div></label>
                {otpSent ? <label>Código recebido<div className="login-input"><KeyRound size={18} /><input inputMode="numeric" maxLength={6} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} placeholder="000000" required value={otp} /></div></label> : null}
              </>
            )}
            {mode === "email" ? (
              <button
                className="login-forgot"
                type="button"
                disabled={enviandoReset}
                onClick={async () => {
                  setError(""); setAviso(""); setEnviandoReset(true);
                  const erro = await pedirRecuperacao(email);
                  setEnviandoReset(false);
                  if (erro) setError(erro);
                  else setAviso("Link de recuperação enviado. Confira seu e-mail (inclusive o spam).");
                }}
              >
                {enviandoReset ? "Enviando..." : "Esqueci minha senha"}
              </button>
            ) : null}
            {aviso ? <div className="login-aviso">{aviso}</div> : null}
            {error ? <div className="login-error">{error}</div> : null}
            {!isAuthConfigured ? <div className="login-error">Autenticação ainda não configurada neste ambiente.</div> : null}
            <button className="login-submit" disabled={loading || !isAuthConfigured} type="submit">{loading ? "Aguarde..." : mode === "phone" && !otpSent ? "Enviar código" : "Entrar"}<ArrowRight size={18} /></button>
          </form>
          <div className="login-divider"><span>ou continue com</span></div>
          <div className="login-social">
            <button onClick={() => social("google")} type="button"><b>G</b> Google</button>
            <button onClick={() => social("facebook")} type="button"><Facebook size={18} /> Facebook</button>
          </div>
          <p className="login-help">Problemas para entrar? Fale com um administrador do sistema.</p>
          <nav className="login-legal-links" aria-label="Documentos legais">
            <a href="/privacidade">Política de Privacidade</a><a href="/termos-de-servico">Termos de Serviço</a><a href="/exclusao-de-dados">Exclusão de Dados</a>
          </nav>
        </div>
      </section>
    </main>
  );
}


async function pedirRecuperacao(email: string): Promise<string> {
  const destino = email.trim();
  if (!destino) return "Digite seu e-mail primeiro para receber o link.";
  const { error } = await supabase.auth.resetPasswordForEmail(destino, {
    redirectTo: `${window.location.origin}/`,
  });
  if (error) return error.message;
  return "";
}

export function PendingAccessView() {
  const { signOut } = requireAuth();
  return <main className="pending-access"><div><ShieldCheck size={42} /><h1>Acesso aguardando aprovação</h1><p>Seu cadastro foi recebido. Um administrador precisa definir seu papel e liberar os módulos.</p><button onClick={signOut} type="button">Sair</button></div></main>;
}

function requireAuth() {
  return { signOut: () => supabase.auth.signOut() };
}

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return "+" + (digits.startsWith("55") ? digits : "55" + digits);
}
