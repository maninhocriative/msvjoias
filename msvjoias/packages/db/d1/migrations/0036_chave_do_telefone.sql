-- Uma pessoa, uma linha.
--
-- O NONO DIGITO. No Brasil ele aparece e some conforme a origem: o WhatsApp
-- manda de um jeito, a planilha de outro. Sem uma forma canonica, cada
-- gravacao escolhia a forma que tinha chegado e a mesma pessoa virava duas.
--
-- Foi assim que o numero do dono virou DUAS conversas (559284078295 e
-- 5592984078295). A supervisora via a conversa de cliente dele parada,
-- esperando resposta, e avisava ele sobre ele mesmo -- de hora em hora, por
-- dois dias. E uma das causas da restricao que a Meta pos no numero.
--
-- Entre os 2.007 contatos, 25 sao a mesma pessoa duas vezes pelo mesmo
-- motivo.
--
-- A regra vem da documentacao do chat que roda em producao e nao quebra:
-- _entrada/chat-maninho/docs/03-banco.md. A chave e a forma SEM o nono
-- digito; fora do Brasil, o numero inteiro, senao dois paises colidiriam
-- pelo final.

ALTER TABLE conversations ADD COLUMN phone_key TEXT;
ALTER TABLE customers     ADD COLUMN phone_key TEXT;

-- Preenche o que ja existe. O CASE e a chaveTelefone escrita em SQL: so
-- brasileiro de 13 digitos com '9' na quinta posicao perde um digito.
UPDATE conversations
   SET phone_key = CASE
     WHEN channel_customer_id LIKE '55%' AND LENGTH(channel_customer_id) = 13
          AND substr(channel_customer_id, 5, 1) = '9'
     THEN substr(channel_customer_id, 1, 4) || substr(channel_customer_id, 6)
     ELSE channel_customer_id END
 WHERE channel_customer_id IS NOT NULL;

UPDATE customers
   SET phone_key = CASE
     WHEN phone LIKE '55%' AND LENGTH(phone) = 13 AND substr(phone, 5, 1) = '9'
     THEN substr(phone, 1, 4) || substr(phone, 6)
     ELSE phone END
 WHERE phone IS NOT NULL;

-- A TRAVA. Duas conversas de CLIENTE para a mesma pessoa deixam de ser
-- possiveis. `interna` entra na chave de proposito: a conversa interna dos
-- avisos e separada por construcao, e precisa coexistir com a de cliente.
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversas_uma_por_pessoa
  ON conversations (channel, phone_key, interna)
  WHERE phone_key IS NOT NULL;

-- Em customers ainda nao da para ser unico: ha 25 repetidos para juntar, e
-- juntar cadastro de cliente mexe em dado que e do Thiago decidir. Por ora o
-- indice so acelera a busca e deixa os repetidos visiveis.
CREATE INDEX IF NOT EXISTS idx_clientes_chave ON customers (phone_key);
