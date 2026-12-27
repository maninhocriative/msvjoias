/**
 * Tema do sistema (claro/escuro).
 *
 * Ordem de decisao: o que o usuario escolheu > preferencia do sistema > escuro.
 * A escolha fica no localStorage e e aplicada no <html data-theme>.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Theme = "dark" | "light";
export type ThemePreference = Theme | "system";

const CHAVE = "msvjoias:theme";

type ThemeContextValue = {
  /** tema que esta valendo agora */
  theme: Theme;
  /** o que o usuario escolheu, incluindo "system" */
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function lerPreferencia(): ThemePreference {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === "dark" || v === "light" || v === "system") return v;
  } catch {
    /* localStorage bloqueado: segue no padrao */
  }
  return "system";
}

function temaDoSistema(): Theme {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function resolver(p: ThemePreference): Theme {
  return p === "system" ? temaDoSistema() : p;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(lerPreferencia);
  const [theme, setTheme] = useState<Theme>(() => resolver(lerPreferencia()));

  // aplica no documento
  useEffect(() => {
    const raiz = document.documentElement;
    raiz.setAttribute("data-theme", theme);
    raiz.setAttribute("data-theme-transition", "");
    const t = window.setTimeout(() => raiz.removeAttribute("data-theme-transition"), 220);
    return () => window.clearTimeout(t);
  }, [theme]);

  // acompanha o sistema quando a preferencia for "system"
  useEffect(() => {
    if (preference !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const aoMudar = () => setTheme(temaDoSistema());
    mq.addEventListener("change", aoMudar);
    return () => mq.removeEventListener("change", aoMudar);
  }, [preference]);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    setTheme(resolver(p));
    try { localStorage.setItem(CHAVE, p); } catch { /* ignora */ }
  }, []);

  const toggle = useCallback(() => {
    setPreference(resolver(preference) === "dark" ? "light" : "dark");
  }, [preference, setPreference]);

  const valor = useMemo(
    () => ({ theme, preference, setPreference, toggle }),
    [theme, preference, setPreference, toggle],
  );

  return <ThemeContext.Provider value={valor}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme precisa estar dentro de <ThemeProvider>");
  return ctx;
}
