-- Conector OAuth: deixa um agente externo (ChatGPT, por exemplo) consultar o
-- CRM em nome de uma pessoa, sem receber a senha dela e sem um token eterno.
--
-- Por que OAuth e nao "uma chave de API": a chave unica nao diz QUEM esta
-- perguntando, vale para sempre e, se vazar, nao da para cortar so aquele
-- acesso. Aqui cada conexao tem dono, prazo e botao de revogar.
--
-- Nada e guardado em texto puro: gravamos o hash. Quem ler o banco nao
-- consegue se passar pelo conector.

CREATE TABLE IF NOT EXISTS oauth_clients (
  id                 TEXT PRIMARY KEY,
  client_id          TEXT NOT NULL,
  client_secret_hash TEXT NOT NULL,      -- SHA-256 do secret; o segredo so aparece uma vez
  name               TEXT NOT NULL,      -- 'ChatGPT do Marcelo'
  redirect_uris      TEXT NOT NULL,      -- JSON com a lista permitida
  created_by         TEXT,
  created_at         TEXT NOT NULL,
  last_used_at       TEXT,
  revoked            INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_clients_client_id ON oauth_clients(client_id);

-- Codigo de autorizacao: vida curta (minutos) e uso unico.
CREATE TABLE IF NOT EXISTS oauth_codes (
  code           TEXT PRIMARY KEY,       -- hash do codigo
  client_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL,
  user_email     TEXT,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT,                   -- PKCE (S256)
  scope          TEXT NOT NULL,
  expires_at     TEXT NOT NULL,
  used           INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_expira ON oauth_codes(expires_at);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL,
  refresh_hash  TEXT,
  client_id     TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  user_email    TEXT,
  scope         TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT,
  revoked       INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_tokens_hash ON oauth_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_refresh ON oauth_tokens(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_cliente ON oauth_tokens(client_id, revoked);
