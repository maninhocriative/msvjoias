-- Formato e detalhe como coluna propria.
-- Sem isto, "pingente de coracao" nao tem como filtrar: o agente devolveria
-- qualquer pingente e o cliente receberia produto errado.

ALTER TABLE catalog_products ADD COLUMN shape TEXT;
ALTER TABLE catalog_products ADD COLUMN feature TEXT;

CREATE INDEX IF NOT EXISTS idx_catalog_products_shape
  ON catalog_products(active, category_slug, shape);
CREATE INDEX IF NOT EXISTS idx_catalog_products_feature
  ON catalog_products(active, category_slug, feature);
