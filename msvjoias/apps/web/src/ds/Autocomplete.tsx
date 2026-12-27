/**
 * Campo com sugestao enquanto digita.
 *
 * Usado para achar cliente (por nome ou numero) e produto (por nome ou SKU),
 * em vez de digitacao livre — digitar solto deixava registrar produto que nao
 * existe e preco diferente do catalogo.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import { apiJson } from "../api/client";

export type Sugestao = {
  id: string;
  titulo: string;
  subtitulo?: string;
  detalhe?: string;
  dados: any;
};

export function Autocomplete({
  valor, onChange, onEscolher, buscar, placeholder, autoFocus, inputMode,
}: {
  valor: string;
  onChange: (v: string) => void;
  onEscolher: (s: Sugestao) => void;
  /** recebe o termo e devolve as sugestoes */
  buscar: (termo: string) => Promise<Sugestao[]>;
  placeholder?: string;
  autoFocus?: boolean;
  inputMode?: "text" | "tel" | "numeric";
}) {
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [aberto, setAberto] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [marcado, setMarcado] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  const escolheuAgora = useRef(false);

  useEffect(() => {
    // acabou de escolher: nao reabrir a lista com o texto preenchido
    if (escolheuAgora.current) { escolheuAgora.current = false; return; }
    const termo = valor.trim();
    if (termo.length < 2) { setSugestoes([]); setAberto(false); return; }

    let cancelado = false;
    const t = window.setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await buscar(termo);
        if (!cancelado) { setSugestoes(r); setAberto(r.length > 0); setMarcado(0); }
      } catch {
        if (!cancelado) { setSugestoes([]); setAberto(false); }
      } finally {
        if (!cancelado) setBuscando(false);
      }
    }, 260);

    return () => { cancelado = true; window.clearTimeout(t); };
  }, [valor, buscar]);

  // fecha ao clicar fora
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);

  function escolher(s: Sugestao) {
    escolheuAgora.current = true;
    setAberto(false);
    setSugestoes([]);
    onEscolher(s);
  }

  return (
    <div className="ds-auto" ref={caixa}>
      <div className="ds-auto-campo">
        <Search size={15} />
        <input
          autoComplete="off"
          autoFocus={autoFocus}
          inputMode={inputMode}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => { if (sugestoes.length) setAberto(true); }}
          onKeyDown={(e) => {
            if (!aberto || !sugestoes.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setMarcado((i) => (i + 1) % sugestoes.length); }
            if (e.key === "ArrowUp") { e.preventDefault(); setMarcado((i) => (i - 1 + sugestoes.length) % sugestoes.length); }
            if (e.key === "Enter") { e.preventDefault(); escolher(sugestoes[marcado]); }
            if (e.key === "Escape") setAberto(false);
          }}
          placeholder={placeholder}
          spellCheck={false}
          value={valor}
        />
        {buscando ? <Loader2 className="ds-spin" size={14} /> : null}
      </div>

      {aberto ? (
        <ul className="ds-auto-lista" role="listbox">
          {sugestoes.map((s, i) => (
            <li key={s.id}>
              <button
                data-marcado={i === marcado}
                onClick={() => escolher(s)}
                onMouseEnter={() => setMarcado(i)}
                type="button"
              >
                <span className="ds-auto-titulo">{s.titulo}</span>
                {s.subtitulo ? <span className="ds-auto-sub">{s.subtitulo}</span> : null}
                {s.detalhe ? <span className="ds-auto-detalhe">{s.detalhe}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Busca clientes por nome ou número. */
export async function buscarClientes(termo: string): Promise<Sugestao[]> {
  const r = await apiJson<{ clientes: any[] }>(`/customers?q=${encodeURIComponent(termo)}&limit=8`);
  return (r.clientes ?? []).map((c) => ({
    id: c.id,
    titulo: c.name || "Sem nome",
    subtitulo: formatar(c.phone),
    detalhe: c.city ?? undefined,
    dados: c,
  }));
}

/** Busca produtos por nome ou SKU. */
export async function buscarProdutos(termo: string): Promise<Sugestao[]> {
  const r = await apiJson<{ produtos: any[] }>(`/catalog/products?q=${encodeURIComponent(termo)}&limit=8&situacao=ativo`);
  return (r.produtos ?? []).map((p) => ({
    id: p.id,
    titulo: p.name,
    subtitulo: p.sku,
    detalhe: (p.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
    dados: p,
  }));
}

function formatar(bruto: string): string {
  const d = String(bruto ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const resto = d.slice(4);
    return `(${d.slice(2, 4)}) ${resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4)}-${resto.slice(-4)}`;
  }
  return d;
}
