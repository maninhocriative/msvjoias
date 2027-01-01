-- O resumo do mes e do ano nunca gravaram.
--
-- O codigo escreve quatro tipos -- dia, semana, mes e ano -- e a tabela so
-- aceitava dois. O INSERT falhava, e falhava CALADO: esta dentro de um
-- catch que existe para nao derrubar a resposta dela.
--
-- Ninguem perceberia agora. Perceberia daqui a um mes, ele perguntando o
-- que aconteceu em janeiro e ela nao tendo nada -- quando ja nao daria mais
-- para reconstruir, porque o resumo do mes se faz a partir das semanas, e
-- as semanas envelhecem.
--
-- E o mesmo erro de sempre: escrevi o codigo contra o que eu supunha que a
-- tabela aceitava, em vez de ler a tabela.
--
-- SQLite nao altera CHECK: refaz a tabela. Esta vazia (conferido em
-- producao, 01/01/2027), mas o INSERT ... SELECT fica aqui do mesmo jeito,
-- porque migracao que so funciona com a tabela vazia e armadilha para a
-- proxima vez.
ALTER TABLE agent_resumos RENAME TO agent_resumos_velha;

CREATE TABLE agent_resumos (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  tipo       TEXT NOT NULL CHECK (tipo IN ('dia','semana','mes','ano')),
  dia        TEXT NOT NULL,            -- AAAA-MM-DD, fuso de Manaus
  texto      TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO agent_resumos (id, agent_id, tipo, dia, texto, created_at)
  SELECT id, agent_id, tipo, dia, texto, created_at FROM agent_resumos_velha;

DROP TABLE agent_resumos_velha;

CREATE INDEX IF NOT EXISTS idx_resumos ON agent_resumos (agent_id, tipo, dia DESC);
