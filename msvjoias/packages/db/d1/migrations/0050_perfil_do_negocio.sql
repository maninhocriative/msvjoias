-- O perfil do negocio: o que a agente de atendimento precisa saber.
--
-- Hoje a persona da Luna e texto de joalheria escrito no banco. Para o mesmo
-- agente atender uma clinica ou um pet shop, isso nao pode ser codigo nem
-- texto solto: precisa ser CAMPO, preenchido numa tela, por quem comprou.
--
-- Esta tabela e o que separa "o produto" de "a MSV Joias".
CREATE TABLE IF NOT EXISTS perfil_negocio (
  id            INTEGER PRIMARY KEY CHECK (id = 1),

  -- quem e o negocio
  nome          TEXT NOT NULL DEFAULT '',
  ramo          TEXT NOT NULL DEFAULT '',   -- joalheria, clinica, pet shop...
  cidade        TEXT NOT NULL DEFAULT '',
  -- como a agente se apresenta
  agente_nome   TEXT NOT NULL DEFAULT '',
  tom           TEXT NOT NULL DEFAULT 'proximo',  -- proximo | neutro | formal

  -- o que o cliente mais pergunta, e que o bot comum erra
  horario       TEXT NOT NULL DEFAULT '',
  endereco      TEXT NOT NULL DEFAULT '',
  entrega       TEXT NOT NULL DEFAULT '',
  pagamento     TEXT NOT NULL DEFAULT '',
  garantia      TEXT NOT NULL DEFAULT '',
  trocas        TEXT NOT NULL DEFAULT '',

  -- AS TRAVAS. E isto que separa de um bot de mercado.
  -- O que ela NUNCA pode prometer, por escrito, na lingua do dono.
  nunca_prometa TEXT NOT NULL DEFAULT '',
  -- Quando ela para e chama gente.
  chamar_humano TEXT NOT NULL DEFAULT '',
  -- O que o negocio NAO faz, para ela nao inventar que faz.
  nao_fazemos   TEXT NOT NULL DEFAULT '',

  -- horario de atendimento, em Manaus; fora disso ela avisa e nao promete
  atende_de     INTEGER NOT NULL DEFAULT 8,
  atende_ate    INTEGER NOT NULL DEFAULT 20,

  atualizado_em TEXT NOT NULL
);

-- As perguntas que aparecem toda semana, com a resposta do dono.
--
-- Separado do perfil porque cresce: e aqui que o dono ensina o negocio dele
-- a agente, sem precisar de mim.
CREATE TABLE IF NOT EXISTS perfil_resposta (
  id          TEXT PRIMARY KEY,
  pergunta    TEXT NOT NULL,
  resposta    TEXT NOT NULL,
  -- quantas vezes a agente usou: mostra o que vale a pena ter
  usada       INTEGER NOT NULL DEFAULT 0,
  ligada      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_perfil_resposta ON perfil_resposta (ligada, usada DESC);

-- O perfil da MSV Joias, para o sistema nao nascer vazio.
INSERT OR IGNORE INTO perfil_negocio
  (id, nome, ramo, cidade, agente_nome, tom, atualizado_em)
VALUES
  (1, 'MSV Joias / ACIUM', 'joalheria', 'Manaus, AM', 'Luna', 'proximo', datetime('now'));
