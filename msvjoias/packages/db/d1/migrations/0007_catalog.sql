-- Catalogo de produtos no D1 (fonte da verdade a partir de agora).
-- Resolve tres falhas do catalogo antigo do Supabase:
--   1. nao existia coluna de material (tungstenio/aco so apareciam soltos no nome)
--   2. preco em numeric com risco de arredondamento -> aqui em centavos inteiros
--   3. nao havia dicionario de termos, entao "douradas" nao casava com "dourada"

CREATE TABLE IF NOT EXISTS catalog_categories (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  agent_line TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_products (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL,
  category_slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  -- atributos normalizados: o agente filtra por estes, nunca por texto livre
  material TEXT,              -- tungstenio | aco | prata | ouro | inox | acetato | null
  color TEXT,                 -- dourada | prata | preta | azul | null
  thickness_mm REAL,          -- espessura, quando aplicavel
  finish TEXT,                -- polido | escovado | diamantado | fosco | null
  -- preco sempre em CENTAVOS para nao ter erro de arredondamento
  price_cents INTEGER NOT NULL,
  -- aliancas sao vendidas por unidade; o par sai pelo dobro
  sold_per_unit INTEGER NOT NULL DEFAULT 0,
  unit_label TEXT,
  -- conteudo de apoio ao agente
  included_items TEXT,
  restrictions TEXT,
  recommended_when TEXT,
  avoid_when TEXT,
  commercial_notes TEXT,
  agent_line TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  legacy_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (category_slug) REFERENCES catalog_categories(slug)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_products_sku
  ON catalog_products(sku);

-- indices que sustentam a busca do agente (categoria + preco + atributo)
CREATE INDEX IF NOT EXISTS idx_catalog_products_busca
  ON catalog_products(active, category_slug, price_cents);
CREATE INDEX IF NOT EXISTS idx_catalog_products_material
  ON catalog_products(active, category_slug, material, price_cents);
CREATE INDEX IF NOT EXISTS idx_catalog_products_color
  ON catalog_products(active, category_slug, color, price_cents);
CREATE INDEX IF NOT EXISTS idx_catalog_products_preco
  ON catalog_products(active, price_cents);

-- Tamanhos e estoque por produto.
CREATE TABLE IF NOT EXISTS catalog_product_sizes (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  size TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES catalog_products(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_sizes_product_size
  ON catalog_product_sizes(product_id, size);

-- Imagens no R2, organizadas por SKU.
CREATE TABLE IF NOT EXISTS catalog_product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  source_url TEXT,
  content_type TEXT,
  bytes INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES catalog_products(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_images_key
  ON catalog_product_images(r2_key);
CREATE INDEX IF NOT EXISTS idx_catalog_images_product
  ON catalog_product_images(product_id, position);

-- DICIONARIO DE TERMOS: o que torna a busca a prova de falha.
-- Cada variacao que o cliente pode digitar aponta para um valor canonico.
-- Ex: "douradas", "dourado", "ouro", "gold" -> kind=color, canonical=dourada
CREATE TABLE IF NOT EXISTS catalog_terms (
  id TEXT PRIMARY KEY,
  term TEXT NOT NULL,         -- ja normalizado: minusculo, sem acento, sem pontuacao
  kind TEXT NOT NULL,         -- category | color | material | finish | intent
  canonical TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_terms_term_kind
  ON catalog_terms(term, kind);
CREATE INDEX IF NOT EXISTS idx_catalog_terms_lookup
  ON catalog_terms(term);

-- Aliases de busca por produto (nome, SKU e variacoes), para busca textual direta.
CREATE TABLE IF NOT EXISTS catalog_product_aliases (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  alias TEXT NOT NULL,        -- ja normalizado
  created_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES catalog_products(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_aliases_product_alias
  ON catalog_product_aliases(product_id, alias);
CREATE INDEX IF NOT EXISTS idx_catalog_aliases_alias
  ON catalog_product_aliases(alias);
