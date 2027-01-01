import { Bot, Power } from "lucide-react";
import { Badge, Button } from "../ds/primitives";

/**
 * O card de um agente, na lista.
 *
 * Refeito em 01/01/2027 com a referência que ele mandou do sistema da
 * Manitinha. O que mudou, e por quê:
 *
 * - **A foto é o assunto.** Antes era um avatar de 46px ao lado do nome; o
 *   card existe para ele reconhecer a agente de relance, e quem faz isso é
 *   a foto, não o texto.
 * - **Os números em caixas.** Soltos, viravam duas linhas cinzas que ninguém
 *   lê. Em caixa, o olho acha o número sem procurar.
 * - **Um botão só, na largura toda.** Dois botõezinhos apertados dividem a
 *   atenção e não dizem qual é o principal. "Abrir" é o principal.
 * - **Clicar TROCA a tela**, em vez de abrir em cima empurrando a grade.
 */

export type Agente = {
  id: string; nome: string; papel: string | null; foto: string | null;
  /** De corpo inteiro, fundo transparente, para o card usar como figura. */
  fotoCorpo?: string | null;
  instrucoes: string | null; ativo: boolean; memorias?: number;
  conversas_agora: number; limite_conversas: number;
  atende_cliente?: boolean;
};

export function CardDoAgente({ a, onAbrir, onLigar, ligando }: {
  a: Agente;
  onAbrir: () => void;
  onLigar: () => void;
  ligando?: boolean;
}) {
  return (
    <article className={`ag-card${a.ativo ? " ligado" : ""}${a.fotoCorpo ? " com-figura" : ""}`}>
      {/* A figura de corpo inteiro, encostada na direita.
        *
        * Fica ATRÁS do conteúdo, com o texto protegido por um véu que vai do
        * fundo do card até transparente: sem ele, nome e número caem em cima
        * da foto e nenhum dos dois se lê. */}
      {a.fotoCorpo ? (
        <div className="ag-figura" aria-hidden>
          <img alt="" src={a.fotoCorpo} />
        </div>
      ) : null}

      <header className="ag-card-topo">
        <span className="ag-foto">
          {a.foto ? <img alt={a.nome} src={a.foto} /> : <Bot size={30} />}
        </span>
        <Badge tone={a.ativo ? "ok" : "neutro"} dot={a.ativo}>
          {a.ativo ? "ligada" : "desligada"}
        </Badge>
      </header>

      <div className="ag-card-nome">
        <h3>{a.nome}</h3>
        <p>{a.papel ?? (a.atende_cliente ? "Atende cliente no WhatsApp" : "Sua. Cuida do que é seu.")}</p>
      </div>

      <div className="ag-card-numeros">
        <div>
          <small>Memórias</small>
          <strong>{a.memorias ?? 0}</strong>
        </div>
        <div>
          <small>Conversas agora</small>
          <strong>{a.conversas_agora}{a.limite_conversas ? ` de ${a.limite_conversas}` : ""}</strong>
        </div>
      </div>

      {!a.instrucoes ? (
        <p className="ag-card-aviso">
          Sem instruções. Ligar assim faz ela atender sem saber o que dizer.
        </p>
      ) : null}

      <div className="ag-card-acoes">
        <Button variant="primary" onClick={onAbrir}>
          Abrir <span aria-hidden>→</span>
        </Button>
        <Button icon={<Power size={14} />} loading={ligando} onClick={onLigar}>
          {a.ativo ? "Desligar" : "Ligar"}
        </Button>
      </div>
    </article>
  );
}
