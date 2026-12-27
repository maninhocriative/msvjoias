-- Guarda valores soltos do sistema: cópia da sessão do WhatsApp, tokens de
-- serviço, marcas de "já rodou isto".
--
-- Separado de `integration_secrets` de propósito: aquela tabela é o API Hub,
-- com campos declarados, validação e histórico. Esta é só chave e valor, para
-- o que não é configuração de ninguém — como a sessão do WhatsApp, que chega
-- cifrada do gateway e o CRM guarda sem saber o conteúdo.

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
