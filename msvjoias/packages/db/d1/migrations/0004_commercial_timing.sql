ALTER TABLE conversations ADD COLUMN interest_detected_at TEXT;
ALTER TABLE conversations ADD COLUMN human_assigned_at TEXT;
CREATE INDEX IF NOT EXISTS idx_conversations_interest_wait ON conversations(interest_detected_at, human_assigned_at);
