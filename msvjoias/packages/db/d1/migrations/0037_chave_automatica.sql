-- O banco preenche a chave sozinho.
--
-- Nove lugares gravam telefone neste sistema. Pôr a regra nos nove e torcer
-- para ninguem esquecer e exatamente a armadilha 5 da documentacao do chat:
-- "essa regra some de um arquivo e reaparece em outro: ja foi encontrada DUAS
-- VEZES em lugares diferentes, meses depois de corrigida."
--
-- Com gatilho, esquecer deixa de ser possivel: qualquer caminho que grave, de
-- qualquer arquivo, de qualquer rota, da importacao ou da tela, sai com a
-- chave certa. Codigo novo escrito daqui a seis meses tambem.

DROP TRIGGER IF EXISTS conversas_chave_ins;
CREATE TRIGGER conversas_chave_ins AFTER INSERT ON conversations
WHEN NEW.channel_customer_id IS NOT NULL
BEGIN
  UPDATE conversations SET phone_key = CASE
    WHEN NEW.channel_customer_id LIKE '55%' AND LENGTH(NEW.channel_customer_id) = 13
         AND substr(NEW.channel_customer_id, 5, 1) = '9'
    THEN substr(NEW.channel_customer_id, 1, 4) || substr(NEW.channel_customer_id, 6)
    ELSE NEW.channel_customer_id END
  WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS conversas_chave_upd;
CREATE TRIGGER conversas_chave_upd AFTER UPDATE OF channel_customer_id ON conversations
WHEN NEW.channel_customer_id IS NOT NULL
BEGIN
  UPDATE conversations SET phone_key = CASE
    WHEN NEW.channel_customer_id LIKE '55%' AND LENGTH(NEW.channel_customer_id) = 13
         AND substr(NEW.channel_customer_id, 5, 1) = '9'
    THEN substr(NEW.channel_customer_id, 1, 4) || substr(NEW.channel_customer_id, 6)
    ELSE NEW.channel_customer_id END
  WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS clientes_chave_ins;
CREATE TRIGGER clientes_chave_ins AFTER INSERT ON customers
WHEN NEW.phone IS NOT NULL
BEGIN
  UPDATE customers SET phone_key = CASE
    WHEN NEW.phone LIKE '55%' AND LENGTH(NEW.phone) = 13 AND substr(NEW.phone, 5, 1) = '9'
    THEN substr(NEW.phone, 1, 4) || substr(NEW.phone, 6)
    ELSE NEW.phone END
  WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS clientes_chave_upd;
CREATE TRIGGER clientes_chave_upd AFTER UPDATE OF phone ON customers
WHEN NEW.phone IS NOT NULL
BEGIN
  UPDATE customers SET phone_key = CASE
    WHEN NEW.phone LIKE '55%' AND LENGTH(NEW.phone) = 13 AND substr(NEW.phone, 5, 1) = '9'
    THEN substr(NEW.phone, 1, 4) || substr(NEW.phone, 6)
    ELSE NEW.phone END
  WHERE id = NEW.id;
END;
