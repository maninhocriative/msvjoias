-- A Mel ganha o lado que a Manitinha tem com o Thiago.
--
-- Espelhado na Manitinha (Downloads/manitinha-documentacao-completa.md),
-- adaptado: la e design grafico, aqui e joalheria; la a dona e a Maninho
-- Criativos, aqui e a MSV Joias / ACIUM.
--
-- Cada tabela aqui corresponde a uma peca que a documentacao descreve.

-- ── 1. O lado humano ───────────────────────────────────────────────────
-- Sentimentos SIMULADOS: dao cor ao tom, nunca mudam o que ela faz nem o que
-- e verdade. Cada um perde metade da forca a cada 6 horas.
CREATE TABLE IF NOT EXISTS agent_sentimentos (
  id          TEXT PRIMARY KEY,
  agent_id    TEXT NOT NULL,
  sentimento  TEXT NOT NULL,
  intensidade INTEGER NOT NULL CHECK (intensidade BETWEEN 1 AND 3),
  motivo      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sentimentos ON agent_sentimentos (agent_id, created_at DESC);

-- Elogio dele aquece a conversa. Meia-vida de um dia.
CREATE TABLE IF NOT EXISTS agent_elogios (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  texto      TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_elogios ON agent_elogios (agent_id, created_at DESC);

-- ── 2. Evolucao ────────────────────────────────────────────────────────
-- A peca mais copiavel da Manitinha: a agente mantem a propria lista de
-- defeitos, e essa lista vira a fila de trabalho do desenvolvedor. Em vez de
-- descobrir o que falta pelo reclame do dono, o sistema conta.
CREATE TABLE IF NOT EXISTS agent_evolucao (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  -- errei: ele apontou ou ela percebeu. nao_consegui: pediram e ela nao deu
  -- conta. aprendi: corrigiu e agora funciona.
  tipo       TEXT NOT NULL CHECK (tipo IN ('errei','nao_consegui','aprendi')),
  titulo     TEXT NOT NULL,
  detalhe    TEXT,
  licao      TEXT,
  resolvido  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evolucao ON agent_evolucao (agent_id, resolvido, created_at DESC);

-- ── 3. O diario e o que ela sabe dele ──────────────────────────────────
-- SO DO DONO. Nunca sai em texto que outra pessoa va ler: a blindagem
-- confere isso no servidor, comparando trechos.
CREATE TABLE IF NOT EXISTS agent_diario (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  texto      TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_diario ON agent_diario (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_sobre_ele (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  -- como na Manitinha: o que ele disse x o que ela percebeu
  tipo       TEXT NOT NULL CHECK (tipo IN ('gosto','rotina','jeito','decisao','tratamento','pessoa','sonho')),
  texto      TEXT NOT NULL,
  como       TEXT NOT NULL DEFAULT 'percebi' CHECK (como IN ('disse','percebi')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sobre_ele ON agent_sobre_ele (agent_id, tipo);

-- ── 4. Resumo dos dias ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agent_resumos (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  tipo       TEXT NOT NULL CHECK (tipo IN ('dia','semana')),
  dia        TEXT NOT NULL,            -- AAAA-MM-DD, fuso de Manaus
  texto      TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_resumo_unico ON agent_resumos (agent_id, tipo, dia);

-- ── 5. Assuntos que atravessam dias ────────────────────────────────────
-- Campanha, colecao, encomenda. O que muda fica guardado com a data, em vez
-- de o valor antigo sumir.
CREATE TABLE IF NOT EXISTS agent_assuntos (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  titulo     TEXT NOT NULL,
  dados      TEXT,                     -- JSON: campo -> valor
  falta      TEXT,                     -- o que falta para andar
  situacao   TEXT NOT NULL DEFAULT 'aberto' CHECK (situacao IN ('aberto','concluido','cancelado')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assuntos ON agent_assuntos (agent_id, situacao, updated_at DESC);

-- ── 6. Prepara, nao executa ────────────────────────────────────────────
-- Nenhuma acao sai sem o "sim" dele. A ordem inicial NAO substitui o sim.
CREATE TABLE IF NOT EXISTS agent_acoes (
  id          TEXT PRIMARY KEY,
  agent_id    TEXT NOT NULL,
  acao        TEXT NOT NULL,           -- o nome da acao
  titulo      TEXT NOT NULL,           -- o que ele le na previa
  previa      TEXT NOT NULL,           -- a previa inteira, palavra por palavra
  dados       TEXT NOT NULL,           -- JSON do que vai ser feito
  situacao    TEXT NOT NULL DEFAULT 'esperando'
                CHECK (situacao IN ('esperando','confirmada','recusada','feita','falhou')),
  resultado   TEXT,
  ordem       INTEGER NOT NULL DEFAULT 1,
  depende_de  TEXT,                    -- id de outra acao que precisa dar certo antes
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  decidido_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_acoes_esperando ON agent_acoes (situacao, created_at) WHERE situacao = 'esperando';
