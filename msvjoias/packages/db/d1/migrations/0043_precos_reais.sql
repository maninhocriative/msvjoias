-- Precos com os nomes REAIS da conta do Thiago, lidos da pagina da OpenAI em
-- 31/12/2026, e so os modelos LIBERADOS no projeto "MSV Joias - Mel".
--
-- O projeto bloqueia todo o resto: oferecer no card um modelo que o projeto
-- recusa so produz erro que ninguem entende.
DELETE FROM ia_precos;

INSERT INTO ia_precos (modelo, entrada_1m, saida_1m, apelido, atualizado_em) VALUES
  ('gpt-6.2-sol',   2.00, 10.00,
   'equilibrado -- da conta do trabalho dela, ~US$ 14/mes', datetime('now')),
  ('gpt-6.3-astra', 8.00, 40.00,
   'o mais inteligente -- ~US$ 57/mes, acima do limite de US$ 20', datetime('now'));
