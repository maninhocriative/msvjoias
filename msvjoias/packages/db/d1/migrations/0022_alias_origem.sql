-- De onde veio cada sinonimo de busca.
--
-- O problema que isto resolve: os aliases nascem do nome e do SKU na criacao
-- do produto, e a edicao nunca os refazia. Renomear uma peca deixava a IA
-- achando pelo nome ANTIGO e cega para o novo -- e ninguem via, porque a
-- tela do catalogo mostrava o nome certo o tempo todo.
--
-- Para refazer os aliases do nome sem apagar os que a pessoa escreveu a mao,
-- e preciso saber quais sao quais.
ALTER TABLE catalog_product_aliases ADD COLUMN origem TEXT NOT NULL DEFAULT 'manual';

-- Os que ja existem vieram de nome/SKU ou da mao, e nao da para distinguir
-- agora. Ficam como 'manual': o lado seguro e nao apagar o que pode ter sido
-- escrito de proposito. Os novos nascem marcados.
CREATE INDEX IF NOT EXISTS idx_aliases_origem ON catalog_product_aliases(product_id, origem);
