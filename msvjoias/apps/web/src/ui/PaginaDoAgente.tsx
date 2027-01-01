import { useState } from "react";
import { ArrowLeft, Bot } from "lucide-react";
import { Badge } from "../ds/primitives";
import { CerebroDoAgente } from "./CerebroDoAgente";
import { MemoriaDaAgente } from "./MemoriaDaAgente";
import type { Agente } from "./CardDoAgente";

/**
 * A página de uma agente.
 *
 * Ela TROCA a lista, e não abre em cima dela. Abrir em cima empurra a grade
 * para baixo, some com o contexto e deixa a pessoa sem saber se fechou ou
 * não — foi a primeira coisa que ele reclamou.
 *
 * A volta é explícita, no alto: "← Todos os agentes".
 */

type Aba = "memoria" | "persona" | "cerebro";

const ABAS: { id: Aba; nome: string }[] = [
  { id: "memoria", nome: "Memória" },
  { id: "persona", nome: "Como ela fala" },
  { id: "cerebro", nome: "Cérebro" },
];

export function PaginaDoAgente({ a, onVoltar }: { a: Agente; onVoltar: () => void }) {
  const [aba, setAba] = useState<Aba>("memoria");

  return (
    <div className="ag-pagina">
      <button type="button" className="ag-voltar" onClick={onVoltar}>
        <ArrowLeft size={15} /> Todos os agentes
      </button>

      <section className={a.fotoCorpo ? "ag-secao ag-cabeca-fundo" : "ag-secao"}>
        {a.fotoCorpo ? (
          <div className="ag-figura grande" aria-hidden><img alt="" src={a.fotoCorpo} /></div>
        ) : null}
        <div className="ag-cabeca">
          <span className="ag-foto">
            {a.foto ? <img alt={a.nome} src={a.foto} /> : <Bot size={34} />}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2>{a.nome}</h2>
            <p>{a.papel ?? (a.atende_cliente ? "Atende cliente no WhatsApp" : "Sua. Cuida do que é seu.")}</p>
          </div>
          <Badge tone={a.ativo ? "ok" : "neutro"} dot={a.ativo}>
            {a.ativo ? "ligada" : "desligada"}
          </Badge>
        </div>
      </section>

      <nav className="mem-abas">
        {ABAS.map((x) => (
          <button
            key={x.id}
            type="button"
            className={x.id === aba ? "mem-aba ativa" : "mem-aba"}
            onClick={() => setAba(x.id)}
          >
            {x.nome}
          </button>
        ))}
      </nav>

      {aba === "memoria" ? (
        <MemoriaDaAgente agenteId={a.id} nome={a.nome} onFechar={onVoltar} semTopo />
      ) : null}

      {aba === "persona" ? (
        <section className="ag-secao">
          <header>
            <h3>Como ela fala</h3>
            <p>
              O que o ChatGPT veste para falar por ela. Junto com as memórias,
              é o que impede a IA de inventar preço, prazo e desconto.
            </p>
          </header>
          {a.instrucoes ? (
            <p style={{ fontSize: 13, lineHeight: 1.65, margin: 0, whiteSpace: "pre-wrap" }}>
              {a.instrucoes}
            </p>
          ) : (
            <p className="ag-card-aviso">
              Sem instruções. Ligar assim faz ela atender sem saber o que dizer.
            </p>
          )}
        </section>
      ) : null}

      {aba === "cerebro" ? (
        <section className="ag-secao">
          <header>
            <h3>Cérebro próprio</h3>
            <p>
              A chave da OpenAI desta agente, o modelo e o teto de gasto por dia.
              O gasto mostrado é o medido, somado das chamadas de verdade.
            </p>
          </header>
          <CerebroDoAgente agenteId={a.id} nome={a.nome} />
        </section>
      ) : null}
    </div>
  );
}
