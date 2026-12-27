/**
 * Barreira de erro.
 *
 * Sem isto, um erro em qualquer componente derruba a arvore inteira e o
 * usuario ve tela branca, sem nenhum rastro. Aqui o erro vira uma tela com
 * explicacao, botao de voltar, e vai registrado para o diagnostico.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { registrarErro } from "./erros";

type Props = { children: ReactNode; tela?: string };
type State = { erro: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { erro: null };

  static getDerivedStateFromError(erro: Error): State {
    return { erro };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    void registrarErro({
      mensagem: erro.message || "Erro ao desenhar a tela",
      stack: `${erro.stack ?? ""}\n--- componente ---${info.componentStack ?? ""}`.slice(0, 4000),
      nivel: "fatal",
      tela: this.props.tela,
    });
  }

  render() {
    if (!this.state.erro) return this.props.children;

    return (
      <div className="ds-empty" data-tone="erro" style={{ height: "100%" }}>
        <span className="ds-empty-icon" style={{ color: "var(--danger)" }}>
          <TriangleAlert size={24} />
        </span>
        <strong>Esta tela encontrou um erro</strong>
        <p>
          O problema foi registrado em Configurações &gt; Diagnóstico.
          Você pode continuar usando o resto do sistema.
        </p>
        <code
          style={{
            background: "var(--surface-input)",
            borderRadius: "var(--radius-sm)",
            color: "var(--text-muted)",
            fontSize: 12,
            maxWidth: 520,
            padding: "8px 12px",
          }}
        >
          {this.state.erro.message}
        </code>
        <button
          className="ds-btn"
          data-variant="secondary"
          data-size="md"
          onClick={() => this.setState({ erro: null })}
          type="button"
        >
          <RefreshCw size={15} /> Tentar de novo
        </button>
      </div>
    );
  }
}
