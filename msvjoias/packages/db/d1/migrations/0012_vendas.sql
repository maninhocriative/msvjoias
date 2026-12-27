-- Vendas.
--
-- O caso que manda nesta tabela, nas palavras da operacao:
--   o cliente orça a aliança no WhatsApp, NAO compra pelo delivery,
--   vai ate a loja e fecha lá.
--
-- Se a venda nao guardar POR ONDE o cliente chegou, ela parece organica e o
-- anuncio perde o credito. Por isso `channel` (onde fechou) e `origin`
-- (de onde veio) sao campos separados: presencial + trafego e um caso real
-- e comum, nao uma contradicao.

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  -- quem comprou
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  customer_document TEXT,            -- CPF: opcional, porque no balcao trava a venda

  -- o que comprou
  product_id TEXT,
  product_sku TEXT,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0,

  -- ONDE fechou
  channel TEXT NOT NULL DEFAULT 'presencial',   -- presencial | whatsapp | delivery | outro
  -- DE ONDE veio (atribuicao)
  origin TEXT NOT NULL DEFAULT 'desconhecida',  -- trafego | organico | indicacao | recorrente | desconhecida
  -- conversa que originou, quando houver: e o elo com o atendimento
  conversation_id TEXT,
  conversation_source TEXT,                     -- d1 | legado

  payment_method TEXT,
  status TEXT NOT NULL DEFAULT 'confirmada',    -- confirmada | pendente | cancelada
  notes TEXT,

  -- evento de conversao enviado a Meta
  meta_event_status TEXT,
  meta_event_id TEXT,
  meta_event_at TEXT,

  sold_by TEXT,                                 -- usuario que registrou
  sold_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);

CREATE INDEX IF NOT EXISTS idx_sales_data ON sales(sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_cliente ON sales(customer_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_canal ON sales(channel, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_origem ON sales(origin, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_conversa ON sales(conversation_id);
CREATE INDEX IF NOT EXISTS idx_sales_telefone ON sales(customer_phone);
