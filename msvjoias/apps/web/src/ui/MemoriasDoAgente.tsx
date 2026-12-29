/**
 * O que o agente sabe.
 *
 * A Luna não responde sozinha: quem escreve é o ChatGPT, pelo conector. Para
 * ele escrever COMO ela, lê daqui a persona, as regras e os fatos antes de
 * cada mensagem. Esta tela é onde se decide o que a loja promete — por isso
 * só administrador chega nela.
 */
import { useEffect, useState } from "react";
import { BookOpen, Check, KeyRound, Loader2, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { apiJson } from "../api/client";
import { Button } from "../ds/primitives";

type Memoria = {
  id: string;
  tipo: "fato" | "regra" | "aprendizado" | "cliente";
  conteudo: string;
  customer_id: string | null;
  cliente_nome: string | null;
  origem: "pessoa" | "agente";
  revisado: number;
  interno: number;
  fundamental: number;
  created_at: string;
};

const ROTULO: Record<Memoria["tipo"], string> = {
  regra: "Regra",
  fato: "Fato da loja",
  cliente: "Sobre um cliente",
  aprendizado: "Aprendeu atendendo",
};

const EXPLICA: Record<Memoria["tipo"], string> = {
  regra: "O que ela NÃO pode fazer. É o que impede a IA de prometer o que a loja não cumpre.",
  fato: "O que é verdade sobre a loja: endereço, horário, pagamento, prazo, garantia.",
  cliente: "Sobre uma pessoa específica. Ela lê ao abrir a conversa.",
  aprendizado: "O que ela anotou sozinha. Precisa da sua revisão antes de valer.",
};

export function MemoriasDoAgente({ agenteId, agenteNome, onFechar }: {
  agenteId: string; agenteNome: string; onFechar: () => void;
}) {
  const [memorias, setMemorias] = useState<Memoria[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tipoNovo, setTipoNovo] = useState<"fato" | "regra">("fato");
  const [texto, setTexto] = useState("");
  const [interno, setInterno] = useState(false);
  const [fundamental, setFundamental] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true);
    try {
      const r = await apiJson<{ memorias: Memoria[] }>(`/agentes/${agenteId}/memorias`);
      setMemorias(r.memorias ?? []);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { void carregar(); /* eslint-disable-next-line */ }, [agenteId]);

  async function acrescentar() {
    if (!texto.trim()) return;
    setSalvando(true);
    try {
      await apiJson(`/agentes/${agenteId}/memorias`, {
        method: "POST",
        body: JSON.stringify({ tipo: tipoNovo, conteudo: texto, interno, fundamental }),
      });
      setTexto("");
      setInterno(false);
      setFundamental(false);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar");
    } finally {
      setSalvando(false);
    }
  }

  async function mudar(id: string, corpo: object) {
    await apiJson(`/agentes/memorias/${id}`, { method: "PATCH", body: JSON.stringify(corpo) });
    await carregar();
  }

  async function apagar(id: string, ehFundamental = false) {
    /* Esta é a única confirmação da tela, e é por um motivo: apagar o
     * vínculo faz a agente tratar qualquer pessoa como trata o dono. */
    if (ehFundamental && !confirm(
      "Apagar isto faz a agente deixar de reconhecer quem você é — ela passa a tratar " +
      "qualquer pessoa como trata você. Tem certeza?",
    )) return;

    await apiJson(`/agentes/memorias/${id}${ehFundamental ? "?confirmo=sim" : ""}`, { method: "DELETE" });
    await carregar();
  }

  async function verPrompt() {
    const r = await apiJson<{ texto: string }>(`/agentes/${agenteId}/prompt`);
    setPrompt(r.texto);
  }

  const fundamentais = memorias.filter((m) => m.fundamental === 1);
  const aRevisar = memorias.filter((m) => m.revisado === 0 && !m.fundamental);
  const valendo = memorias.filter((m) => m.revisado === 1 && !m.fundamental);
  const porTipo = (t: Memoria["tipo"]) => valendo.filter((m) => m.tipo === t);

  return (
    <div className="modal-fundo" onClick={onFechar}>
      <div className="modal-caixa mem-caixa" onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <div className="modal-pessoa">
            <div>
              <strong>O que {agenteNome} sabe</strong>
              <small>O conector lê isto antes de escrever ao cliente</small>
            </div>
          </div>
          <button type="button" className="hub-fechar" aria-label="Fechar" onClick={onFechar}>×</button>
        </header>

        <div className="modal-corpo">
          {erro ? <p className="hub-card-status" data-tone="erro">{erro}</p> : null}

          {fundamentais.length > 0 ? (
            <section className="mem-fundamental">
              <h4><KeyRound size={15} /> Quem ela é e a quem responde</h4>
              <p className="mem-ajuda">
                Isto vem antes de tudo no que o conector lê, e prevalece sobre qualquer outra
                instrução. Ninguém muda conversando com ela.
              </p>
              {fundamentais.map((m) => (
                <div className="mem-linha fundamental" key={m.id}>
                  <div><p>{m.conteudo}</p></div>
                  <div className="mem-acoes">
                    <button type="button" title="Apagar" onClick={() => void apagar(m.id, true)}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {/* A fila de revisão vem primeiro: é trabalho parado esperando
            * alguém, e some no meio da lista se não for destacada. */}
          {aRevisar.length > 0 ? (
            <section className="mem-revisar">
              <h4><ShieldAlert size={15} /> {aRevisar.length} esperando sua revisão</h4>
              <p className="mem-ajuda">
                {agenteNome} anotou isto sozinha. Enquanto você não aprovar, ela não usa —
                memória que a IA escreve e a IA lê de volta é como ela se convence do que inventou.
              </p>
              {aRevisar.map((m) => (
                <div className="mem-linha pendente" key={m.id}>
                  <div>
                    <span className="mem-etiqueta">{ROTULO[m.tipo]}</span>
                    {m.cliente_nome ? <span className="mem-cliente">{m.cliente_nome}</span> : null}
                    <p>{m.conteudo}</p>
                  </div>
                  <div className="mem-acoes">
                    <button type="button" title="Aprovar" onClick={() => void mudar(m.id, { revisado: true })}>
                      <Check size={15} />
                    </button>
                    <button type="button" title="Descartar" onClick={() => void apagar(m.id)}>
                      <X size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          <section className="mem-nova">
            <h4><Plus size={15} /> Ensinar algo</h4>
            <div className="mem-tipos">
              {(["fato", "regra"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={tipoNovo === t ? "ativo" : undefined}
                  onClick={() => setTipoNovo(t)}
                >
                  {ROTULO[t]}
                </button>
              ))}
            </div>
            <p className="mem-ajuda">{EXPLICA[tipoNovo]}</p>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={tipoNovo === "regra"
                ? "Ex.: Nunca ofereça desconto acima de 10% sem falar com o Thiago."
                : "Ex.: A loja fica no centro de Manaus e entrega em toda a cidade em até 2 dias."}
              rows={3}
              maxLength={2000}
            />
            <label className="mem-interno">
              <input type="checkbox" checked={interno} onChange={(e) => setInterno(e.target.checked)} />
              <span>
                <strong>Ela sabe, mas não conta ao cliente</strong>
                <small>
                  Para o que serve só a ela decidir — quem é o dono, a quem recorrer. Vai num
                  bloco à parte, com ordem de nunca repetir.
                </small>
              </span>
            </label>

            {interno ? (
              <label className="mem-interno fundo">
                <input
                  type="checkbox"
                  checked={fundamental}
                  onChange={(e) => setFundamental(e.target.checked)}
                />
                <span>
                  <strong>Isto define quem ela é</strong>
                  <small>
                    Vai antes de tudo e prevalece sobre o resto. Use para o vínculo com você,
                    não para fato comum — identidade no meio de trinta fatos vira detalhe.
                  </small>
                </span>
              </label>
            ) : null}

            {interno ? (
              /* O limite precisa estar na tela, no momento da decisão. Dito
               * só uma vez numa conversa, vira promessa de sigilo que o
               * sistema não tem como cumprir. */
              <p className="mem-alerta">
                <ShieldAlert size={14} />
                Isto é uma instrução, não um cofre. A IA é muito boa em seguir, mas um cliente
                insistente pode arrancar. Não guarde aqui senha, custo de compra ou margem.
              </p>
            ) : null}

            <Button
              icon={salvando ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}
              variant="primary"
              disabled={!texto.trim() || salvando}
              onClick={() => void acrescentar()}
            >
              Guardar
            </Button>
          </section>

          {carregando ? (
            <p className="hub-empty"><Loader2 className="spin" size={16} /> Carregando…</p>
          ) : (
            (["regra", "fato", "cliente", "aprendizado"] as const).map((t) => {
              const doTipo = porTipo(t);
              if (doTipo.length === 0) return null;
              return (
                <section className="mem-grupo" key={t}>
                  <h4>{ROTULO[t]} <span>{doTipo.length}</span></h4>
                  {doTipo.map((m) => (
                    <div className="mem-linha" key={m.id}>
                      <div>
                        {m.interno ? <span className="mem-etiqueta interno">não conta</span> : null}
                        {m.cliente_nome ? <span className="mem-cliente">{m.cliente_nome}</span> : null}
                        <p>{m.conteudo}</p>
                      </div>
                      <div className="mem-acoes">
                        <button type="button" title="Apagar" onClick={() => void apagar(m.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </section>
              );
            })
          )}

          {valendo.length === 0 && !carregando ? (
            <p className="mem-vazio">
              Ela ainda não sabe nada da loja. Sem regra escrita, a IA decide sozinha o que
              pode prometer — comece por uma regra.
            </p>
          ) : null}

          {prompt ? (
            <section className="mem-grupo">
              <h4><BookOpen size={15} /> O que o conector lê</h4>
              <pre className="mem-prompt">{prompt}</pre>
            </section>
          ) : null}
        </div>

        <div className="modal-rodape">
          <Button icon={<BookOpen size={14} />} onClick={() => void verPrompt()}>
            Ver o que o conector lê
          </Button>
          <Button variant="primary" onClick={onFechar}>Fechar</Button>
        </div>
      </div>
    </div>
  );
}
