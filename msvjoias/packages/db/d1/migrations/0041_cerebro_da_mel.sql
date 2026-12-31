-- O cerebro da Mel: chave de IA por agente, e o medidor de gasto.
--
-- Pedido do Thiago em 31/12: "coloca dentro do card dela uma construcao para
-- a gente ligar a chave do ChatGPT de API. Eu vou colocar um cerebro na Mel
-- tambem, SO NA MEL."
--
-- Por que a chave e POR AGENTE, e nao uma do sistema: uma chave so faria a
-- Luna ganhar cerebro junto, sem ninguem pedir -- e a Luna fala com cliente,
-- onde uma IA solta inventa preco e prazo. Separando, ligar a Mel nao liga a
-- Luna.
--
-- A chave NUNCA fica em texto aberto. Vai cifrada com AES-GCM pela
-- SECRETS_MASTER_KEY, igual aos segredos do API Hub. A tela mostra so os
-- quatro ultimos caracteres.

ALTER TABLE agents ADD COLUMN ia_ligada        INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN ia_provedor      TEXT;      -- 'openai' por ora
ALTER TABLE agents ADD COLUMN ia_modelo        TEXT;
ALTER TABLE agents ADD COLUMN ia_chave_cifrada TEXT;
ALTER TABLE agents ADD COLUMN ia_dica          TEXT;      -- 4 ultimos, para a tela
-- Teto de gasto por dia, em centavos de dolar. 0 = sem teto.
-- Existe porque conta de IA sobe sozinha quando algo entra em laco, e o
-- Thiago ja teve um laco de aviso neste sistema esta semana.
ALTER TABLE agents ADD COLUMN ia_teto_dia_cents INTEGER NOT NULL DEFAULT 200;

-- O medidor. Cada chamada vira uma linha: assim o gasto que aparece na tela e
-- o gasto de verdade, e nao a minha estimativa.
CREATE TABLE IF NOT EXISTS agent_ia_uso (
  id              TEXT PRIMARY KEY,
  agent_id        TEXT NOT NULL,
  modelo          TEXT,
  tokens_entrada  INTEGER NOT NULL DEFAULT 0,
  tokens_saida    INTEGER NOT NULL DEFAULT 0,
  custo_cents     REAL    NOT NULL DEFAULT 0,
  para_que        TEXT,                        -- conversa, resumo, previa
  erro            TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ia_uso ON agent_ia_uso (agent_id, created_at DESC);

-- Preco por modelo, em dolar por MILHAO de tokens. Fica no banco, e nao no
-- codigo, porque preco de API muda e eu nao quero deploy para corrigir conta.
CREATE TABLE IF NOT EXISTS ia_precos (
  modelo        TEXT PRIMARY KEY,
  entrada_1m    REAL NOT NULL,
  saida_1m      REAL NOT NULL,
  apelido       TEXT,
  atualizado_em TEXT NOT NULL
);
