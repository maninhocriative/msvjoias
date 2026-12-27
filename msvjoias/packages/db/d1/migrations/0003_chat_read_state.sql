ALTER TABLE conversations ADD COLUMN unread_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_conversations_unread
  ON conversations(unread_count, last_message_at);
