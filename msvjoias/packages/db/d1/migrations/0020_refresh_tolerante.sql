-- Renovacao do conector sem perder a conexao.
--
-- O problema: ao renovar, o refresh antigo era revogado na hora. Se a
-- resposta nao chegasse ao ChatGPT -- rede caindo, timeout, ou duas
-- renovacoes ao mesmo tempo -- ele ficava com um refresh morto, e a unica
-- saida era reconectar a mao.
--
-- A solucao sem abrir buraco: o refresh antigo vira "rotacionado", nao
-- revogado. Reapresentado logo depois, dentro de uma janela curta, vale como
-- repeticao e rende um par novo. Reapresentado muito tempo depois, e sinal de
-- que alguem copiou o refresh: ai a familia inteira cai de uma vez.

ALTER TABLE oauth_tokens ADD COLUMN rotated_at TEXT;

-- Todos os tokens que descendem de uma mesma autorizacao. Serve para derrubar
-- a cadeia toda quando um refresh roubado aparece.
ALTER TABLE oauth_tokens ADD COLUMN family_id TEXT;

CREATE INDEX IF NOT EXISTS idx_oauth_tokens_family ON oauth_tokens(family_id);

-- Os tokens que ja existem viram cada um a sua propria familia.
UPDATE oauth_tokens SET family_id = id WHERE family_id IS NULL;
