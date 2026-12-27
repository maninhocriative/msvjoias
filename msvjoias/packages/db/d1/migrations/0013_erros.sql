-- Registro de erros do sistema.
--
-- Por que existe: erro que acontece em silencio custa horas. Quando uma tela
-- parou de carregar, nao havia nenhum lugar para olhar — nem no navegador,
-- nem no servidor. Agora todo erro vai parar aqui, com contexto suficiente
-- para achar a causa sem precisar reproduzir.

CREATE TABLE IF NOT EXISTS app_errors (
  id TEXT PRIMARY KEY,
  -- de onde veio
  origin TEXT NOT NULL,              -- front | api | gateway | agente
  level TEXT NOT NULL DEFAULT 'erro',-- erro | aviso | fatal
  -- o que aconteceu
  message TEXT NOT NULL,
  stack TEXT,
  code TEXT,
  -- onde aconteceu
  screen TEXT,                       -- catalog, customers, inbox...
  route TEXT,                        -- caminho da API, quando for erro de chamada
  http_status INTEGER,
  -- quem viu
  user_id TEXT,
  user_email TEXT,
  user_agent TEXT,
  -- agrupamento: mesma assinatura = mesmo problema
  fingerprint TEXT NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  -- tratamento
  resolved INTEGER NOT NULL DEFAULT 0,
  resolved_at TEXT,
  resolved_by TEXT,
  notes TEXT,
  context TEXT,                      -- json livre
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_errors_fingerprint ON app_errors(fingerprint);
CREATE INDEX IF NOT EXISTS idx_app_errors_recentes ON app_errors(resolved, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_errors_origem ON app_errors(origin, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_errors_tela ON app_errors(screen, last_seen_at DESC);
