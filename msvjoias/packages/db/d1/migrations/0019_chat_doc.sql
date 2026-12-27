-- Alinha o chat com a documentação do sistema que já roda em produção.
--
-- Três coisas que eu tinha deixado de fora e que a documentação resolve:
--
-- 1. DEDUPLICAÇÃO POR CHAVE, não por consulta
--    Eu fazia SELECT antes de INSERT. Entre o SELECT e o INSERT cabe outra
--    entrega — e a entrega do gateway TEM retentativa, então lote repetido
--    acontece. O índice único deixa o banco recusar sozinho, com
--    INSERT OR IGNORE. Sem corrida.
--
-- 2. MEDIDAS DA IMAGEM
--    "Guarde largura e altura na hora em que a mensagem chega. O Baileys
--    manda os dois; o código antigo jogava fora." Sem elas a conversa PULA
--    quando a foto carrega, porque o navegador não sabe a altura antes.
--
-- 3. push_name SEPARADO do nome
--    O nome que a pessoa pôs no WhatsApp dela não é o nome que a loja deu a
--    ela. Guardar no mesmo campo faz o WhatsApp sobrescrever o cadastro.

ALTER TABLE messages ADD COLUMN media_width INTEGER;
ALTER TABLE messages ADD COLUMN media_height INTEGER;
ALTER TABLE messages ADD COLUMN media_seconds INTEGER;

ALTER TABLE conversations ADD COLUMN push_name TEXT;

-- Chave da deduplicação. Parcial: mensagem sem id externo (as que nascem
-- aqui) não entra no índice e não colide.
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_externo
  ON messages(channel, external_message_id)
  WHERE external_message_id IS NOT NULL;
