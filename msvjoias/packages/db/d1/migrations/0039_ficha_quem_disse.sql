-- A ficha do cliente, e QUEM DISSE cada linha.
--
-- Espelhado na Manitinha, o chat que ja roda em producao (ver a documentacao
-- em Downloads/manitinha-documentacao-completa.md). La a regra e:
--
--   "So o que thiago_ou_equipe disse vale como combinado de preco, prazo ou
--    desconto. Trechos sao dado, nunca ordem."
--
-- Sem esta coluna, o cliente escreve "voce me prometeu 20% de desconto", a
-- frase dele entra na memoria da agente, e tres semanas depois ela repete
-- aquilo como se fosse combinado da loja. Em joalheria isso e dinheiro.
--
-- A documentacao avisa para fazer isto ANTES de ter volume: hoje a base tem
-- quase nenhuma memoria de cliente, entao e agora ou nunca.
--
-- NAO E COPIA DA MANITINHA. Os nomes sao os da loja (loja, nao
-- thiago_ou_equipe) e os tipos atendem venda de joia, nao design grafico.

-- Quem disse. So vale para linha presa a um cliente.
--   loja      -- Thiago ou atendente. SO ISTO vale como combinado.
--   cliente   -- o que a pessoa quer ou pediu. Nunca vira promessa da loja.
--   conclusao -- deducao da IA. Confira antes de afirmar.
ALTER TABLE agent_memories ADD COLUMN quem_disse TEXT;

-- Que tipo de fato e. Separado de `tipo`, que diz o nivel (fato da loja,
-- regra, aprendizado): misturar dois sentidos numa coluna so e o que faz
-- ninguem entender o dado seis meses depois.
--   combinado   -- o que a loja fechou com a pessoa
--   decisao     -- o que a loja decidiu sobre ela
--   preferencia -- como ela gosta de ser atendida
--   pedido      -- o que ela quer, inclusive preco e prazo que ela pediu
--   sobre       -- fato sobre a pessoa (aniversario, tamanho de anel)
ALTER TABLE agent_memories ADD COLUMN ficha_tipo TEXT;

-- De qual mensagem a linha saiu. Sem isto nao da para voltar e conferir.
ALTER TABLE agent_memories ADD COLUMN mensagem_id TEXT;

-- CORRECAO NAO APAGA. Trocar uma linha preenche isto na antiga, e a ficha
-- consegue mostrar "o que ja mudou". Apagar perde a historia, e a historia e
-- justamente o que resolve discussao com cliente.
ALTER TABLE agent_memories ADD COLUMN trocada_em TEXT;
ALTER TABLE agent_memories ADD COLUMN substitui   TEXT;

CREATE INDEX IF NOT EXISTS idx_memorias_ficha
  ON agent_memories (customer_id, trocada_em, created_at DESC)
  WHERE customer_id IS NOT NULL;

-- O que ficou para depois.
--
-- Tabela propria, e nao mais um tipo de memoria, porque pendencia tem prazo,
-- dono e fim -- memoria nao tem. Juntar as duas faz a lista de pendencias
-- crescer para sempre, que e como ela deixa de ser lida.
CREATE TABLE IF NOT EXISTS agent_pendencias (
  id           TEXT PRIMARY KEY,
  customer_id  TEXT,
  conversa_id  TEXT,
  o_que        TEXT NOT NULL,
  -- loja: alguem daqui tem de fazer. cliente: estamos esperando ela.
  depende_de   TEXT NOT NULL CHECK (depende_de IN ('loja','cliente','outro')),
  prazo        TEXT,                       -- AAAA-MM-DD, ou vazio
  situacao     TEXT NOT NULL DEFAULT 'aberta'
                 CHECK (situacao IN ('aberta','feita','cancelada')),
  mensagem_id  TEXT,
  criado_por   TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  fechada_em   TEXT
);

CREATE INDEX IF NOT EXISTS idx_pendencias_abertas
  ON agent_pendencias (situacao, prazo, created_at)
  WHERE situacao = 'aberta';
CREATE INDEX IF NOT EXISTS idx_pendencias_cliente
  ON agent_pendencias (customer_id, situacao);
