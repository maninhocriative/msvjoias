-- Ficha completa do cliente: endereco, documento e cashback.
--
-- O cadastro ate agora tinha telefone, nome e cidade — o bastante para o
-- balcao, nao para entregar um pedido nem para emitir nota. E o cashback era
-- calculado na tela de venda e jogado fora: nao ficava em lugar nenhum, entao
-- ninguem conseguia dizer quanto um cliente tem.

ALTER TABLE customers ADD COLUMN email TEXT;
ALTER TABLE customers ADD COLUMN document TEXT;          -- CPF, opcional
ALTER TABLE customers ADD COLUMN birthday TEXT;          -- aniversario: campanha sazonal
ALTER TABLE customers ADD COLUMN address_zip TEXT;
ALTER TABLE customers ADD COLUMN address_street TEXT;
ALTER TABLE customers ADD COLUMN address_number TEXT;
ALTER TABLE customers ADD COLUMN address_complement TEXT;
ALTER TABLE customers ADD COLUMN address_district TEXT;
ALTER TABLE customers ADD COLUMN address_city TEXT;
ALTER TABLE customers ADD COLUMN address_state TEXT;

CREATE INDEX IF NOT EXISTS idx_customers_documento ON customers(document);

-- Cashback como EXTRATO, nao como saldo guardado num campo.
--
-- Saldo num campo so da certo enquanto ninguem erra. Quando o numero fica
-- estranho — e sempre fica — nao ha como saber de onde veio. Aqui cada
-- entrada e saida fica registrada com a origem, e o saldo e a soma. Se der
-- divergencia, da para ler linha a linha.
--
-- Valor em centavos INTEIRO: centavo em ponto flutuante vira divergencia.
CREATE TABLE IF NOT EXISTS customer_cashback (
  id          TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  cents       INTEGER NOT NULL,          -- positivo credita, negativo gasta
  kind        TEXT NOT NULL,             -- venda | resgate | ajuste | expiracao
  sale_id     TEXT,                      -- de qual venda veio, quando veio de uma
  note        TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cashback_cliente ON customer_cashback(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashback_venda ON customer_cashback(sale_id);
