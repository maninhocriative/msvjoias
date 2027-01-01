import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Plus, Store } from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Field, Input } from "../ds/primitives";

/**
 * O perfil do negócio: a tela que transforma a agente em PRODUTO.
 *
 * Hoje a persona dela é texto de joalheria escrito no banco. Para a mesma
 * agente atender uma clínica ou um pet shop, isso precisa ser preenchido por
 * quem comprou — aqui, nesta tela, sem mim e sem trocar código.
 *
 * O que esta tela faz de propósito:
 *
 * 1. **As três travas vêm primeiro, em destaque.** O que ela nunca pode
 *    prometer, o que o negócio não faz e quando ela chama gente. É isso que
 *    separa de um bot de mercado, não falar bonito.
 * 2. **O que falta aparece no topo, sempre.** Campo vazio aqui vira agente
 *    inventando prazo lá. O dono precisa ver o buraco antes do cliente.
 * 3. **Salva campo a campo, ao sair do campo.** Sem um botão "Guardar" lá
 *    embaixo que ele esquece de clicar e perde tudo.
 */

type Perfil = {
  nome: string; ramo: string; cidade: string;
  agente_nome: string; tom: string;
  horario: string; endereco: string; entrega: string;
  pagamento: string; garantia: string; trocas: string;
  nunca_prometa: string; chamar_humano: string; nao_fazemos: string;
  atende_de: number; atende_ate: number;
};

type Resposta = { id: string; pergunta: string; resposta: string; usada: number; ligada: number };

type Dados = {
  perfil: Perfil | null;
  respostas: Resposta[];
  emUso: number;
  falta: string[];
  tons: string[];
};

const TONS: { id: string; nome: string; como: string }[] = [
  { id: "proximo", nome: "Próximo", como: "Como quem atende numa loja. Sem formalidade de e-mail." },
  { id: "neutro", nome: "Neutro", como: "Claro e direto, educado, sem intimidade." },
  { id: "formal", nome: "Formal", como: "Trata por senhor ou senhora." },
];

/** Um campo que salva sozinho quando ele sai dele. */
function Campo({
  label, hint, valor, multi, onSalvar, salvando,
}: {
  label: string; hint?: string; valor: string; multi?: boolean;
  onSalvar: (v: string) => void; salvando?: boolean;
}) {
  const [texto, setTexto] = useState(valor);
  const [salvo, setSalvo] = useState(false);

  /* O valor do servidor manda quando muda por fora (outra aba, outro salvar). */
  useEffect(() => { setTexto(valor); }, [valor]);

  const sair = () => {
    if (texto.trim() === valor.trim()) return;
    onSalvar(texto.trim());
    setSalvo(true);
    window.setTimeout(() => setSalvo(false), 1800);
  };

  return (
    <div className={salvo ? "pn-campo salvo" : "pn-campo"}>
      <Field label={label} hint={hint}>
        {multi ? (
          <textarea
            className="ds-input pn-area"
            rows={3}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={sair}
            disabled={salvando}
          />
        ) : (
          <Input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={sair}
            disabled={salvando}
          />
        )}
      </Field>
      {salvo ? <span className="pn-ok"><Check size={13} /> guardado</span> : null}
    </div>
  );
}

export function PerfilDoNegocio() {
  const qc = useQueryClient();
  const [nova, setNova] = useState({ pergunta: "", resposta: "" });
  const [erro, setErro] = useState("");

  const q = useQuery({
    queryKey: ["perfil-negocio"],
    queryFn: () => apiJson<Dados>("/perfil-negocio"),
    retry: 1,
  });

  const salvar = useMutation({
    mutationFn: (campos: Record<string, string | number>) =>
      apiJson<{ ok: true }>("/perfil-negocio", {
        method: "PUT",
        body: JSON.stringify(campos),
      }),
    onSuccess: () => { setErro(""); qc.invalidateQueries({ queryKey: ["perfil-negocio"] }); },
    onError: (e: Error) => setErro(e.message),
  });

  const adicionar = useMutation({
    mutationFn: (corpo: { pergunta: string; resposta: string }) =>
      apiJson<{ ok: true }>("/perfil-negocio/respostas", {
        method: "POST",
        body: JSON.stringify(corpo),
      }),
    onSuccess: () => {
      setNova({ pergunta: "", resposta: "" });
      setErro("");
      qc.invalidateQueries({ queryKey: ["perfil-negocio"] });
    },
    onError: (e: Error) => setErro(e.message),
  });

  const mudarResposta = useMutation({
    mutationFn: ({ id, ...resto }: { id: string; ligada?: boolean }) =>
      apiJson<{ ok: true }>(`/perfil-negocio/respostas/${id}`, {
        method: "PATCH",
        body: JSON.stringify(resto),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["perfil-negocio"] }),
  });

  if (q.isLoading) {
    return (
      <div className="pn-esqueleto">
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="pn-linha-falsa" />)}
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="pn-vazio">
        <p>Não deu para abrir o perfil do negócio.</p>
        <Button variant="secondary" onClick={() => q.refetch()}>Tentar de novo</Button>
      </div>
    );
  }

  const d = q.data!;
  const p = d.perfil;
  const campo = (k: keyof Perfil) => (v: string) => salvar.mutate({ [k]: v });

  return (
    <div className="pn">
      {d.falta.length > 0 ? (
        <div className="pn-falta">
          <AlertTriangle size={16} />
          <div>
            <strong>Falta preencher</strong>
            <p>
              Enquanto isto estiver vazio ela vai dizer que não sabe, em vez de
              inventar — mas o cliente fica sem resposta: {d.falta.join("; ")}.
            </p>
          </div>
        </div>
      ) : (
        <div className="pn-pronto">
          <Check size={16} /> O básico está preenchido. Ela atende sem inventar.
        </div>
      )}

      {erro ? <p className="pn-erro">{erro}</p> : null}

      {/* AS TRAVAS PRIMEIRO. É isto que faz valer mais que um bot. */}
      <section className="pn-bloco travas">
        <header>
          <h4>O que ela nunca pode fazer</h4>
          <p>
            Bot comum inventa prazo, promete desconto e diz que faz o que a loja
            não faz — porque ninguém nunca escreveu para ele o que não fazer.
            Escreva aqui, com as suas palavras.
          </p>
        </header>
        <Campo
          label="Nunca prometa"
          hint="Ex.: desconto sem eu autorizar; entrega em menos de 3 dias; peça sob encomenda como se fosse pronta."
          multi valor={p?.nunca_prometa ?? ""} onSalvar={campo("nunca_prometa")}
          salvando={salvar.isPending}
        />
        <Campo
          label="O que o negócio NÃO faz"
          hint="Para ela não inventar que faz. Ex.: não fazemos conserto de relógio; não vendemos por atacado."
          multi valor={p?.nao_fazemos ?? ""} onSalvar={campo("nao_fazemos")}
          salvando={salvar.isPending}
        />
        <Campo
          label="Quando ela para e chama uma pessoa"
          hint="Ex.: reclamação de pedido; pedido acima de R$ 2.000; cliente irritado; qualquer troca."
          multi valor={p?.chamar_humano ?? ""} onSalvar={campo("chamar_humano")}
          salvando={salvar.isPending}
        />
      </section>

      <section className="pn-bloco">
        <header><h4>Quem é o negócio</h4></header>
        <div className="pn-grade">
          <Campo label="Nome" valor={p?.nome ?? ""} onSalvar={campo("nome")} salvando={salvar.isPending} />
          <Campo label="Ramo" hint="joalheria, clínica, pet shop…" valor={p?.ramo ?? ""} onSalvar={campo("ramo")} salvando={salvar.isPending} />
          <Campo label="Cidade" valor={p?.cidade ?? ""} onSalvar={campo("cidade")} salvando={salvar.isPending} />
          <Campo label="Nome da agente" hint="Como ela se apresenta." valor={p?.agente_nome ?? ""} onSalvar={campo("agente_nome")} salvando={salvar.isPending} />
        </div>

        <Field label="Jeito de falar">
          <div className="pn-tons">
            {TONS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={(p?.tom ?? "proximo") === t.id ? "pn-tom ativo" : "pn-tom"}
                onClick={() => salvar.mutate({ tom: t.id })}
                disabled={salvar.isPending}
              >
                <strong>{t.nome}</strong>
                <small>{t.como}</small>
              </button>
            ))}
          </div>
        </Field>
      </section>

      <section className="pn-bloco">
        <header>
          <h4>O que o cliente mais pergunta</h4>
          <p>Isto é o que ela responde sozinha, sem gastar IA e sem te chamar.</p>
        </header>
        <div className="pn-grade">
          <Campo label="Horário de funcionamento" valor={p?.horario ?? ""} onSalvar={campo("horario")} salvando={salvar.isPending} />
          <Campo label="Endereço" valor={p?.endereco ?? ""} onSalvar={campo("endereco")} salvando={salvar.isPending} />
          <Campo label="Entrega" hint="Como funciona, para onde, quanto custa." multi valor={p?.entrega ?? ""} onSalvar={campo("entrega")} salvando={salvar.isPending} />
          <Campo label="Pagamento" hint="Formas aceitas e parcelamento." multi valor={p?.pagamento ?? ""} onSalvar={campo("pagamento")} salvando={salvar.isPending} />
          <Campo label="Garantia" multi valor={p?.garantia ?? ""} onSalvar={campo("garantia")} salvando={salvar.isPending} />
          <Campo label="Trocas" multi valor={p?.trocas ?? ""} onSalvar={campo("trocas")} salvando={salvar.isPending} />
        </div>
      </section>

      <section className="pn-bloco">
        <header>
          <h4>Horário em que tem gente</h4>
          <p>
            Fora disto ela continua atendendo, mas não promete resposta de
            pessoa agora — que é a promessa que mais irrita quando não se cumpre.
          </p>
        </header>
        <div className="pn-horas">
          <Field label="Abre às">
            <Input
              type="number" min={0} max={23}
              value={String(p?.atende_de ?? 8)}
              onChange={(e) => salvar.mutate({ atende_de: Number(e.target.value) })}
              disabled={salvar.isPending}
            />
          </Field>
          <span className="pn-ate">até</span>
          <Field label="Fecha às">
            <Input
              type="number" min={0} max={23}
              value={String(p?.atende_ate ?? 20)}
              onChange={(e) => salvar.mutate({ atende_ate: Number(e.target.value) })}
              disabled={salvar.isPending}
            />
          </Field>
        </div>
      </section>

      <section className="pn-bloco">
        <header>
          <h4>Perguntas que aparecem toda semana</h4>
          <p>
            Aqui você ensina o negócio a ela, sem depender de mim. O número ao
            lado é quantas vezes ela já usou aquela resposta.
          </p>
        </header>

        <div className="pn-nova">
          <Field label="A pergunta, como o cliente faz">
            <Input
              value={nova.pergunta}
              placeholder="Vocês têm aliança de tungstênio?"
              onChange={(e) => setNova({ ...nova, pergunta: e.target.value })}
            />
          </Field>
          <Field label="A resposta, com as suas palavras">
            <textarea
              className="ds-input pn-area"
              rows={2}
              value={nova.resposta}
              placeholder="Temos, em vários modelos. Mando as fotos?"
              onChange={(e) => setNova({ ...nova, resposta: e.target.value })}
            />
          </Field>
          <Button
            onClick={() => adicionar.mutate(nova)}
            disabled={!nova.pergunta.trim() || !nova.resposta.trim() || adicionar.isPending}
          >
            <Plus size={15} /> Guardar
          </Button>
        </div>

        {d.respostas.length === 0 ? (
          <p className="pn-nenhuma">
            Nenhuma ainda. A primeira que você guardar já vale: ela passa a
            responder aquilo sozinha.
          </p>
        ) : (
          <ul className="pn-respostas">
            {d.respostas.map((r) => (
              <li key={r.id} className={r.ligada ? "" : "desligada"}>
                <div>
                  <strong>{r.pergunta}</strong>
                  <p>{r.resposta}</p>
                </div>
                <div className="pn-resposta-lado">
                  <Badge tone={r.usada > 0 ? "ok" : "neutro"}>
                    {r.usada > 0 ? `usada ${r.usada}×` : "nunca usada"}
                  </Badge>
                  <Button
                    variant="ghost"
                    onClick={() => mudarResposta.mutate({ id: r.id, ligada: !r.ligada })}
                  >
                    {r.ligada ? "Desligar" : "Ligar"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="pn-rodape">
        <Store size={14} />
        <span>
          Este perfil vale para as agentes que atendem cliente. A Mel não recebe:
          ela fala com você, que conhece o negócio melhor que qualquer ficha.
        </span>
      </footer>
    </div>
  );
}
