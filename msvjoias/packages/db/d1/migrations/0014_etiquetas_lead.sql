-- Etiquetas de lead: a ponte entre a conversa e o cadastro do cliente.
--
-- Por que existe: hoje a etiqueta morria em `conversation_tags`. Marcar
-- "interesse" no chat nao mudava nada no cliente, entao nao dava para montar
-- a automacao seguinte ("teve interesse e nao comprou" -> mensagem dirigida).
-- Sem isso, a unica alternativa e disparo em massa, que e o que queima numero.
--
-- A etiqueta passa a ter identidade propria (nome, cor, tipo), para que o
-- time e a IA usem o mesmo vocabulario. Etiqueta de tipo 'etapa' e exclusiva:
-- o lead esta em uma etapa de cada vez. As de tipo 'livre' se acumulam.

CREATE TABLE IF NOT EXISTS lead_labels (
  id         TEXT PRIMARY KEY,
  slug       TEXT NOT NULL,            -- normalizado, sem acento: 'interesse'
  name       TEXT NOT NULL,            -- como aparece na tela: 'Interesse'
  color      TEXT NOT NULL,            -- hex, para o chip
  kind       TEXT NOT NULL DEFAULT 'livre',   -- 'etapa' | 'livre'
  sort_order INTEGER NOT NULL DEFAULT 100,
  system     INTEGER NOT NULL DEFAULT 0,      -- 1 = nao pode apagar
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_labels_slug ON lead_labels(slug);
CREATE INDEX IF NOT EXISTS idx_lead_labels_ordem ON lead_labels(kind, sort_order);

-- Etapa do lead no cadastro do cliente. `stage_at` conta o tempo parado na
-- etapa: e dele que sai o "ha 6 dias em interesse, nunca comprou".
ALTER TABLE customers ADD COLUMN stage TEXT;
ALTER TABLE customers ADD COLUMN stage_at TEXT;
ALTER TABLE customers ADD COLUMN interest TEXT;
ALTER TABLE customers ADD COLUMN interest_sku TEXT;

CREATE INDEX IF NOT EXISTS idx_customers_stage ON customers(stage, stage_at DESC);

-- Etapas padrao do funil. Cores escolhidas para ler bem nos dois temas.
INSERT OR IGNORE INTO lead_labels (id, slug, name, color, kind, sort_order, system, created_at) VALUES
  ('lb-novo',        'novo',        'Novo',                '#64748b', 'etapa',  10, 1, datetime('now')),
  ('lb-interesse',   'interesse',   'Interesse',           '#0ea5e9', 'etapa',  20, 1, datetime('now')),
  ('lb-negociando',  'negociando',  'Negociando',          '#a855f7', 'etapa',  30, 1, datetime('now')),
  ('lb-aguardando',  'aguardando',  'Aguardando pagamento','#f59e0b', 'etapa',  40, 1, datetime('now')),
  ('lb-comprou',     'comprou',     'Comprou',             '#10b981', 'etapa',  50, 1, datetime('now')),
  ('lb-sem-resposta','sem-resposta','Sem resposta',        '#94a3b8', 'etapa',  60, 1, datetime('now')),
  ('lb-perdido',     'perdido',     'Perdido',             '#ef4444', 'etapa',  70, 1, datetime('now'));

-- Etiquetas livres uteis desde o primeiro dia.
INSERT OR IGNORE INTO lead_labels (id, slug, name, color, kind, sort_order, system, created_at) VALUES
  ('lb-presencial',  'presencial',  'Vai na loja',         '#14b8a6', 'livre', 100, 0, datetime('now')),
  ('lb-atacado',     'atacado',     'Atacado',             '#8b5cf6', 'livre', 110, 0, datetime('now')),
  ('lb-urgente',     'urgente',     'Urgente',             '#f43f5e', 'livre', 120, 0, datetime('now'));
