import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, Check, Eye, Trash2 } from "lucide-react";
import { apiJson } from "../api/client";
import { Badge, Button, Field, Input } from "../ds/primitives";

/**
 * O cérebro da agente, dentro do card dela.
 *
 * Pedido do Thiago em 31/12: ligar a chave da OpenAI, SÓ NA MEL.
 *
 * Duas coisas que a tela faz de propósito:
 *
 * 1. A chave NUNCA volta para cá. Depois de salva, o que aparece são os
 *    quatro últimos caracteres. Quem viu a chave uma vez foi quem colou.
 * 2. O gasto mostrado é o MEDIDO, somado das chamadas de verdade — não uma
 *    estimativa minha. Estimativa de custo de IA erra, e erra para menos.
 */

type Preco = { modelo: string; entrada_1m: number; saida_1m: number; apelido: string | null };
type Gasto = { dolar: string; chamadas: number; porChamada: string; tokensEntrada?: number; tokensSaida?: number };
type Cerebro = {
  pode: boolean; porQue?: string;
  ligada: boolean; modelo: string | null;
  chaveDica: string | null; temChave: boolean;
  tetoDiaCents: number; tetoBatido: boolean; tetoMotivo?: string;
  hoje: Gasto; mes: Gasto; precos: Preco[];
};

/** "US$ 5.40" vira "US$ 5,40": o resto da tela fala português. */
const emReais = (v: string) => v.replace(".", ",");

export function CerebroDoAgente({ agenteId, nome }: { agenteId: string; nome: string }) {
  const qc = useQueryClient();
  const [abriu, setAbriu] = useState(false);
  const [chave, setChave] = useState("");
  const [modelo, setModelo] = useState("");
  const [teto, setTeto] = useState("");

  const estado = useQuery({
    queryKey: ["cerebro", agenteId],
    queryFn: () => apiJson<Cerebro>(`/agentes/${agenteId}/cerebro`),
    staleTime: 15_000,
  });

  const salvar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiJson<Cerebro>(`/agentes/${agenteId}/cerebro`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      }),
    onSuccess: () => {
      setChave("");
      void qc.invalidateQueries({ queryKey: ["cerebro", agenteId] });
    },
  });

  const c = estado.data;
  if (!c) return null;

  /* Agente de atendimento não liga cérebro próprio: o servidor recusa, e a
   * tela conta o motivo em vez de esconder o botão sem explicação. */
  if (!c.pode) {
    return (
      <div className="agente-cerebro">
        <div className="agente-cerebro-topo">
          <strong><Brain size={12} /> Cérebro próprio</strong>
          <Badge tone="neutro">não disponível</Badge>
        </div>
        <p className="agente-cerebro-aviso">{c.porQue}</p>
      </div>
    );
  }

  const precoEscolhido = c.precos.find((p) => p.modelo === (modelo || c.modelo));

  return (
    <div className={c.tetoBatido ? "agente-cerebro teto-batido" : "agente-cerebro"}>
      <div className="agente-cerebro-topo">
        <strong><Brain size={12} /> Cérebro próprio</strong>
        <Badge tone={c.ligada ? "ok" : "neutro"} dot={c.ligada}>
          {c.ligada ? "pensando" : c.temChave ? "pronta" : "sem chave"}
        </Badge>
      </div>

      {c.temChave ? (
        <dl className="agente-cerebro-linhas">
          <div>
            <dt>Chave</dt>
            <dd className="agente-cerebro-chave">••••{c.chaveDica}</dd>
          </div>
          <div>
            <dt>Modelo</dt>
            <dd>{c.modelo ?? "não escolhido"}</dd>
          </div>
          <div>
            <dt>Hoje</dt>
            <dd>
              {emReais(c.hoje.dolar)}
              <small>{c.hoje.chamadas === 0 ? "nenhuma vez ainda" : `${c.hoje.chamadas} ${c.hoje.chamadas === 1 ? "vez" : "vezes"}`}</small>
            </dd>
          </div>
          <div>
            <dt>No mês</dt>
            <dd>{emReais(c.mes.dolar)}</dd>
          </div>
        </dl>
      ) : null}

      {c.tetoBatido ? <p className="agente-cerebro-aviso">{c.tetoMotivo}</p> : null}

      {abriu ? (
        <>
          <Field
            label="Chave da OpenAI"
            hint={
              c.temChave
                ? "Já existe uma chave guardada. Colar outra troca a que está lá."
                : "Cole a chave inteira. Ela é guardada cifrada e nunca volta para esta tela."
            }
          >
            <Input
              type="password"
              autoComplete="off"
              placeholder="sk-..."
              value={chave}
              onChange={(e) => setChave(e.target.value)}
            />
          </Field>

          <Field label="Modelo" hint="O intermediário dá a inteligência que esse trabalho precisa.">
            <select
              className="ds-input"
              value={modelo || c.modelo || ""}
              onChange={(e) => setModelo(e.target.value)}
            >
              <option value="">Escolha…</option>
              {c.precos.map((p) => (
                <option key={p.modelo} value={p.modelo}>
                  {p.modelo} — {p.apelido ?? ""}
                </option>
              ))}
            </select>
          </Field>

          {precoEscolhido ? (
            <p className="agente-cerebro-aviso" style={{ color: "var(--text-muted)" }}>
              US$ {precoEscolhido.entrada_1m.toFixed(2)} por milhão de tokens de entrada,
              US$ {precoEscolhido.saida_1m.toFixed(2)} de saída.
              Os preços são de rastreadores de terceiros, não da página oficial — confira antes de fechar conta.
            </p>
          ) : null}

          <Field
            label="Teto de gasto por dia (US$)"
            hint="Quando bate, ela para de pensar até amanhã. 0 tira o teto."
          >
            <Input
              type="number"
              min="0"
              step="0.50"
              placeholder={(c.tetoDiaCents / 100).toFixed(2)}
              value={teto}
              onChange={(e) => setTeto(e.target.value)}
            />
          </Field>

          <div className="agente-card-acoes">
            <Button size="sm" onClick={() => { setAbriu(false); setChave(""); }}>Fechar</Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Check size={13} />}
              loading={salvar.isPending}
              disabled={!chave.trim() && !modelo && !teto}
              onClick={() =>
                salvar.mutate({
                  ...(chave.trim() ? { chave: chave.trim() } : {}),
                  ...(modelo ? { modelo } : {}),
                  ...(teto ? { tetoDiaCents: Math.round(Number(teto) * 100) } : {}),
                })
              }
            >
              Guardar
            </Button>
            {c.temChave ? (
              <Button
                size="sm"
                icon={<Trash2 size={13} />}
                onClick={() => salvar.mutate({ apagarChave: true })}
              >
                Apagar chave
              </Button>
            ) : null}
          </div>
          {salvar.error ? <p className="agente-cerebro-aviso">{salvar.error.message}</p> : null}
        </>
      ) : (
        <div className="agente-card-acoes">
          <Button size="sm" icon={<Eye size={13} />} onClick={() => setAbriu(true)}>
            {c.temChave ? "Trocar chave" : "Pôr a chave"}
          </Button>
          {c.temChave ? (
            <Button
              size="sm"
              variant={c.ligada ? undefined : "primary"}
              loading={salvar.isPending}
              onClick={() => salvar.mutate({ ligada: !c.ligada })}
            >
              {c.ligada ? `Desligar o cérebro` : `Ligar o cérebro da ${nome}`}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
