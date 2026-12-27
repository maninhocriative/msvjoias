-- Pedidos, com a etapa em que cada um está.
--
-- A tela de Pedidos lia um recurso da base antiga ("intenção identificada na
-- conversa"), que é outra coisa: palpite sobre interesse, não pedido. Pedido
-- é compromisso — tem produto, valor, prazo e etapa.
--
-- O fluxo da loja, que o dono descreveu: o cliente pede, recebe a prévia da
-- gravação, paga, a peça é produzida, fica pronta e é entregue. Travar entre
-- a prévia e o pagamento é o caso mais comum — e é justamente o que se quer
-- automatizar depois ("viu a prévia e não pagou há 3 dias").

CREATE TABLE IF NOT EXISTS orders (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL,              -- numero curto que o cliente entende
  customer_id     TEXT,
  customer_name   TEXT NOT NULL,
  customer_phone  TEXT,

  product_id      TEXT,
  product_sku     TEXT,
  product_name    TEXT NOT NULL,
  quantity        INTEGER NOT NULL DEFAULT 1,
  size            TEXT,
  engraving       TEXT,                       -- o que vai gravado na peca

  total_cents     INTEGER NOT NULL DEFAULT 0,
  paid_cents      INTEGER NOT NULL DEFAULT 0, -- entrada e pagamento parcial
  payment_method  TEXT,

  stage           TEXT NOT NULL DEFAULT 'orcamento',
  stage_at        TEXT NOT NULL,              -- quando entrou NESTA etapa
  due_at          TEXT,                       -- prazo prometido ao cliente

  channel         TEXT NOT NULL DEFAULT 'whatsapp',
  origin          TEXT NOT NULL DEFAULT 'desconhecida',
  conversation_id TEXT,
  sale_id         TEXT,                       -- a venda que fechou este pedido

  notes           TEXT,
  created_by      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_code ON orders(code);
-- a consulta que mais importa: o que esta parado em cada etapa, do mais antigo
CREATE INDEX IF NOT EXISTS idx_orders_stage ON orders(stage, stage_at);
CREATE INDEX IF NOT EXISTS idx_orders_cliente ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_telefone ON orders(customer_phone);

-- Histórico: sem ele não dá para dizer "está há 3 dias esperando pagamento",
-- que é a informação de onde sai a cobrança automática.
CREATE TABLE IF NOT EXISTS order_stage_history (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL,
  from_stage TEXT,
  to_stage   TEXT NOT NULL,
  note       TEXT,
  changed_by TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_order_history ON order_stage_history(order_id, created_at DESC);

-- As etapas, numa tabela: a tela, o agente e o relatório precisam falar a
-- mesma língua. Em código solto, cada lugar inventa um nome.
CREATE TABLE IF NOT EXISTS order_stages (
  slug        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL,
  sort_order  INTEGER NOT NULL,
  is_final    INTEGER NOT NULL DEFAULT 0,     -- encerra o pedido
  alerta_dias INTEGER                         -- parado mais que isso = cobrar
);

INSERT OR IGNORE INTO order_stages (slug, name, color, sort_order, is_final, alerta_dias) VALUES
  ('orcamento',  'Orçamento',           '#64748b', 10, 0, 2),
  ('previa',     'Prévia enviada',      '#0ea5e9', 20, 0, 2),
  ('pagamento',  'Pagamento pendente',  '#f59e0b', 30, 0, 3),
  ('pago',       'Pago',                '#22c55e', 40, 0, 1),
  ('producao',   'Em produção',         '#a855f7', 50, 0, 7),
  ('pronto',     'Pronto para retirar', '#14b8a6', 60, 0, 5),
  ('entregue',   'Entregue',            '#10b981', 70, 1, NULL),
  ('cancelado',  'Cancelado',           '#ef4444', 80, 1, NULL);
