/**
 * Busca de dados das telas.
 *
 * Problema que isto resolve: as telas faziam fetch no useEffect, sem cache.
 * Trocar de aba jogava fora o que ja tinha sido carregado e buscava tudo de
 * novo — e ainda com um setTimeout de 300ms antes da PRIMEIRA carga, o que
 * fazia cada troca de tela parecer travada.
 *
 * Aqui: cache compartilhado, tela volta instantanea, e a busca por texto
 * espera o usuario parar de digitar sem atrasar a carga inicial.
 */
import { useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiJson } from "../api/client";

/** Enquanto a tela esta "fresca", voltar nela nao refaz a chamada. */
const FRESCOR_PADRAO_MS = 60_000;

export function useApiQuery<T>(
  chave: unknown[],
  caminho: string,
  opcoes: Partial<UseQueryOptions<T>> = {},
) {
  return useQuery<T>({
    queryKey: chave,
    queryFn: () => apiJson<T>(caminho),
    staleTime: FRESCOR_PADRAO_MS,
    gcTime: 5 * 60_000,
    // trocar de aba do navegador nao precisa rebuscar
    refetchOnWindowFocus: false,
    // mantem o dado anterior na tela enquanto o novo chega: sem piscar
    placeholderData: (anterior) => anterior,
    retry: 1,
    ...opcoes,
  });
}

/**
 * Texto de busca com espera.
 *
 * O valor imediato alimenta o campo (digitacao fluida) e o adiado alimenta a
 * consulta. Na primeira carga os dois ja nascem iguais, entao nao ha atraso.
 */
export function useBuscaAdiada(inicial = "", esperaMs = 320) {
  const [valor, setValor] = useState(inicial);
  const [adiado, setAdiado] = useState(inicial);
  const primeira = useRef(true);

  useEffect(() => {
    if (primeira.current) { primeira.current = false; return; }
    const t = window.setTimeout(() => setAdiado(valor), esperaMs);
    return () => window.clearTimeout(t);
  }, [valor, esperaMs]);

  return { valor, setValor, adiado };
}

/** Monta "/caminho?a=1&b=2" ignorando o que esta vazio. */
export function comParametros(base: string, params: Record<string, string | number | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

/** Invalida uma area inteira depois de gravar algo. */
export function useInvalidar() {
  const cliente = useQueryClient();
  return useMemo(
    () => (prefixo: string) => cliente.invalidateQueries({ queryKey: [prefixo] }),
    [cliente],
  );
}
