/**
 * Diagnóstico — os erros do sistema, em um lugar só.
 *
 * Existe porque erro em silêncio custa horas: quando uma tela parava de
 * carregar, não havia onde olhar. Aqui cada erro aparece com tela, rota,
 * status e quantas vezes aconteceu.
 */
import { useState, useEffect } from "react";
import {
  Bug, Check, CheckCheck, ChevronDown, ChevronRight, Clock, Layers, RefreshCw, Trash2, TriangleAlert,
} from "lucide-react";
import { apiJson } from "../api/client";
import {
  Badge, Button, Card, EmptyState, ErrorState, LoadingState,
  Stat, StatRow, Table, formatarDataHora,
} from "../ds/primitives";
import { useApiQuery, useInvalidar } from "../ds/useApiQuery";

type Erro = {
  id: string;
  origin: string;
  level: string;
  message: string;
  code: string | null;
  screen: string | null;
  route: string | null;
  http_status: number | null;
  user_email: string | null;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  stack: string | null;
  context: string | null;
};

type Resposta = {
  erros: Erro[];
  resumo: { abertos: number; ocorrencias: number; fatais: number; ultimas24h: number };
};

export function DiagnosticoView() {
  const [verResolvidos, setVerResolvidos] = useState(false);
  const [expandido, setExpandido] = useState<string | null>(null);
  const invalidar = useInvalidar();

  const { data, isLoading, isFetching, error, refetch } = useApiQuery<Resposta>(
    ["errors", verResolvidos],
    `/errors?resolvidos=${verResolvidos ? 1 : 0}`,
    { staleTime: 10_000 },
  );

  /**
   * "Atualizado agora", por alguns segundos.
   *
   * O botão buscava de verdade, mas quando nada mudava não havia sinal
   * nenhum na tela — e clicar sem resposta parece botão quebrado. O aviso
   * confirma que a busca aconteceu, mesmo quando o resultado é igual.
   */
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  useEffect(() => {
    if (!atualizadoEm) return;
    const id = window.setTimeout(() => setAtualizadoEm(null), 2600);
    return () => window.clearTimeout(id);
  }, [atualizadoEm]);

  async function atualizar() {
    await refetch();
    setAtualizadoEm(Date.now());
  }

  async function resolver(id: string) {
    await apiJson(`/errors/${id}`, { method: "PATCH", body: JSON.stringify({ resolvido: true }) });
    void refetch();
    invalidar("errors");
  }

  async function limpar() {
    await apiJson("/errors/resolvidos", { method: "DELETE" });
    void refetch();
  }

  const r = data?.resumo;

  return (
    <>
      {/*
        * Os números são sempre dos erros ABERTOS, mesmo olhando os resolvidos:
        * é o que a pessoa precisa saber. O rótulo diz isso, senão parecia que
        * o topo não acompanhava a lista.
        */}
      <div className="diag-numeros">
        <Stat icon={<Bug size={18} />} label="Erros abertos" value={r?.abertos ?? "—"} tone={r?.abertos ? "erro" : "ok"} />
        <Stat icon={<Layers size={18} />} label="Ocorrências" value={r?.ocorrencias ?? "—"} hint="Somadas" />
        <Stat icon={<TriangleAlert size={18} />} label="Fatais" value={r?.fatais ?? "—"} tone={r?.fatais ? "erro" : "neutro"} />
        <Stat icon={<Clock size={18} />} label="Últimas 24h" value={r?.ultimas24h ?? "—"} tone={r?.ultimas24h ? "aviso" : "neutro"} />
      </div>

      <Card
        title={verResolvidos ? "Erros resolvidos" : "Erros abertos"}
        subtitle="Erros iguais são agrupados e somam ocorrências."
        padded={false}
        actions={
          <>
            {atualizadoEm ? <span className="diag-atualizado"><Check size={13} />Atualizado agora</span> : null}
            <Button size="sm" variant={verResolvidos ? "primary" : undefined} onClick={() => setVerResolvidos((v) => !v)}>
              {verResolvidos ? "Ver abertos" : "Ver resolvidos"}
            </Button>
            <Button
              size="sm"
              icon={<RefreshCw className={isFetching ? "spin" : undefined} size={14} />}
              loading={isFetching}
              onClick={() => void atualizar()}
            >
              Atualizar
            </Button>
            {verResolvidos ? (
              <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => void limpar()}>Limpar</Button>
            ) : null}
          </>
        }
      >
        {isLoading && !data ? (
          <LoadingState label="Carregando erros..." />
        ) : error ? (
          <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
        ) : !data?.erros.length ? (
          <EmptyState
            icon={<CheckCheck size={24} />}
            title={verResolvidos ? "Nenhum erro resolvido" : "Nenhum erro aberto"}
            description={verResolvidos ? undefined : "O sistema não registrou falhas. Quando registrar, aparece aqui."}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <th className="ds-cell-tight" />
                <th>Erro</th>
                <th className="ds-cell-tight">Origem</th>
                <th>Tela</th>
                <th className="ds-cell-tight">Vezes</th>
                <th>Última vez</th>
                <th className="ds-cell-tight" />
              </tr>
            </thead>
            <tbody>
              {data.erros.map((e) => (
                <>
                  <tr key={e.id}>
                    <td className="ds-cell-tight">
                      <Button
                        size="sm" variant="ghost"
                        icon={expandido === e.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        onClick={() => setExpandido(expandido === e.id ? null : e.id)}
                        aria-label="Detalhes"
                      />
                    </td>
                    <td>
                      <span className="ds-cell-strong">{e.message}</span>
                      {e.route ? <><br /><small className="ds-cell-mono" style={{ color: "var(--text-faint)" }}>
                        {e.http_status ? `${e.http_status} ` : ""}{e.route}
                      </small></> : null}
                    </td>
                    <td className="ds-cell-tight">
                      <Badge tone={e.level === "fatal" ? "erro" : e.level === "aviso" ? "aviso" : "neutro"}>
                        {e.origin}
                      </Badge>
                    </td>
                    <td>{e.screen ?? "—"}</td>
                    <td className="ds-cell-tight">
                      <Badge tone={e.occurrences > 10 ? "erro" : "neutro"}>{e.occurrences}</Badge>
                    </td>
                    <td>{formatarDataHora(e.last_seen_at)}</td>
                    <td className="ds-cell-tight">
                      {!verResolvidos ? (
                        <Button size="sm" variant="ghost" icon={<CheckCheck size={14} />} onClick={() => void resolver(e.id)}>
                          Resolver
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                  {expandido === e.id ? (
                    <tr key={`${e.id}-detalhe`}>
                      <td colSpan={7} style={{ background: "var(--surface-raised)" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "4px 0 10px" }}>
                          <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
                            Primeira vez: {formatarDataHora(e.first_seen_at)}
                            {e.user_email ? ` · Usuário: ${e.user_email}` : ""}
                            {e.code ? ` · Código: ${e.code}` : ""}
                          </div>
                          {e.context ? (
                            <pre className="ds-erro-bloco">{formatarJson(e.context)}</pre>
                          ) : null}
                          {e.stack ? (
                            <pre className="ds-erro-bloco">{e.stack}</pre>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

function formatarJson(texto: string): string {
  try { return JSON.stringify(JSON.parse(texto), null, 2); } catch { return texto; }
}
