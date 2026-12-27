/**
 * Ritmo de atualizacao do chat.
 *
 * O chat e a alma do sistema: todo cliente entra por ali. Entao ele precisa
 * parecer instantaneo sem martelar o servidor.
 *
 * Como o WhatsApp faz, e como passamos a fazer:
 *   - o canal principal e PUSH (WebSocket). Quando ele esta de pe, a busca
 *     periodica vira so rede de seguranca, bem espacada.
 *   - aba escondida nao busca nada. Antes `document.hidden` era lido uma vez
 *     so, entao uma aba esquecida aberta ficava batendo no servidor para sempre.
 *   - sem interacao ha um tempo, o intervalo cresce sozinho.
 */
import { useEffect, useState } from "react";

/** Verdadeiro enquanto a aba estiver visivel. Reage de verdade, nao le uma vez. */
export function useAbaVisivel(): boolean {
  const [visivel, setVisivel] = useState(() =>
    typeof document === "undefined" ? true : !document.hidden,
  );

  useEffect(() => {
    const aoMudar = () => setVisivel(!document.hidden);
    document.addEventListener("visibilitychange", aoMudar);
    return () => document.removeEventListener("visibilitychange", aoMudar);
  }, []);

  return visivel;
}

/** Marca o ultimo sinal de vida do usuario nesta tela. */
export function useUsuarioAtivo(ociosoApos = 120_000): boolean {
  const [ativo, setAtivo] = useState(true);

  useEffect(() => {
    let timer = window.setTimeout(() => setAtivo(false), ociosoApos);
    const acordar = () => {
      setAtivo(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAtivo(false), ociosoApos);
    };
    const eventos: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "wheel", "focus"];
    for (const e of eventos) window.addEventListener(e, acordar, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of eventos) window.removeEventListener(e, acordar);
    };
  }, [ociosoApos]);

  return ativo;
}

export type EstadoDoRitmo = {
  /** aba aberta na frente do usuario */
  visivel: boolean;
  /** houve interacao recente */
  ativo: boolean;
  /** o WebSocket esta de pe */
  tempoReal: boolean;
};

/**
 * Intervalo de busca, em ms, ou `false` para nao buscar.
 *
 * `base` e o intervalo de quando o push NAO esta disponivel e o usuario esta
 * olhando a tela. Todo o resto e multiplicador.
 */
export function intervaloDeBusca(estado: EstadoDoRitmo, base: number): number | false {
  // ninguem olhando: nao gasta requisicao
  if (!estado.visivel) return false;

  // push de pe: a busca e so rede de seguranca contra evento perdido
  if (estado.tempoReal) return estado.ativo ? base * 6 : base * 12;

  // sem push: a busca e o unico canal, entao precisa ser mais apertada
  return estado.ativo ? base : base * 4;
}

/** Junta tudo: devolve o intervalo pronto para passar ao refetchInterval. */
export function useRitmoDeBusca(base: number, tempoReal: boolean): number | false {
  const visivel = useAbaVisivel();
  const ativo = useUsuarioAtivo();
  return intervaloDeBusca({ visivel, ativo, tempoReal }, base);
}
