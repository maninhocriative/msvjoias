-- O passe da gaveta particular.
--
-- Pedido dele em 01/01: "a senha vai ser a mesma do sistema que eu uso como
-- admin para mim entrar... so eu tenho essa senha".
--
-- O servidor NAO CONSEGUE ler a senha de admin: ela mora embaralhada no
-- Supabase, e nem o Supabase desembaralha. O que da para fazer e PERGUNTAR:
-- "essa senha e a dele?". O Supabase responde sim ou nao.
--
-- Como a pergunta custa uma ida a internet, nao da para faze-la a cada
-- carregamento da tela -- e mandar a senha de admin em todo pedido seria
-- passeia-la por lugar demais. Entao: ele digita UMA vez, o servidor
-- pergunta, e devolve um PASSE curto. A tela manda o passe, nao a senha.
--
-- O passe e guardado como hash, igual a senha: quem abrir o banco ve letras.
CREATE TABLE IF NOT EXISTS particular_passe (
  id         TEXT PRIMARY KEY,
  passe_hash TEXT NOT NULL,
  -- de quem e o passe: um passe nao abre a gaveta para outra pessoa
  user_id    TEXT NOT NULL,
  email      TEXT,
  expira_em  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  usado_em   TEXT
);
CREATE INDEX IF NOT EXISTS idx_passe ON particular_passe (passe_hash, expira_em);

-- A gaveta passa a nascer TRANCADA.
--
-- Antes, sem senha definida, ela ficava aberta -- e ele nunca criou uma.
-- Agora a chave ja existe: e a mesma com que ele entra no sistema.
INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES
  ('particular_usa_senha_admin', '1', datetime('now'));
