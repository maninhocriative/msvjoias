-- O que o vigia viu, e o que ele fez.
--
-- Escrita depois de a Meta restringir o numero da loja em 29/12/2026. A
-- causa foram dez avisos automaticos quase identicos madrugada adentro e um
-- gateway que reconectava 16 vezes por hora. Nenhum dos dois foi notado
-- enquanto acontecia.
--
-- Esta tabela existe para que a proxima vez seja notada, e para que a
-- decisao de desligar o numero deixe rastro: sem registro, 'o WhatsApp caiu
-- sozinho' e indistinguivel de 'o sistema se protegeu'.
CREATE TABLE IF NOT EXISTS numero_vigia (
  id          TEXT PRIMARY KEY,

  -- rajada | repeticao | fora_de_hora | teto_diario | reconexao
  sinal       TEXT NOT NULL,

  -- baixo: so anota. alto: desliga o numero na hora.
  gravidade   TEXT NOT NULL CHECK (gravidade IN ('baixo','alto')),

  -- o que foi visto, em portugues, para aparecer na tela e no WhatsApp
  detalhe     TEXT NOT NULL,

  -- quantos casos o sinal contou (mensagens, reconexoes...)
  quantidade  INTEGER NOT NULL DEFAULT 0,

  -- 1 quando o vigia desligou o numero por causa deste sinal
  desligou    INTEGER NOT NULL DEFAULT 0,

  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_vigia_tempo ON numero_vigia (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vigia_sinal ON numero_vigia (sinal, created_at DESC);
