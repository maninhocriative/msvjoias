-- O que foi dito no audio, e o que a imagem mostra.
--
-- Ate agora a midia era recebida e guardada, e mais nada. A Mel via uma
-- mensagem sem texto -- ou nem via, porque a leitura dela filtra por texto.
-- Ele manda um audio e ela nao fica sabendo que existiu.
--
-- A leitura fica GUARDADA, e nao refeita a cada vez: transcrever o mesmo
-- audio duas vezes e pagar duas vezes pela mesma coisa.

ALTER TABLE messages ADD COLUMN media_leitura     TEXT;  -- o que foi dito ou o que se ve
ALTER TABLE messages ADD COLUMN media_leitura_em  TEXT;  -- quando foi lido
ALTER TABLE messages ADD COLUMN media_leitura_erro TEXT; -- por que nao deu, quando nao da

-- Para achar rapido o que ainda nao foi lido.
CREATE INDEX IF NOT EXISTS idx_midia_por_ler
  ON messages (media_leitura_em, created_at)
  WHERE media_storage_key IS NOT NULL AND media_leitura IS NULL;
