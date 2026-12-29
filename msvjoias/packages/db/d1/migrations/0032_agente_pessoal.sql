-- Agente que nao atende cliente.
--
-- Ate agora todo agente existia para atender. Um agente pessoal -- que fala
-- so com uma pessoa -- precisa estar FORA da fila por construcao, e nao por
-- instrucao: "nao atenda cliente" escrito no texto e uma recomendacao que o
-- modelo segue quase sempre, e quase sempre nao serve quando o custo de
-- errar e uma cliente da loja recebendo o tom errado.
ALTER TABLE agents ADD COLUMN atende_cliente INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_agents_atende ON agents (atende_cliente, ativo);
