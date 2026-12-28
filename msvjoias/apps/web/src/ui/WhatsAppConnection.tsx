/**
 * Painel de conexao do WhatsApp, dentro do card do API Hub.
 *
 * O QR Code fica aqui e nao no chat: parear numero e tarefa de configuracao,
 * nao de quem atende. O token do gateway nunca chega ao navegador.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2, Loader2, LogOut, QrCode, RefreshCw, Smartphone, TriangleAlert, WifiOff,
} from "lucide-react";
import { apiJson } from "../api/client";

type Status = {
  configurado: boolean;
  alcancavel?: boolean;
  status: string;
  erro?: string | null;
  mensagem?: string;
  qrPronto?: boolean;
  conectado?: boolean;
  precisaQr?: boolean;
};

const ROTULO: Record<string, string> = {
  conectado: "Conectado",
  conectando: "Conectando...",
  aguardando_qr: "Aguardando leitura do QR",
  desconectado: "Desconectado",
  erro: "Com erro",
  desconhecido: "Desconhecido",
};

/** O QR do WhatsApp Web troca sozinho a cada ~20s. */
const INTERVALO_QR_MS = 18_000;
const INTERVALO_STATUS_MS = 5_000;

export function WhatsAppConnection() {
  const [status, setStatus] = useState<Status | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  /** Segundos que faltam para este código vencer, segundo o gateway. */
  const [restam, setRestam] = useState<number | null>(null);
  const [buscandoQr, setBuscandoQr] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [desconectando, setDesconectando] = useState(false);
  const [mostrarQr, setMostrarQr] = useState(false);
  const timerQr = useRef<number | null>(null);

  const lerStatus = useCallback(async () => {
    try {
      const r = await apiJson<Status>("/whatsapp/connection");
      setStatus(r);
      setErro(null);
      if (r.conectado) {
        setMostrarQr(false);
        setQr(null);
      }
      return r;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao ler o status");
      return null;
    }
  }, []);

  const lerQr = useCallback(async () => {
    setBuscandoQr(true);
    try {
      const r = await apiJson<{
        qrDataUrl: string | null; status: string; conectado: boolean;
        expiraEmSegundos: number | null;
      }>("/whatsapp/connection/qr");
      setQr(r.qrDataUrl);
      setRestam(r.expiraEmSegundos);
      setErro(null);
      if (r.conectado) {
        setMostrarQr(false);
        void lerStatus();
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao buscar o QR Code");
    } finally {
      setBuscandoQr(false);
    }
  }, [lerStatus]);

  // acompanha o status enquanto o painel estiver aberto
  useEffect(() => {
    void lerStatus();
    const t = window.setInterval(() => void lerStatus(), INTERVALO_STATUS_MS);
    return () => window.clearInterval(t);
  }, [lerStatus]);

  // renova o QR sozinho enquanto estiver visível
  useEffect(() => {
    if (!mostrarQr) {
      if (timerQr.current) window.clearInterval(timerQr.current);
      return;
    }
    void lerQr();
    /* Busca de 3 em 3 segundos enquanto o QR aparece.
     *
     * O intervalo fixo de 18s era quase a vida inteira do código: o que
     * chegava na tela podia ter nascido 17 segundos antes e vencer na mão de
     * quem apontou a câmera. Pedir mais vezes é barato -- a resposta é um
     * data URL pequeno -- e garante que o código mostrado é o atual. */
    timerQr.current = window.setInterval(() => void lerQr(), 3_000);
    return () => {
      if (timerQr.current) window.clearInterval(timerQr.current);
    };
  }, [mostrarQr, lerQr]);

  // conta regressiva entre uma busca e outra, para a tela não ficar parada
  useEffect(() => {
    if (!mostrarQr || restam === null) return;
    const t = window.setInterval(() => setRestam((v) => (v === null ? null : Math.max(0, v - 1))), 1_000);
    return () => window.clearInterval(t);
  }, [mostrarQr, restam]);

  async function desconectar() {
    if (desconectando) return;
    // sem confirmação, um clique errado derruba o atendimento do dia
    if (!window.confirm("Desconectar o número?\n\nSerá preciso ler o QR Code de novo para voltar a receber mensagens.")) return;

    setDesconectando(true);
    setErro("");
    // a tela já mostra o resultado: o gateway solta a sessão antes de responder
    setQr(null);
    setMostrarQr(false);
    try {
      await apiJson("/whatsapp/connection/disconnect", { method: "POST" });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao desconectar");
    } finally {
      setDesconectando(false);
      void lerStatus();
    }
  }

  if (!status) {
    return <div className="wa-conn"><Loader2 className="spin" size={16} /> Verificando conexão...</div>;
  }

  if (!status.configurado) {
    return (
      <div className="wa-conn" data-tone="pendente">
        <TriangleAlert size={16} />
        <div>
          <strong>Gateway não configurado</strong>
          <p>Preencha a URL e os tokens acima, salve e publique no servidor. Depois volte aqui para ler o QR Code.</p>
        </div>
      </div>
    );
  }

  const conectado = Boolean(status.conectado);
  const tom = conectado ? "ok" : status.status === "erro" || status.alcancavel === false ? "erro" : "pendente";

  return (
    <div className="wa-conn-panel">
      <div className="wa-conn" data-tone={tom}>
        {conectado ? <CheckCircle2 size={16} /> : status.alcancavel === false ? <WifiOff size={16} /> : <Smartphone size={16} />}
        <div>
          <strong>{ROTULO[status.status] ?? status.status}</strong>
          {status.mensagem ? <p>{status.mensagem}</p> : null}
          {status.erro ? <p>{status.erro}</p> : null}
          {conectado ? <p>O número está pareado e recebendo mensagens.</p> : null}
        </div>
      </div>

      {mostrarQr && !conectado ? (
        <div className="wa-qr">
          {buscandoQr && !qr ? (
            <div className="wa-qr-vazio"><Loader2 className="spin" size={22} /><span>Gerando QR Code...</span></div>
          ) : qr ? (
            <>
              <img src={qr} alt="QR Code para conectar o WhatsApp" />
              <ol className="wa-qr-passos">
                <li>Abra o WhatsApp no celular do número da loja</li>
                <li>Toque em <strong>Aparelhos conectados</strong></li>
                <li>Toque em <strong>Conectar aparelho</strong> e aponte para este código</li>
              </ol>
              <p className="wa-qr-aviso">
                {restam === null
                  ? "O código se renova sozinho."
                  : restam > 0
                    ? `Este código vale por mais ${restam}s — a tela troca sozinha.`
                    : "Trocando o código..."}
              </p>
            </>
          ) : (
            <div className="wa-qr-vazio">
              <QrCode size={22} />
              <span>O gateway ainda não gerou um código. Aguarde alguns segundos.</span>
            </div>
          )}
        </div>
      ) : null}

      {erro ? <p className="hub-field-error">{erro}</p> : null}

      <div className="wa-conn-acoes">
        {!conectado ? (
          <button
            type="button"
            className="hub-btn hub-btn-primary"
            onClick={() => setMostrarQr((v) => !v)}
          >
            <QrCode size={14} />
            {mostrarQr ? "Esconder QR Code" : "Conectar com QR Code"}
          </button>
        ) : null}

        {mostrarQr && !conectado ? (
          <button type="button" className="hub-btn hub-btn-ghost" disabled={buscandoQr} onClick={() => void lerQr()}>
            {buscandoQr ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}
            Gerar novo código
          </button>
        ) : null}

        {conectado ? (
          <button type="button" className="hub-btn hub-btn-ghost" disabled={desconectando} onClick={() => void desconectar()}>
            {desconectando ? <Loader2 className="spin" size={14} /> : <LogOut size={14} />}
            {desconectando ? " Desconectando..." : " Desconectar número"}
          </button>
        ) : null}

        <span className="hub-spacer" />
        <button type="button" className="hub-btn hub-btn-ghost" onClick={() => void lerStatus()}>
          <RefreshCw size={14} /> Atualizar
        </button>
      </div>
    </div>
  );
}
