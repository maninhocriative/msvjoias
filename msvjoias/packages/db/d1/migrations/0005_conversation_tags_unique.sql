CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_tags_conversation_tag
  ON conversation_tags(conversation_id, tag);
