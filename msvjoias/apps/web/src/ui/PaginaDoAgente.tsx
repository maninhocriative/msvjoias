import { useState } from "react";
import { ArrowLeft, Bot, Power } from "lucide-react";
import { Badge, Button } from "../ds/primitives";
import { CerebroDoAgente } from "./CerebroDoAgente";
import { MemoriaDaAgente } from "./MemoriaDaAgente";
import { PerfilDoNegocio } from "./PerfilDoNegocio";
import type { Agente } from "./CardDoAgente";

/**
 * A página de uma agente.
 *
 * Segunda volta, depois do que ele apontou:
 *
 * - **A foto de corpo é daqui**, não da lista. Aqui ela tem espaço e vira
 *   presença; na lista virava enfeite competindo com o texto.
 * - **O hero tem peso**: a figura à direita, o nome grande, o estado e os
 *   números na mesma faixa. Antes era uma caixa com um avatar e duas linhas.
 */

type Aba = "memoria" | "persona" | "cerebro" | "negocio";

const ABAS: { id: Aba; nome: string; soAtendimento?: boolean }[] = [
  { id: "memoria", nome: "Memória" },
  { id: "persona", nome: "Como ela fala" },
  { id: "negocio", nome: "O negócio", soAtendimento: true },
  { id: "cerebro", nome: "Cérebro" },
];

export function PaginaDoAgente({ a, onVoltar, onLigar, ligando }: {
  a: Agente; onVoltar: () => void;
  onLigar?: () => void; ligando?: boolean;
}) {
  const [aba, setAba] = useState<Aba>("memoria");
  const abasDela = ABAS.filter((x) => !x.soAtendimento || a.atende_cliente);
  const papel = a.papel ?? (a.atende_cliente ? "Atende cliente no WhatsApp" : "Sua. Cuida do que é seu.");

  return (
    <div className="ag-pagina">
      <button type="button" className="ag-voltar" onClick={onVoltar}>
        <ArrowLeft size={15} /> Todos os agentes
      </button>

      <header className={a.fotoCorpo ? "ag-hero com-figura" : "ag-hero"}>
        {a.fotoCorpo ? (
          <div className="ag-hero-figura" aria-hidden><img alt="" src={a.fotoCorpo} /></div>
        ) : null}

        <div className="ag-hero-texto">
          <span className="ag-hero-avatar">
            {a.foto ? <img alt="" src={a.foto} /> : <Bot size={26} />}
          </span>

          <h2>{a.nome}</h2>
          <p>{papel}</p>

          <div className="ag-hero-linha">
            <Badge tone={a.ativo ? "ok" : "neutro"} dot={a.ativo}>
              {a.ativo ? "ligada" : "desligada"}
            </Badge>
            {onLigar ? (
              <Button size="sm" icon={<Power size={13} />} loading={ligando} onClick={onLigar}>
                {a.ativo ? "Desligar" : "Ligar"}
              </Button>
            ) : null}
          </div>

          <dl className="ag-hero-numeros">
            <div><dt>Memórias</dt><dd>{a.memorias ?? 0}</dd></div>
            <div><dt>Conversas agora</dt><dd>{a.conversas_agora}</dd></div>
          </dl>
        </div>

        {/* AS ABAS MORAM DENTRO DO CARTAO.
          *
          * Do CRM do escritorio dele (Assistentes IA): la as abas ficam na
          * base do cartao do cabecalho, entao o cabecalho e as abas leem
          * como UMA peca. Aqui elas flutuavam soltas embaixo, e a tela
          * virava tres blocos empilhados sem relacao visual. */}
        <nav className="ag-abas">
        {abasDela.map((x) => (
          <button
            key={x.id}
            type="button"
            className={x.id === aba ? "ag-aba ativa" : "ag-aba"}
            onClick={() => setAba(x.id)}
          >
            {x.nome}
          </button>
        ))}
        </nav>
      </header>

      {aba === "memoria" ? <MemoriaDaAgente agenteId={a.id} nome={a.nome} /> : null}

      {aba === "persona" ? (
        <section className="ag-secao">
          <header>
            <h3>Como ela fala</h3>
            <p>
              O que o ChatGPT veste para falar por ela. Junto com as memórias, é o
              que impede a IA de inventar preço, prazo e desconto.
            </p>
          </header>
          {a.instrucoes ? (
            <p className="ag-persona">{a.instrucoes}</p>
          ) : (
            <p className="ag-card-aviso">
              Sem instruções. Ligar assim faz ela atender sem saber o que dizer.
            </p>
          )}
        </section>
      ) : null}

      {aba === "negocio" && a.atende_cliente ? (
        <section className="ag-secao">
          <header>
            <h3>O negócio que ela atende</h3>
            <p>
              O que ela sabe da loja, preenchido por você. É isto, e não o
              código, que faz a mesma agente servir a outro negócio.
            </p>
          </header>
          <PerfilDoNegocio />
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
