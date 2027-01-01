-- A autonomia em tres niveis.
--
-- Do documento: "Quero deixar quase tudo na mao dela, e ficar so com o que
-- pode dar prejuizo."
--
--   Nivel 1  faz sozinha
--   Nivel 2  faz e avisa depois
--   Nivel 3  so com o sim dele
--
-- ACAO QUE NAO ESTA NA TABELA E NIVEL 3. O padrao e pedir, nunca fazer: acao
-- nova nasce precisando do sim, e so desce de nivel quando ele aprovar uma a
-- uma.
CREATE TABLE IF NOT EXISTS acao_nivel (
  acao        TEXT PRIMARY KEY,
  nivel       INTEGER NOT NULL CHECK (nivel IN (1,2,3)),
  -- 1 quando o nivel foi aprovado por ele, 0 quando e o padrao do sistema
  aprovado    INTEGER NOT NULL DEFAULT 0,
  aprovado_em TEXT,
  observacao  TEXT,
  updated_at  TEXT NOT NULL
);

-- O registro do que ela fez sozinha. Uma tela le daqui.
CREATE TABLE IF NOT EXISTS acao_feita (
  id          TEXT PRIMARY KEY,
  agent_id    TEXT,
  acao        TEXT NOT NULL,
  nivel       INTEGER NOT NULL,
  para_quem   TEXT,
  resumo      TEXT NOT NULL,
  -- como desfazer, ou vazio quando nao da
  desfazer    TEXT,
  deu_certo   INTEGER NOT NULL DEFAULT 1,
  erro        TEXT,
  -- 1 durante a semana de ensaio: anota o que TERIA feito, sem fazer
  ensaio      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_acao_feita ON acao_feita (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acao_feita_quem ON acao_feita (para_quem, created_at DESC);

-- O "para tudo" e a semana de ensaio.
INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('autonomia_parada',  '0', datetime('now')),
  ('autonomia_ensaio',  '1', datetime('now')),
  ('autonomia_por_dia', '20', datetime('now')),
  ('autonomia_por_pessoa', '3', datetime('now'));

-- O nivel de partida de cada acao que existe hoje.
--
-- As de nivel 1 ja agem sozinhas hoje, e continuam. As de nivel 2 estao
-- SUGERIDAS, com aprovado = 0: enquanto ele nao aprovar uma a uma, o ensaio
-- so anota o que teria sido feito.
INSERT OR IGNORE INTO acao_nivel (acao, nivel, aprovado, observacao, updated_at) VALUES
  -- nivel 1: ja e assim hoje
  ('anotar_ficha',        1, 1, 'ja faz sozinha hoje', datetime('now')),
  ('anotar_pendencia',    1, 1, 'ja faz sozinha hoje', datetime('now')),
  ('anotar_memoria',      1, 1, 'ja faz sozinha hoje', datetime('now')),
  ('criar_vigia',         1, 1, 'ja vale na hora hoje', datetime('now')),
  ('encerrar_vigia',      1, 1, 'ja vale na hora hoje', datetime('now')),
  ('travar_conversa',     1, 1, 'ja vale na hora hoje', datetime('now')),
  ('ja_resolvi',          1, 1, 'ja vale na hora hoje', datetime('now')),
  ('arquivar_conversa',   1, 1, 'reversivel', datetime('now')),
  ('consultar',           1, 1, 'so leitura', datetime('now')),
  ('silenciar_avisos',    1, 1, 'ordem dele, e reversivel', datetime('now')),
  -- nivel 2 SUGERIDO: espera ele aprovar uma a uma
  ('cadastrar_cliente',   2, 0, 'sugerido; espera aprovacao', datetime('now')),
  ('mudar_etapa',         2, 0, 'sugerido; espera aprovacao', datetime('now')),
  ('marcar_reuniao',      2, 0, 'sugerido; espera aprovacao', datetime('now')),
  ('cancelar_mensagem',   2, 0, 'sugerido; espera aprovacao', datetime('now')),
  ('resolver_erro',       2, 0, 'sugerido; espera aprovacao', datetime('now')),
  -- nivel 3 PRESO no codigo: nem ele pode baixar pela tela
  ('cobrar',              3, 1, 'dinheiro: preso no codigo', datetime('now')),
  ('lancar',              3, 1, 'dinheiro: preso no codigo', datetime('now')),
  ('baixar_cobranca',     3, 1, 'dinheiro: preso no codigo', datetime('now')),
  ('emitir_recibo',       3, 1, 'dinheiro: preso no codigo', datetime('now')),
  ('criar_campanha',      3, 1, 'anuncio: preso no codigo', datetime('now')),
  ('mudar_campanha',      3, 1, 'anuncio: preso no codigo', datetime('now')),
  ('publicar',            3, 1, 'publicar: preso no codigo', datetime('now')),
  ('enviar_email',        3, 1, 'e-mail: preso no codigo', datetime('now')),
  ('apagar',              3, 1, 'apagar: preso no codigo', datetime('now')),
  ('mudar_permissao',     3, 1, 'permissao: preso no codigo', datetime('now')),
  ('mudar_nivel',         3, 1, 'nivel: preso no codigo', datetime('now')),
  ('mensagem_ao_cliente', 3, 1, 'mensagem a cliente nao se desfaz', datetime('now'));
