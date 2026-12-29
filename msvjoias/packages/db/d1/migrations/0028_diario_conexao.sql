-- Diário da conexão do WhatsApp.
--
-- Hoje o estado só existe na memória do gateway: quando o número cai e volta,
-- não sobra registro de quando caiu, por qual código, nem quantas vezes. Sem
-- isso não dá para distinguir uma queda isolada de um número em degradação.
CREATE TABLE IF NOT EXISTS whatsapp_connection_log (
  id TEXT PRIMARY KEY,
  -- aguardando_qr | conectando | conectado | desconectado | sessao_apagada
  estado TEXT NOT NULL,
  -- código devolvido pelo WhatsApp na queda (440, 515, 401...); nulo quando subiu
  codigo INTEGER,
  -- o que o gateway decidiu fazer: tentar | reabrir | apagar | substituida | recusada
  decisao TEXT,
  -- quantas quedas seguidas com o mesmo código até aqui
  seguidas INTEGER NOT NULL DEFAULT 0,
  -- número pareado, quando conhecido
  telefone TEXT,
  -- identificador da instância do gateway que escreveu a linha
  instancia TEXT,
  detalhe TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wa_log_tempo ON whatsapp_connection_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_log_estado ON whatsapp_connection_log (estado, created_at DESC);
