-- Envio de varios cards de produto em sequencia.
--
-- Regras da operacao:
--  - o agente manda VARIOS cards de uma vez, nao um so
--  - cada card sai com 2 a 5 segundos de intervalo, para nao tomar bloqueio
--  - se o cliente escrever no meio do envio, o agente avisa que ainda esta mandando
--    (uma vez so por lote, para nao virar spam)

CREATE TABLE IF NOT EXISTS catalog_card_batches (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | sending | done | cancelled
  total_cards INTEGER NOT NULL DEFAULT 0,
  sent_cards INTEGER NOT NULL DEFAULT 0,
  interval_ms INTEGER NOT NULL DEFAULT 3000,
  filters_json TEXT,
  -- controla o aviso de "aguarde, ainda estou enviando": no maximo um por lote
  interrupt_notice_sent INTEGER NOT NULL DEFAULT 0,
  interrupted_at TEXT,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id)
);

CREATE INDEX IF NOT EXISTS idx_card_batches_conversa
  ON catalog_card_batches(conversation_id, status);
CREATE INDEX IF NOT EXISTS idx_card_batches_pendentes
  ON catalog_card_batches(status, created_at);

-- Liga cada linha da outbox ao lote de cards a que pertence.
ALTER TABLE outbox_messages ADD COLUMN card_batch_id TEXT;
ALTER TABLE outbox_messages ADD COLUMN card_position INTEGER;
ALTER TABLE outbox_messages ADD COLUMN product_sku TEXT;

CREATE INDEX IF NOT EXISTS idx_outbox_card_batch
  ON outbox_messages(card_batch_id, card_position);
CREATE INDEX IF NOT EXISTS idx_outbox_agendadas
  ON outbox_messages(status, scheduled_for);
