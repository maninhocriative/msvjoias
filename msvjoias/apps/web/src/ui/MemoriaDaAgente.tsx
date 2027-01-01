import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Field, Input } from "../ds/primitives";

/**
 * A memória da agente, aberta.
 *
 * Ele reclamou duas vezes: *"não vi nada na memória dela lá"*. O card dizia
 * "Memórias 8" e não havia onde clicar. Memória que não dá para abrir é
 * memória em que não dá para confiar — ele não consegue conferir o que ela
 * sabe, nem escrever o que quer que ela saiba.
 *
 * As gavetas são separadas de propósito. Juntar tudo numa lista só faz o
 * particular aparecer junto do operacional, e aí uma hora alguém mostra a
 * tela para outra pessoa.
 */

type Memoria = {
  id: string; tipo: string; conteudo: string; revisado: number;
  particular: boolean; valendo: boolean;
  ficha_tipo_nome: string | null; quem_disse_nome: string | null;
  created_at: string;
};
type Linha = { id: string; texto: string; created_at?: string };
type SobreEle = Linha & { tipo: string; como: string };
type Resumo = { id: string; tipo: string; dia: string; texto: string };
type Evolucao = { id: string; tipo: string; titulo: string; detalhe: string | null; resolvido: number };

type Tudo = {
  agente: { id: string; nome: string; atendeCliente: boolean };
  trava: { fechada: boolean; motivo: string | null; desde: string | null };
  memorias: Memoria[];
  diario: Linha[];
  sobreEle: SobreEle[];
  resumos: Resumo[];
  pendencias: { id: string; o_que: string; depende_de: string; situacao: string }[];
  evolucao: Evolucao[];
  tipos: { sobreEle: string[]; ficha: { id: string; nome: string }[] };
};

type Gaveta = "memorias" | "diario" | "sobreEle" | "resumos" | "evolucao";

const NOME: Record<Gaveta, string> = {
  memorias: "O que ela sabe",
  diario: "Diário de vocês",
  sobreEle: "Sobre você",
  resumos: "Dias e semanas",
  evolucao: "O que falhou",
};

export function MemoriaDaAgente({ agenteId, nome, onFechar, semTopo }: {
  agenteId: string; nome: string; onFechar: () => void;
  /** Dentro da página da agente o cabeçalho já existe acima: repetir vira ruído. */
  semTopo?: boolean;
}) {
  const qc = useQueryClient();
  const [gaveta, setGaveta] = useState<Gaveta>("memorias");
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [novo, setNovo] = useState("");
  const [novoTipo, setNovoTipo] = useState("gosto");

  const tudo = useQuery({
    queryKey: ["memoria", agenteId],
    queryFn: () => apiJson<Tudo>(`/agentes/${agenteId}/memoria`),
  });

  const mexer = useMutation({
    mutationFn: async (p: { metodo: string; caminho: string; corpo?: unknown }) =>
      apiJson<Tudo>(`/agentes/${agenteId}/memoria${p.caminho}`, {
        method: p.metodo,
        ...(p.corpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(p.corpo) } : {}),
      }),
    onSuccess: () => {
      setEditando(null); setRascunho(""); setNovo("");
      void qc.invalidateQueries({ queryKey: ["memoria", agenteId] });
      void qc.invalidateQueries({ queryKey: ["agentes"] });
    },
  });

  const d = tudo.data;
  if (tudo.isLoading) return <div className="mem-tela"><p>Abrindo…</p></div>;
  if (!d) return <div className="mem-tela"><p>Não consegui abrir a memória dela.</p></div>;

  const quantos: Record<Gaveta, number> = {
    memorias: d.memorias.length, diario: d.diario.length,
    sobreEle: d.sobreEle.length, resumos: d.resumos.length,
    evolucao: d.evolucao.filter((e) => !e.resolvido).length,
  };

  /** Apagar o que é particular pergunta antes. O servidor também confere. */
  const esquecer = (gav: string, id: string, particular: boolean) => {
    const seguir = !particular || window.confirm(
      "Isso é só de vocês dois e não volta depois de apagado. Confirma?",
    );
    if (seguir) mexer.mutate({ metodo: "DELETE", caminho: `/${gav}/${id}?confirmo=sim` });
  };

  return (
    <div className="mem-tela">
      {semTopo ? null : (
      <header className="mem-topo">
        <div>
          <strong><BookOpen size={15} /> Memória da {nome}</strong>
          {d.trava.fechada ? (
            <Badge tone="aviso" dot>
              <Lock size={11} /> trava fechada — ela não está lendo o que é de vocês
            </Badge>
          ) : null}
        </div>
        <Button size="sm" icon={<X size={14} />} onClick={onFechar}>Fechar</Button>
      </header>
      )}

      {/* Com a trava fechada, o aviso tem de aparecer de qualquer jeito:
        * sem ele, parece que a memória sumiu. */}
      {semTopo && d.trava.fechada ? (
        <Badge tone="aviso" dot>
          <Lock size={11} /> trava fechada — ela não está lendo o que é de vocês
        </Badge>
      ) : null}

      <nav className="mem-abas">
        {(Object.keys(NOME) as Gaveta[]).map((g) => (
          <button
            key={g}
            type="button"
            className={g === gaveta ? "mem-aba ativa" : "mem-aba"}
            onClick={() => setGaveta(g)}
          >
            {NOME[g]} <span>{quantos[g]}</span>
          </button>
        ))}
      </nav>

      <div className="mem-lista">
        {gaveta === "memorias" ? (
          <>
            <div className="mem-novo">
              <Field label="Escrever algo que ela precisa saber" hint="Entra valendo: foi você quem escreveu.">
                <Input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Ex: a loja fecha domingo" />
              </Field>
              <Button
                size="sm" variant="primary" icon={<Plus size={13} />}
                disabled={!novo.trim()} loading={mexer.isPending}
                onClick={() => mexer.mutate({ metodo: "POST", caminho: "/memoria", corpo: { texto: novo.trim(), tipo: "fato" } })}
              >
                Guardar
              </Button>
            </div>

            {d.memorias.map((m) => (
              <article key={m.id} className={m.particular ? "mem-item particular" : "mem-item"}>
                <div className="mem-item-marcas">
                  <Badge tone={m.revisado ? "ok" : "neutro"}>{m.revisado ? "valendo" : "esperando você"}</Badge>
                  {m.particular ? <Badge tone="aviso"><Lock size={10} /> só de vocês</Badge> : null}
                  {m.ficha_tipo_nome ? <Badge tone="neutro">{m.ficha_tipo_nome}</Badge> : null}
                  {m.quem_disse_nome ? <small>disse: {m.quem_disse_nome}</small> : null}
                  {!m.valendo ? <Badge tone="neutro">já mudou</Badge> : null}
                </div>

                {editando === m.id ? (
                  <>
                    <textarea className="ds-input" rows={3} value={rascunho} onChange={(e) => setRascunho(e.target.value)} />
                    <div className="mem-item-acoes">
                      <Button size="sm" onClick={() => setEditando(null)}>Cancelar</Button>
                      <Button size="sm" variant="primary" icon={<Check size={13} />}
                        onClick={() => mexer.mutate({ metodo: "PUT", caminho: `/memoria/${m.id}`, corpo: { texto: rascunho } })}>
                        Guardar
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>{m.conteudo}</p>
                    <div className="mem-item-acoes">
                      {!m.revisado ? (
                        <Button size="sm" variant="primary" icon={<Check size={13} />}
                          onClick={() => mexer.mutate({ metodo: "PUT", caminho: `/memoria/${m.id}`, corpo: { revisado: true } })}>
                          Deixar valer
                        </Button>
                      ) : null}
                      <Button size="sm" icon={<Pencil size={13} />}
                        onClick={() => { setEditando(m.id); setRascunho(m.conteudo); }}>
                        Corrigir
                      </Button>
                      <Button size="sm" icon={<Trash2 size={13} />}
                        onClick={() => esquecer("memoria", m.id, m.particular)}>
                        Esquecer
                      </Button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </>
        ) : null}

        {gaveta === "diario" ? (
          d.diario.length ? d.diario.map((l) => (
            <article key={l.id} className="mem-item particular">
              <div className="mem-item-marcas">
                <Badge tone="aviso"><Lock size={10} /> só de vocês</Badge>
                <small>{String(l.created_at ?? "").slice(0, 10)}</small>
              </div>
              <p>{l.texto}</p>
              <div className="mem-item-acoes">
                {/* O texto antigo não é reescrito: a correção vira nota com a
                  * data, e o original continua lá. É a Regra 2. */}
                <Button size="sm" icon={<Pencil size={13} />}
                  onClick={() => { setEditando(l.id); setRascunho(""); }}>
                  Acrescentar nota
                </Button>
                <Button size="sm" icon={<Trash2 size={13} />}
                  onClick={() => esquecer("diario", l.id, true)}>
                  Esquecer
                </Button>
              </div>
              {editando === l.id ? (
                <>
                  <textarea className="ds-input" rows={2} placeholder="O que corrigir. O texto de cima não muda."
                    value={rascunho} onChange={(e) => setRascunho(e.target.value)} />
                  <div className="mem-item-acoes">
                    <Button size="sm" onClick={() => setEditando(null)}>Cancelar</Button>
                    <Button size="sm" variant="primary"
                      onClick={() => mexer.mutate({ metodo: "PUT", caminho: `/diario/${l.id}`, corpo: { texto: rascunho } })}>
                      Acrescentar
                    </Button>
                  </div>
                </>
              ) : null}
            </article>
          )) : <p className="mem-vazio">Nada ainda. O diário enche quando vocês conversarem.</p>
        ) : null}

        {gaveta === "sobreEle" ? (
          <>
            <div className="mem-novo">
              <Field label="O que ela precisa saber sobre você">
                <Input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Ex: não gosto de ser acordado cedo" />
              </Field>
              <select className="ds-input" value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)}>
                {d.tipos.sobreEle.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <Button size="sm" variant="primary" icon={<Plus size={13} />} disabled={!novo.trim()}
                onClick={() => mexer.mutate({ metodo: "POST", caminho: "/sobre-ele", corpo: { texto: novo.trim(), tipo: novoTipo } })}>
                Guardar
              </Button>
            </div>

            {d.sobreEle.map((l) => (
              <article key={l.id} className="mem-item">
                <div className="mem-item-marcas">
                  <Badge tone="neutro">{l.tipo}</Badge>
                  <small>{l.como === "disse" ? "você disse" : "ela percebeu"}</small>
                </div>
                <p>{l.texto}</p>
                <div className="mem-item-acoes">
                  <Button size="sm" icon={<Trash2 size={13} />} onClick={() => esquecer("sobre-ele", l.id, false)}>
                    Esquecer
                  </Button>
                </div>
              </article>
            ))}
            {!d.sobreEle.length ? <p className="mem-vazio">Ela ainda não aprendeu nada sobre você. Escreva aí em cima.</p> : null}
          </>
        ) : null}

        {gaveta === "resumos" ? (
          d.resumos.length ? d.resumos.map((r) => (
            <article key={r.id} className="mem-item">
              <div className="mem-item-marcas">
                <Badge tone="neutro">{r.tipo}</Badge><small>{r.dia}</small>
              </div>
              <p>{r.texto}</p>
            </article>
          )) : <p className="mem-vazio">Os resumos começam quando vocês voltarem a conversar.</p>
        ) : null}

        {gaveta === "evolucao" ? (
          d.evolucao.length ? d.evolucao.map((e) => (
            <article key={e.id} className="mem-item">
              <div className="mem-item-marcas">
                <Badge tone={e.tipo === "aprendi" ? "ok" : "aviso"}>{e.tipo.replace("_", " ")}</Badge>
              </div>
              <p><strong>{e.titulo}</strong></p>
              {e.detalhe ? <p>{e.detalhe}</p> : null}
            </article>
          )) : <p className="mem-vazio">Nada falhou ainda — ou ela ainda não reparou.</p>
        ) : null}
      </div>

      {mexer.error ? <p className="mem-erro">{mexer.error.message}</p> : null}
    </div>
  );
}
