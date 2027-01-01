-- A porta unica de envio.
--
-- A coluna que faltava para a porta existir. Ela foi escrita em 30/12 e
-- nunca entrou em uso por falta disto.
--
-- `origem` diz QUEM pediu o envio: agente, aviso, campanha, rotina, comando
-- ou pessoa. Serve para duas coisas: saber de quem foi a culpa quando algo
-- sair errado, e separar o que uma PESSOA digitou -- que nao espera horario
-- nem teto -- do que saiu sozinho.
ALTER TABLE outbox_messages ADD COLUMN origem TEXT;

-- `bloco` junta os pedacos de UMA resposta.
--
-- Em 31/12 o fracionamento passou a quebrar uma resposta em ate quatro
-- mensagens, e o vigia -- que conta linhas -- entendeu rajada e DESCONECTOU
-- o numero. Dois recursos meus, nenhum errado sozinho.
--
-- Com o bloco, quatro pedacos de uma resposta contam como UMA mensagem.
ALTER TABLE outbox_messages ADD COLUMN bloco TEXT;

CREATE INDEX IF NOT EXISTS idx_outbox_origem
  ON outbox_messages (origem, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_bloco
  ON outbox_messages (bloco) WHERE bloco IS NOT NULL;

-- O que ja existe vira 'pessoa': nao da para saber a origem do que foi
-- gravado antes da coluna, e tratar como automatico faria o teto de hoje
-- comecar ja estourado.
UPDATE outbox_messages SET origem = 'pessoa' WHERE origem IS NULL;
