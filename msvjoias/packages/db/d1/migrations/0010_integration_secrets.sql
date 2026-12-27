-- API Hub: segredos das integracoes.
--
-- O valor NUNCA e gravado em texto puro: fica cifrado em AES-GCM com uma chave
-- mestra que vive so no ambiente do Worker (SECRETS_MASTER_KEY).
-- A coluna value_hint guarda apenas os ultimos caracteres, para a tela poder
-- mostrar "••••••1c1" sem precisar decifrar nada.

CREATE TABLE IF NOT EXISTS integration_secrets (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,            -- cloudflare | supabase | openai | resend | whatsapp | asaas ...
  field_key TEXT NOT NULL,           -- CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID ...
  value_encrypted TEXT,              -- base64: iv + ciphertext
  value_hint TEXT,                   -- ultimos 4 caracteres, para exibir mascarado
  value_length INTEGER,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_integration_secrets_campo
  ON integration_secrets(provider, field_key);
CREATE INDEX IF NOT EXISTS idx_integration_secrets_provider
  ON integration_secrets(provider);

-- Estado de cada integracao: se esta ligada e se o teste de conexao passou.
CREATE TABLE IF NOT EXISTS integration_status (
  provider TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  last_check_at TEXT,
  last_check_ok INTEGER,
  last_check_message TEXT,
  -- quando os segredos foram publicados no servidor (Worker secrets)
  last_push_at TEXT,
  last_push_ok INTEGER,
  last_push_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Trilha de auditoria: quem mexeu em qual segredo e quando.
-- Nunca guarda o valor, so o fato.
CREATE TABLE IF NOT EXISTS integration_audit (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  field_key TEXT,
  action TEXT NOT NULL,              -- save | reveal | delete | push | test | toggle
  actor_id TEXT,
  actor_email TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_integration_audit_provider
  ON integration_audit(provider, created_at DESC);

-- Webhooks configurados por integracao (aba de Webhooks do API Hub).
CREATE TABLE IF NOT EXISTS integration_webhooks (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'inbound',   -- inbound | outbound
  url TEXT NOT NULL,
  verify_token TEXT,
  secret_encrypted TEXT,
  events TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  last_event_at TEXT,
  last_status INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_integration_webhooks_provider
  ON integration_webhooks(provider, active);
