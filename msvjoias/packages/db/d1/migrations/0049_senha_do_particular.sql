-- A senha da gaveta particular.
--
-- Pedido dele: "essa parte de meu e dela precisa ter uma senha".
--
-- Guardada como HASH, nunca em texto. O servidor compara o hash; quem abrir
-- o banco ve uma linha de letras, nao a senha.
--
-- Por que o salt fica aqui e nao no codigo: assim da para trocar a senha sem
-- publicar nada.
INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('particular_senha_hash', '', datetime('now')),
  ('particular_senha_salt', '', datetime('now')),
  -- quanto tempo a gaveta fica aberta depois de acertar, em minutos
  ('particular_minutos',    '20', datetime('now'));
