/**
 * Guarda a tela atual na URL.
 *
 * Antes era useState("inbox"): qualquer F5 jogava o usuario de volta para o
 * Inbox, nao importa onde ele estivesse. Agora a tela vive no endereco, entao
 * recarregar mantem a pagina, voltar/avancar do navegador funcionam e o link
 * pode ser compartilhado.
 */
import { useCallback, useEffect, useState } from "react";

/** Caminhos que nao sao telas do menu, e que este hook nao pode reescrever.
 *
 * Inclui a tela de consentimento do conector. Ela exige login — nao e
 * publica — mas tambem nao e uma tela do menu, e sem estar aqui o efeito de
 * normalizacao a trocava por /inbox: quem vinha autorizar o ChatGPT caia no
 * chat, com os parametros do OAuth pendurados na URL e nada para aprovar. */
const FORA_DO_MENU = [
  "/privacidade",
  "/politica-de-privacidade",
  "/termos-de-servico",
  "/termos",
  "/exclusao-de-dados",
  "/data-deletion",
  "/oauth/consentimento",
];

function lerDaUrl<T extends string>(validos: readonly T[], padrao: T): T {
  if (typeof window === "undefined") return padrao;
  const bruto = window.location.pathname.replace(/^\/+|\/+$/g, "");
  const achado = validos.find((v) => v === bruto);
  return achado ?? padrao;
}

export function useViewRoute<T extends string>(validos: readonly T[], padrao: T) {
  const [view, setViewState] = useState<T>(() => lerDaUrl(validos, padrao));

  // escreve na URL sem recarregar
  const setView = useCallback((proxima: T, substituir = false) => {
    setViewState(proxima);
    if (typeof window === "undefined") return;
    if (FORA_DO_MENU.includes(window.location.pathname)) return;
    const destino = `/${proxima}${window.location.search}`;
    if (window.location.pathname === `/${proxima}`) return;
    if (substituir) window.history.replaceState({ view: proxima }, "", destino);
    else window.history.pushState({ view: proxima }, "", destino);
  }, []);

  // botao voltar/avancar do navegador
  useEffect(() => {
    const aoVoltar = () => setViewState(lerDaUrl(validos, padrao));
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
  }, [validos, padrao]);

  // normaliza a URL na primeira carga (ex: "/" vira "/inbox")
  useEffect(() => {
    if (FORA_DO_MENU.includes(window.location.pathname)) return;
    if (window.location.pathname !== `/${view}`) {
      window.history.replaceState({ view }, "", `/${view}${window.location.search}`);
    }
    // so na montagem: depois disso quem manda e o setView
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return [view, setView] as const;
}
