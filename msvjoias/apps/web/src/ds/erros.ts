/**
 * Captura de erros do front.
 *
 * Regra da casa: nada falha em silencio. Erro de componente, erro solto,
 * promessa rejeitada e falha de arquivo (css/js que nao carregou) viram
 * registro no servidor, com a tela onde aconteceu.
 */
import { API_URL } from "../api/client";

let telaAtual = "desconhecida";
let usuario: { id?: string; email?: string } = {};

/** O App avisa qual tela esta aberta, para o erro nascer com contexto. */
export function marcarTela(tela: string) { telaAtual = tela; }
export function marcarUsuario(dados: { id?: string; email?: string }) { usuario = dados; }

/** Nao repetir o mesmo erro em rajada: um erro em laco viraria enxurrada. */
const recentes = new Map<string, number>();
const JANELA_MS = 30_000;

function repetido(chave: string): boolean {
  const agora = Date.now();
  for (const [k, t] of recentes) if (agora - t > JANELA_MS) recentes.delete(k);
  if (recentes.has(chave)) return true;
  recentes.set(chave, agora);
  return false;
}

export type ErroParaRegistrar = {
  mensagem: string;
  stack?: string | null;
  nivel?: "erro" | "aviso" | "fatal";
  tela?: string;
  rota?: string;
  httpStatus?: number;
  contexto?: Record<string, unknown>;
};

/** Manda o erro para o servidor. Nunca lanca: falha ao registrar nao pode quebrar a tela. */
export async function registrarErro(erro: ErroParaRegistrar): Promise<void> {
  try {
    const mensagem = String(erro.mensagem ?? "").slice(0, 1000);
    if (!mensagem) return;
    if (repetido(`${erro.tela ?? telaAtual}|${mensagem}`)) return;

    await fetch(`${API_URL}/errors`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // keepalive: o registro sobrevive se a pagina estiver fechando
      keepalive: true,
      body: JSON.stringify({
        origem: "front",
        nivel: erro.nivel ?? "erro",
        mensagem,
        stack: erro.stack ?? null,
        tela: erro.tela ?? telaAtual,
        rota: erro.rota,
        httpStatus: erro.httpStatus,
        usuarioId: usuario.id,
        usuarioEmail: usuario.email,
        contexto: { ...erro.contexto, url: window.location.pathname },
      }),
    });
  } catch {
    // sem rede: o erro se perde, mas a tela segue de pe
  }
}

/** Liga a captura global. Chamar uma vez, no inicio do app. */
export function ligarCapturaDeErros() {
  // erro de JavaScript solto
  window.addEventListener("error", (evento) => {
    // falha ao CARREGAR arquivo (img, script, css) nao e excecao: so chega aqui
    // na fase de captura, e e o que faz a tela aparecer sem estilo depois de um deploy
    const alvo = evento.target as HTMLElement | null;
    if (alvo && alvo !== (window as unknown as HTMLElement) && "tagName" in alvo) {
      const url = (alvo as HTMLImageElement | HTMLScriptElement).src
        || (alvo as HTMLLinkElement).href;
      if (url) {
        void registrarErro({
          mensagem: `Arquivo não carregou: ${alvo.tagName.toLowerCase()}`,
          nivel: "aviso",
          contexto: { url },
        });
        return;
      }
    }
    void registrarErro({
      mensagem: evento.message || "Erro desconhecido",
      stack: evento.error?.stack ?? null,
      contexto: { arquivo: evento.filename, linha: evento.lineno },
    });
  }, true); // fase de captura: sem isto, falha de recurso nao e vista

  // promessa rejeitada sem catch
  window.addEventListener("unhandledrejection", (evento) => {
    const motivo = evento.reason;
    void registrarErro({
      mensagem: motivo instanceof Error ? motivo.message : String(motivo ?? "Promessa rejeitada"),
      stack: motivo instanceof Error ? motivo.stack : null,
    });
  });
}
