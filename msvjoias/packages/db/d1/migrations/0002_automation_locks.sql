CREATE TABLE IF NOT EXISTS automation_locks (
  lock_key TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  message_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id)
);

CREATE INDEX IF NOT EXISTS idx_automation_locks_expires_at
  ON automation_locks(expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_message_status_provider
  ON message_statuses(provider_status_id)
  WHERE provider_status_id IS NOT NULL;
