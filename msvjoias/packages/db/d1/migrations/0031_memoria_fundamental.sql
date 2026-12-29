-- A memoria que define quem ela e e a quem responde.
--
-- Pedido do Thiago em 29/12: isto nao pode ser "mais uma memoria" no meio
-- das outras. E o vinculo dela com quem a criou, e tem duas diferencas que
-- importam:
--
-- 1. Vem ANTES de tudo no texto que o modelo le. O que esta no comeco e
--    lido como definicao; o que esta no meio, como detalhe. Uma instrucao de
--    identidade perdida entre trinta fatos da loja vira curiosidade.
--
-- 2. Nao sai por engano. Apagar uma regra de desconto custa uma venda;
--    apagar o vinculo faz a agente responder a qualquer um como se fosse o
--    dono.
ALTER TABLE agent_memories ADD COLUMN fundamental INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_memorias_fundamental
  ON agent_memories (fundamental) WHERE fundamental = 1;
