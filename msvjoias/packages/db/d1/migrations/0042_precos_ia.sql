-- Precos da OpenAI, em dolar por MILHAO de tokens.
--
-- Carregado em 31/12/2026 a partir de rastreadores de terceiros, NAO da
-- pagina oficial da OpenAI -- as fontes divergiam entre si. Estao aqui para
-- o medidor dar uma ordem de grandeza. Confira na pagina oficial e corrija
-- esta tabela: ela existe no banco, e nao no codigo, justamente para
-- corrigir preco sem deploy.
INSERT INTO ia_precos (modelo, entrada_1m, saida_1m, apelido, atualizado_em) VALUES
  ('gpt-6-luna',  0.10,  0.50, 'o mais barato -- bom para comando e resumo', datetime('now')),
  ('gpt-6.1-terra', 1.00,  5.00, 'intermediario leve', datetime('now')),
  ('gpt-6.2-sol',  2.00, 10.00, 'intermediario -- a inteligencia da Manitinha', datetime('now')),
  ('gpt-6.3-astra', 8.00, 40.00, 'topo de linha -- caro, e nao muda este trabalho', datetime('now'))
ON CONFLICT(modelo) DO UPDATE SET
  entrada_1m = excluded.entrada_1m, saida_1m = excluded.saida_1m,
  apelido = excluded.apelido, atualizado_em = excluded.atualizado_em;
