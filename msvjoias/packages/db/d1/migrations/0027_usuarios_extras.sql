-- O que falta no perfil de quem usa o sistema.
--
-- A conta em si (login, senha, e-mail) fica no Supabase Auth, que e quem
-- autentica -- isso nao muda. O que entra aqui e o resto do perfil: a foto,
-- que vai para o R2 da Cloudflare e nao faria sentido guardar do outro lado,
-- e o cargo escrito como a loja fala, que nem sempre casa com o papel
-- tecnico do sistema.
--
-- Guardamos a CHAVE da foto, nao a URL: trocar a foto vale em todo lugar de
-- uma vez. Mesma licao do card de produto, onde URL congelada deixou card
-- sem imagem.
CREATE TABLE IF NOT EXISTS user_extras (
  user_id     TEXT PRIMARY KEY,
  avatar_key  TEXT,
  -- "Vendedora de balcao", "Gerente da loja": o que a pessoa faz, em
  -- palavras da loja. O papel do sistema continua sendo quem manda no acesso.
  cargo       TEXT,
  telefone    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
