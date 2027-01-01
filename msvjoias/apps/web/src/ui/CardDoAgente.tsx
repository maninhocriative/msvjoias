import { Bot, Power } from "lucide-react";
import { Button } from "../ds/primitives";

/**
 * O card de um agente, na lista.
 *
 * Refeito em 01/01/2027, segunda volta. O que ele apontou:
 *
 * - **A foto de corpo saiu da lista.** Ela é para dentro, na página dela.
 *   Na lista virava enfeite competindo com o texto.
 * - **A etiqueta "ligada" estava solta no meio do card.** Agora está colada
 *   no nome, que é onde se lê junto com ele.
 * - **O card inteiro é clicável**, não só um botão. Card que parece botão e
 *   não é clicável é o tipo de coisa que faz a pessoa clicar duas vezes.
 */

export type Agente = {
  id: string; nome: string; papel: string | null; foto: string | null;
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
  const papel = a.papel ?? (a.atende_cliente ? "Atende cliente no WhatsApp" : "Sua. Cuida do que é seu.");

  return (
    <article
      className={a.ativo ? "ag-card ligado" : "ag-card"}
      role="button"
      tabIndex={0}
      onClick={onAbrir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAbrir(); } }}
    >
      <div className="ag-card-cabeca">
        <span className="ag-foto">
          {a.foto ? <img alt="" src={a.foto} /> : <Bot size={28} />}
        </span>
        <div className="ag-card-nome">
          <h3>
            {a.nome}
            {/* Colada no nome: lida junto com ele, e não solta no meio. */}
            <span className={a.ativo ? "ag-ponto ligado" : "ag-ponto"} title={a.ativo ? "ligada" : "desligada"} />
          </h3>
          <p>{papel}</p>
        </div>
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
        <p className="ag-card-aviso">Sem instruções. Ligar assim faz ela atender sem saber o que dizer.</p>
      ) : null}

      <div className="ag-card-rodape">
        <span className="ag-card-abrir">Abrir <span aria-hidden>→</span></span>
        {/* `stopPropagation` porque o card inteiro abre: sem isso, ligar
          * abriria a página junto. */}
        <Button
          size="sm"
          icon={<Power size={13} />}
          loading={ligando}
          onClick={(e) => { e.stopPropagation(); onLigar(); }}
        >
          {a.ativo ? "Desligar" : "Ligar"}
        </Button>
      </div>
    </article>
  );
}
