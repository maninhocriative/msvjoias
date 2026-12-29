-- Memoria que o agente sabe mas nao repete ao cliente.
--
-- Pedido do Thiago em 29/12: a Luna precisa saber quem e o dono para
-- escalar o atendimento, sem sair dizendo isso a quem esta do outro lado.
-- Vale para qualquer tipo: um FATO pode ser interno (quem e o dono), uma
-- REGRA pode ser interna (nao revele que voce e uma IA sem ser perguntado).
--
-- Coluna, e nao um tipo novo, de proposito: se fosse tipo, um fato interno
-- deixaria de ser fato e sairia da secao onde o modelo espera encontra-lo.
ALTER TABLE agent_memories ADD COLUMN interno INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_memorias_interno ON agent_memories (interno) WHERE interno = 1;
