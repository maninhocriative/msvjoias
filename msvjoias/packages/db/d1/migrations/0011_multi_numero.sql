-- Dois numeros de WhatsApp no mesmo chat.
--
-- O gateway Baileys atende um numero. Se um dia entrar uma instancia Z-API com
-- um segundo numero, as duas conversas devem aparecer no MESMO inbox, com um
-- rotulo dizendo por qual numero a conversa entrou.
--
-- `channel_accounts` ja existia, mas nada apontava para ela: sem este vinculo
-- as mensagens dos dois numeros ficariam indistinguiveis.

ALTER TABLE conversations ADD COLUMN channel_account_id TEXT;
ALTER TABLE messages ADD COLUMN channel_account_id TEXT;
ALTER TABLE outbox_messages ADD COLUMN channel_account_id TEXT;

CREATE INDEX IF NOT EXISTS idx_conversations_channel_account
  ON conversations(channel_account_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_channel_account
  ON messages(channel_account_id);

-- Rotulo curto que a tela mostra no card da conversa ("Comercial 2").
ALTER TABLE channel_accounts ADD COLUMN short_label TEXT;
-- Numero em E.164 sem "+", para casar com o que o provedor entrega.
ALTER TABLE channel_accounts ADD COLUMN phone TEXT;
-- Conta usada quando a conversa nao diz por onde entrou.
ALTER TABLE channel_accounts ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_accounts_provider_externo
  ON channel_accounts(provider, external_account_id);

-- As duas contas previstas. Ficam inativas ate alguem configurar o provedor.
INSERT OR IGNORE INTO channel_accounts
  (id, channel, provider, external_account_id, display_name, short_label, status, is_default, created_at, updated_at)
VALUES
  ('wa-gateway', 'whatsapp', 'baileys', 'gateway-principal', 'WhatsApp principal (gateway)', 'Principal', 'inativo', 1, datetime('now'), datetime('now')),
  ('wa-zapi',    'whatsapp', 'zapi',    'instancia-zapi',    'WhatsApp segundo numero (Z-API)', 'Comercial 2', 'inativo', 0, datetime('now'), datetime('now'));
