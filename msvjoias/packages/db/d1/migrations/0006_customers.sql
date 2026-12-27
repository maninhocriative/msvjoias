-- Cadastro unico de clientes (fonte da verdade do contato).
-- Antes disso o nome do cliente ficava duplicado dentro de cada conversa
-- e conversations.customer_ref nao apontava para lugar nenhum.
-- Canal unico: WhatsApp. O telefone e a chave natural, em formato E.164 sem o "+".

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  name TEXT,
  country_code TEXT,
  area_code TEXT,
  city TEXT,
  notes TEXT,
  -- marketing / LGPD
  marketing_opt_out INTEGER NOT NULL DEFAULT 0,
  marketing_opt_out_at TEXT,
  last_campaign_at TEXT,
  -- procedencia e atividade
  source TEXT,
  first_seen_at TEXT,
  last_interaction_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone
  ON customers(phone);

CREATE INDEX IF NOT EXISTS idx_customers_last_interaction
  ON customers(last_interaction_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_marketing
  ON customers(marketing_opt_out, last_interaction_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_area_code
  ON customers(area_code);

-- Liga conversa ao cliente pelo id do cadastro.
CREATE INDEX IF NOT EXISTS idx_conversations_customer_ref
  ON conversations(customer_ref);

-- Etiquetas livres por cliente (segmentacao de campanha).
CREATE TABLE IF NOT EXISTS customer_tags (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_tags_customer_tag
  ON customer_tags(customer_id, tag);
