import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Lock, Pencil, Plus, Trash2, Unlock } from "lucide-react";
import { API_URL, apiFetch } from "../api/client";
import { Badge, Button, Field, Input } from "../ds/primitives";

/**
 * A memória da agente.
 *
 * Segunda volta, com o que ele apontou:
 *
 * - **Demorava ao abrir.** Agora tem esqueleto: a estrutura aparece na hora
 *   e o conteúdo entra depois. Tela branca esperando parece travada.
 * - **Só dava para clicar em "Corrigir".** Os botões estavam um por cima do
 *   outro; agora cada um tem a sua área.
 * - **Não dava para ler o texto inteiro.** Clicar no item abre.
 * - **O que é de vocês dois não tinha senha.** Agora tem, e o servidor não
 *   manda o conteúdo sem ela -- não é a tela que esconde.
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
type Assunto = { id: string; titulo: string; falta: string | null; situacao: string; updated_at: string };

type Tudo = {
  agente: { id: string; nome: string };
  particular: { trancada: boolean; aberta: boolean };
  trava: { fechada: boolean };
  memorias: Memoria[];
  diario: Linha[];
  sobreEle: SobreEle[];
  resumos: Resumo[];
  evolucao: Evolucao[];
  assuntos: Assunto[];
  /** Quantas a tranca esta escondendo agora. 0 com ela aberta. */
  escondidasPelaTranca?: number;
  tipos: { sobreEle: string[] };
};

type Gaveta = "memorias" | "diario" | "sobreEle" | "assuntos" | "resumos" | "evolucao";

const NOME: Record<Gaveta, string> = {
  memorias: "O que ela sabe",
  diario: "Diário de vocês",
  sobreEle: "Sobre você",
  assuntos: "O que está andando",
  resumos: "Dias e semanas",
  evolucao: "O que falhou",
};
/** As gavetas que só abrem com a senha. */
const PARTICULARES = new Set<Gaveta>(["diario", "sobreEle"]);

/**
 * Um item da lista: clicar abre, e os botões ficam embaixo quando aberto.
 *
 * Fica FORA do componente de propósito. Declarado dentro, ele ganha
 * identidade nova a cada render -- e o React desmonta e remonta a lista
 * inteira a cada tecla digitada no campo de cima. Era o segundo motivo da
 * lentidão.
 */
function Item({ aberto, onAbrir, marcas, texto, acoes, particular }: {
  aberto: boolean; onAbrir: () => void;
  marcas: ReactNode; texto: string; acoes?: ReactNode; particular?: boolean;
}) {
  return (
    <article className={`mem-item${particular ? " particular" : ""}${aberto ? " aberto" : ""}`}>
      <button type="button" className="mem-item-cabeca" onClick={onAbrir}>
        <span className="mem-item-seta">
          {aberto ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </span>
        <span className="mem-item-corpo">
          <span className="mem-item-marcas">{marcas}</span>
          <span className={aberto ? "mem-item-texto" : "mem-item-texto curto"}>{texto}</span>
        </span>
      </button>
      {aberto && acoes ? <div className="mem-item-acoes">{acoes}</div> : null}
    </article>
  );
}

/**
 * O PASSE fica só nesta aba do navegador, nunca gravado.
 *
 * Não é a senha dele: é um bilhete curto que o servidor devolveu depois
 * de confirmar a senha com o Supabase. A senha de admin passa por aqui
 * uma vez e não volta mais.
 */
let passeDaSessao = "";

export function MemoriaDaAgente({ agenteId, nome }: { agenteId: string; nome: string }) {
  const qc = useQueryClient();
  const [gaveta, setGaveta] = useState<Gaveta>("memorias");
  const [aberto, setAberto] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [novo, setNovo] = useState("");
  const [novoTipo, setNovoTipo] = useState("gosto");
  const [senha, setSenha] = useState("");
  const [erroSenha, setErroSenha] = useState<string | null>(null);


  /**
   * Usa o `apiFetch` do sistema, e só acrescenta a senha.
   *
   * Eu tinha trocado por um `fetch` cru para poder pôr o cabeçalho da
   * senha, e perdi junto a autenticação: este sistema manda `Bearer` do
   * Supabase, não cookie. A tela passou a receber 401, o React tentava de
   * novo três vezes, e ficava rodando -- foi o travamento que ele sentiu.
   */
  const chamar = async (caminho: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    if (passeDaSessao) headers.set("x-passe-particular", passeDaSessao);

    const r = await apiFetch(`${API_URL}${caminho}`, { ...init, headers });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((corpo as any)?.error ?? `Falhou (${r.status})`);
    return corpo as Tudo;
  };

  const tudo = useQuery({
    queryKey: ["memoria", agenteId],
    queryFn: () => chamar(`/agentes/${agenteId}/memoria`),
    staleTime: 10_000,
    /* Uma tentativa. Três com espera deixam a tela rodando por segundos
     * quando a falha é de autorização, que não melhora tentando de novo. */
    retry: 1,
  });

  const mexer = useMutation({
    mutationFn: (p: { metodo: string; caminho: string; corpo?: unknown }) =>
      chamar(`/agentes/${agenteId}/memoria${p.caminho}`, {
        method: p.metodo,
        ...(p.corpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(p.corpo) } : {}),
      }),
    onSuccess: () => {
      setEditando(null); setRascunho(""); setNovo("");
      void qc.invalidateQueries({ queryKey: ["memoria", agenteId] });
      void qc.invalidateQueries({ queryKey: ["agentes"] });
    },
  });

  /**
   * Ele digita a SENHA DO SISTEMA, a mesma com que entra.
   *
   * O servidor não a guarda: pergunta ao Supabase se é dele e devolve um
   * passe curto. Daqui para frente vai o passe, não a senha -- que é o
   * que impede ela de passear por log e cabeçalho a cada pedido.
   */
  const destrancar = useMutation({
    mutationFn: async (s: string) => {
      const r = await apiFetch(`${API_URL}/memoria/senha`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ senha: s }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((c as any)?.error ?? "Senha errada.");
      return String((c as any)?.passe ?? "");
    },
    onSuccess: (passe) => {
      passeDaSessao = passe;
      setSenha(""); setErroSenha(null);
      void qc.invalidateQueries({ queryKey: ["memoria", agenteId] });
    },
    onError: (e) => setErroSenha(e instanceof Error ? e.message : "Senha errada."),
  });

  /** Fecha agora, sem esperar vencer: ele larga o computador e tranca. */
  const fechar = useMutation({
    mutationFn: async () => {
      await apiFetch(`${API_URL}/memoria/senha`, { method: "DELETE" });
    },
    onSuccess: () => {
      passeDaSessao = "";
      void qc.invalidateQueries({ queryKey: ["memoria", agenteId] });
    },
  });

  /* O ESQUELETO. A estrutura aparece na hora; o conteúdo entra depois.
   * Tela branca esperando parece travada. */
  if (tudo.isLoading) {
    return (
      <div className="mem">
        <nav className="ag-abas">
          {(Object.keys(NOME) as Gaveta[]).map((g) => (
            <span key={g} className="ag-aba esqueleto">{NOME[g]}</span>
          ))}
        </nav>
        <div className="mem-lista">
          {[0, 1, 2].map((i) => <div key={i} className="mem-item esqueleto" />)}
        </div>
      </div>
    );
  }

  const d = tudo.data;
  if (!d) {
    return (
      <div className="mem">
        <p className="mem-vazio">Não consegui abrir a memória dela. {tudo.error instanceof Error ? tudo.error.message : ""}</p>
      </div>
    );
  }

  const trancada = d.particular.trancada && !d.particular.aberta;
  const quantos: Record<Gaveta, number> = {
    memorias: d.memorias.length, diario: d.diario.length,
    sobreEle: d.sobreEle.length, resumos: d.resumos.length,
    assuntos: (d.assuntos ?? []).filter((a) => a.situacao === "aberto").length,
    evolucao: d.evolucao.filter((e) => !e.resolvido).length,
  };

  const esquecer = (gav: string, id: string, particular: boolean) => {
    const seguir = !particular || window.confirm(
      "Isso é só de vocês dois e não volta depois de apagado. Confirma?",
    );
    if (seguir) mexer.mutate({ metodo: "DELETE", caminho: `/${gav}/${id}?confirmo=sim` });
  };

  return (
    <div className="mem">
      <nav className="ag-abas">
        {(Object.keys(NOME) as Gaveta[]).map((g) => (
          <button
            key={g}
            type="button"
            className={g === gaveta ? "ag-aba ativa" : "ag-aba"}
            onClick={() => setGaveta(g)}
          >
            {PARTICULARES.has(g) && trancada ? <Lock size={11} /> : null}
            {NOME[g]}
            <span className="ag-aba-conta">{PARTICULARES.has(g) && trancada ? "—" : quantos[g]}</span>
          </button>
        ))}
      </nav>

      {/* NÃO HÁ MAIS SENHA PRÓPRIA.
        *
        * Antes, sem senha criada a gaveta ficava ABERTA — e ele nunca criou
        * uma, então o diário esteve aberto esse tempo todo. Pedido dele em
        * 01/01: a chave é a mesma com que ele entra no sistema. Uma senha a
        * menos para lembrar, e uma a menos para esquecer. */}

      {/* O TOPO DIZ 8 E A LISTA MOSTRA 2.
        *
        * Visto na tela dele em 02/01. As outras estavam atras da tranca, e
        * nada dizia isso. Numero que nao bate com o que a pessoa ve, sem
        * explicacao, faz ela achar que o sistema perdeu coisa. */}
      {gaveta === "memorias" && (d.escondidasPelaTranca ?? 0) > 0 ? (
        <p className="mem-aviso">
          <Lock size={13} /> Mais {d.escondidasPelaTranca}
          {d.escondidasPelaTranca === 1 ? " memória é só de vocês" : " memórias são só de vocês"}
          {" "}e aparecem quando você abrir a gaveta com a sua senha.
        </p>
      ) : null}

      {d.trava.fechada ? (
        <p className="mem-aviso">
          <Lock size={13} /> A trava de segurança está fechada: ela não está lendo o que é de vocês.
        </p>
      ) : null}

      {/* A GAVETA TRANCADA. O conteúdo nem chega aqui: o servidor não manda
        * sem a senha. Esconder na tela deixaria o dado viajar. */}
      {PARTICULARES.has(gaveta) && trancada ? (
        <div className="mem-tranca">
          <Lock size={22} />
          <strong>Isto é só de vocês dois</strong>
          <p>
            Digite a <strong>sua senha do sistema</strong>, a mesma com que você
            entra. Ela não fica guardada em lugar nenhum: o servidor só pergunta
            se é sua, e a gaveta abre por 30 minutos.
          </p>
          <form
            onSubmit={(e) => { e.preventDefault(); destrancar.mutate(senha); }}
            className="mem-tranca-form"
          >
            <Input
              type="password" autoComplete="off" placeholder="Sua senha do sistema"
              value={senha} onChange={(e) => setSenha(e.target.value)}
            />
            <Button
              variant="primary" icon={<Unlock size={14} />}
              loading={destrancar.isPending} disabled={!senha}
              onClick={() => destrancar.mutate(senha)}
            >
              Abrir
            </Button>
          </form>
          {erroSenha ? <p className="mem-erro">{erroSenha}</p> : null}
          {/* A SENHA PODE TER DADO CERTO E A TELA NAO SABER.
            *
            * Foi o que aconteceu: o servidor aceitou a senha e devolveu o
            * passe, mas a busca seguinte morreu no preflight do navegador.
            * O React guarda o dado anterior, entao esta mesma tranca era
            * redesenhada sem uma palavra -- "a senha nem entra".
            *
            * Agora, se a senha passou e a busca falhou, ele le isso. */}
          {!erroSenha && destrancar.isSuccess && tudo.isError ? (
            <p className="mem-erro">
              A senha foi aceita, mas nao consegui buscar a gaveta:{" "}
              {tudo.error instanceof Error ? tudo.error.message : "falha de rede"}.
              {" "}Recarregue a pagina; se repetir, me diga esta frase.
            </p>
          ) : null}
        </div>
      ) : null}

      {d.particular.aberta && PARTICULARES.has(gaveta) ? (
        <p className="mem-aviso aberta">
          <Unlock size={13} /> Gaveta aberta por 30 minutos.
          <button type="button" className="mem-aviso-acao" onClick={() => fechar.mutate()}>
            Fechar agora
          </button>
        </p>
      ) : null}

      {!(PARTICULARES.has(gaveta) && trancada) ? (
        <div className="mem-lista">
          {gaveta === "memorias" ? (
            <>
              <form
                className="mem-novo"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (novo.trim()) mexer.mutate({ metodo: "POST", caminho: "/memoria", corpo: { texto: novo.trim(), tipo: "fato" } });
                }}
              >
                <Field label="Escrever algo que ela precisa saber" hint="Entra valendo: foi você quem escreveu.">
                  <Input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Ex: a loja fecha domingo" />
                </Field>
                <Button variant="primary" icon={<Plus size={14} />} disabled={!novo.trim()} loading={mexer.isPending}>
                  Guardar
                </Button>
              </form>

              {d.memorias.map((m) => (
                <Item key={m.id} aberto={aberto === m.id} onAbrir={() => setAberto(aberto === m.id ? null : m.id)}
                  particular={m.particular}
                  texto={m.conteudo}
                  marcas={
                    <>
                      <Badge tone={m.revisado ? "ok" : "neutro"}>{m.revisado ? "valendo" : "esperando você"}</Badge>
                      {m.particular ? <Badge tone="aviso"><Lock size={10} /> só de vocês</Badge> : null}
                      {m.ficha_tipo_nome ? <Badge tone="neutro">{m.ficha_tipo_nome}</Badge> : null}
                      {!m.valendo ? <Badge tone="neutro">já mudou</Badge> : null}
                    </>
                  }
                  acoes={
                    editando === m.id ? (
                      <>
                        <textarea className="ds-input" rows={4} value={rascunho} onChange={(e) => setRascunho(e.target.value)} />
                        <div className="mem-botoes">
                          <Button size="sm" onClick={() => setEditando(null)}>Cancelar</Button>
                          <Button size="sm" variant="primary" icon={<Check size={13} />}
                            onClick={() => mexer.mutate({ metodo: "PUT", caminho: `/memoria/${m.id}`, corpo: { texto: rascunho } })}>
                            Guardar
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="mem-botoes">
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
                    )
                  }
                />
              ))}
              {!d.memorias.length ? <p className="mem-vazio">Nada ainda. Escreva aí em cima.</p> : null}
            </>
          ) : null}

          {gaveta === "diario" ? (
            d.diario.length ? d.diario.map((l) => (
              <Item key={l.id} aberto={aberto === l.id} onAbrir={() => setAberto(aberto === l.id ? null : l.id)} particular texto={l.texto}
                marcas={<>
                  <Badge tone="aviso"><Lock size={10} /> só de vocês</Badge>
                  <small>{String(l.created_at ?? "").slice(0, 10)}</small>
                </>}
                acoes={
                  editando === l.id ? (
                    <>
                      <textarea className="ds-input" rows={3}
                        placeholder="O que corrigir. O texto de cima não muda — isto entra como nota, com a data."
                        value={rascunho} onChange={(e) => setRascunho(e.target.value)} />
                      <div className="mem-botoes">
                        <Button size="sm" onClick={() => setEditando(null)}>Cancelar</Button>
                        <Button size="sm" variant="primary"
                          onClick={() => mexer.mutate({ metodo: "PUT", caminho: `/diario/${l.id}`, corpo: { texto: rascunho } })}>
                          Acrescentar
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="mem-botoes">
                      <Button size="sm" icon={<Pencil size={13} />}
                        onClick={() => { setEditando(l.id); setRascunho(""); }}>
                        Acrescentar nota
                      </Button>
                      <Button size="sm" icon={<Trash2 size={13} />} onClick={() => esquecer("diario", l.id, true)}>
                        Esquecer
                      </Button>
                    </div>
                  )
                }
              />
            )) : <p className="mem-vazio">Nada ainda. O diário enche quando vocês conversarem.</p>
          ) : null}

          {gaveta === "sobreEle" ? (
            <>
              <form
                className="mem-novo"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (novo.trim()) mexer.mutate({ metodo: "POST", caminho: "/sobre-ele", corpo: { texto: novo.trim(), tipo: novoTipo } });
                }}
              >
                <Field label="O que ela precisa saber sobre você">
                  <Input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Ex: não gosto de ser acordado cedo" />
                </Field>
                <Field label="Tipo">
                  <select className="ds-input" value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)}>
                    {(d.tipos?.sobreEle ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </Field>
                <Button variant="primary" icon={<Plus size={14} />} disabled={!novo.trim()} loading={mexer.isPending}>
                  Guardar
                </Button>
              </form>

              {d.sobreEle.map((l) => (
                <Item key={l.id} aberto={aberto === l.id} onAbrir={() => setAberto(aberto === l.id ? null : l.id)} texto={l.texto}
                  marcas={<>
                    <Badge tone="neutro">{l.tipo}</Badge>
                    <small>{l.como === "disse" ? "você disse" : "ela percebeu"}</small>
                  </>}
                  acoes={
                    <div className="mem-botoes">
                      <Button size="sm" icon={<Trash2 size={13} />} onClick={() => esquecer("sobre-ele", l.id, false)}>
                        Esquecer
                      </Button>
                    </div>
                  }
                />
              ))}
              {!d.sobreEle.length ? <p className="mem-vazio">Ela ainda não aprendeu nada sobre você. Escreva aí em cima.</p> : null}
            </>
          ) : null}

          {/* O assunto aberto entra na leitura dela TODA VEZ. Por isso o
              botão principal aqui é FECHAR, e não esquecer: assunto velho
              aberto guia a conversa para onde ninguém mais está. */}
          {gaveta === "assuntos" ? (
            (d.assuntos ?? []).length ? (d.assuntos ?? []).map((a) => (
              <Item
                key={a.id}
                aberto={aberto === a.id}
                onAbrir={() => setAberto(aberto === a.id ? null : a.id)}
                texto={`${a.titulo}${a.falta ? `\nFalta: ${a.falta}` : ""}`}
                marcas={<>
                  <Badge tone={a.situacao === "aberto" ? "destaque" : "neutro"}>
                    {a.situacao === "aberto" ? "andando" : a.situacao}
                  </Badge>
                  <small>mexido em {String(a.updated_at).slice(0, 10)}</small>
                </>}
                acoes={
                  <div className="mem-botoes">
                    {a.situacao === "aberto" ? (
                      <Button
                        size="sm"
                        icon={<Check size={13} />}
                        onClick={() => mexer.mutate({
                          metodo: "PUT", caminho: `/assunto/${a.id}`, corpo: { situacao: "concluido" },
                        })}
                      >
                        Já acabou
                      </Button>
                    ) : null}
                    <Button size="sm" icon={<Trash2 size={13} />} onClick={() => esquecer("assunto", a.id, false)}>
                      Esquecer
                    </Button>
                  </div>
                }
              />
            )) : <p className="mem-vazio">Nada atravessando os dias agora. Quando algo voltar em mais de uma conversa, ela anota aqui.</p>
          ) : null}
          {gaveta === "resumos" ? (
            d.resumos.length ? d.resumos.map((r) => (
              <Item key={r.id} aberto={aberto === r.id} onAbrir={() => setAberto(aberto === r.id ? null : r.id)} texto={r.texto}
                marcas={<><Badge tone="neutro">{r.tipo}</Badge><small>{r.dia}</small></>} />
            )) : <p className="mem-vazio">Os resumos começam quando vocês voltarem a conversar.</p>
          ) : null}

          {gaveta === "evolucao" ? (
            d.evolucao.length ? d.evolucao.map((e) => (
              <Item key={e.id} aberto={aberto === e.id} onAbrir={() => setAberto(aberto === e.id ? null : e.id)} texto={`${e.titulo}${e.detalhe ? `\n${e.detalhe}` : ""}`}
                marcas={<Badge tone={e.tipo === "aprendi" ? "ok" : "aviso"}>{e.tipo.replace("_", " ")}</Badge>} />
            )) : <p className="mem-vazio">Nada falhou ainda — ou ela ainda não reparou.</p>
          ) : null}
        </div>
      ) : null}

      {mexer.error ? <p className="mem-erro">{mexer.error.message}</p> : null}
    </div>
  );
}
