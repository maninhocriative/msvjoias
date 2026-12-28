-- Campanhas: quem recebe, quando, e por que NAO recebe.
--
-- O contexto que decidiu este desenho: a base tem 2.007 contatos, e 2.005
-- deles estao parados ha mais de 90 dias -- vieram importados do sistema
-- antigo, sem nenhuma conversa no CRM novo. Disparar para essa lista e o
-- caminho mais curto para o numero ser bloqueado: gente que nunca falou com
-- a loja responde "quem e voce?" ou denuncia como spam, e o WhatsApp lê isso
-- como sinal de abuso.
--
-- Por isso a parte mais importante aqui nao e o envio: e a trava. Cada
-- pessoa que NAO recebe fica registrada com o motivo, porque campanha que
-- pula gente em silencio vira "mandei para 2.000 e so 300 sairam" sem
-- ninguem saber o porque.

-- ------------------------------------------------------------- campanhas
CREATE TABLE IF NOT EXISTS campaigns (
  id            TEXT PRIMARY KEY,
  nome          TEXT NOT NULL,
  objetivo      TEXT,

  /* rascunho -> revisao -> aprovada -> rodando -> concluida
   *                     \-> recusada  \-> pausada
   * Nenhuma campanha sai de rascunho para rodando sozinha: a aprovacao e
   * de uma pessoa, com nome e hora. */
  status        TEXT NOT NULL DEFAULT 'rascunho',

  -- o texto que vai sair; {{primeiro_nome}} e trocado no envio
  mensagem      TEXT,
  -- SKU quando a campanha mostra uma peca (sai como card, nao como link)
  product_sku   TEXT,

  -- JSON com os filtros do publico, para refazer a conta e auditar depois
  publico_json  TEXT,

  /* Tetos desta campanha. Nascem conservadores de proposito: e mais facil
   * aumentar depois de ver que correu bem do que recuperar um numero
   * bloqueado. */
  teto_por_dia  INTEGER NOT NULL DEFAULT 30,

  criada_por    TEXT,
  aprovada_por  TEXT,
  aprovada_em   TEXT,

  total_previsto INTEGER NOT NULL DEFAULT 0,
  total_enviado  INTEGER NOT NULL DEFAULT 0,
  total_pulado   INTEGER NOT NULL DEFAULT 0,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status, created_at DESC);

-- --------------------------------------------------------------- publico
-- Uma linha por pessoa que a campanha considerou -- inclusive quem foi
-- descartado, com o motivo.
CREATE TABLE IF NOT EXISTS campaign_targets (
  id            TEXT PRIMARY KEY,
  campaign_id   TEXT NOT NULL,
  customer_id   TEXT,
  phone         TEXT NOT NULL,
  nome          TEXT,

  -- previsto | enviado | pulado | falhou
  status        TEXT NOT NULL DEFAULT 'previsto',
  -- em palavras: "recebeu campanha ha 6 dias", "pediu para nao receber"
  motivo        TEXT,

  outbox_id     TEXT,
  scheduled_for TEXT,
  sent_at       TEXT,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
);
-- ninguem entra duas vezes na mesma campanha, nem por recalculo
CREATE UNIQUE INDEX IF NOT EXISTS idx_targets_unico ON campaign_targets(campaign_id, phone);
CREATE INDEX IF NOT EXISTS idx_targets_status ON campaign_targets(campaign_id, status);

-- ------------------------------------------------------------ frequencia
/* Historico de contato de marketing, separado das mensagens.
 *
 * Existe para a regra de frequencia funcionar ENTRE campanhas: sem isto,
 * tres campanhas no mesmo mes mandariam para a mesma pessoa tres vezes, cada
 * uma achando que era a primeira. */
CREATE TABLE IF NOT EXISTS marketing_contacts (
  id          TEXT PRIMARY KEY,
  customer_id TEXT,
  phone       TEXT NOT NULL,
  campaign_id TEXT,
  sent_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_phone ON marketing_contacts(phone, sent_at DESC);

-- --------------------------------------------------------------- politica
/* As regras que valem para TODAS as campanhas, numa linha so.
 *
 * Ficam no banco, e nao no codigo, para o Thiago poder apertar ou afrouxar
 * sem esperar deploy -- e para ficar registrado quem mudou e quando. */
CREATE TABLE IF NOT EXISTS campaign_policy (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  -- dias que precisam passar antes de a mesma pessoa receber de novo
  intervalo_minimo_dias INTEGER NOT NULL DEFAULT 30,
  -- teto diario somando TODAS as campanhas; o gateway tem o dele tambem
  teto_dia              INTEGER NOT NULL DEFAULT 60,
  -- janela de horario, em Manaus (UTC-4). Mensagem de loja de madrugada
  -- irrita e faz a pessoa bloquear.
  hora_inicio           INTEGER NOT NULL DEFAULT 9,
  hora_fim              INTEGER NOT NULL DEFAULT 20,
  -- 1=segunda ... 7=domingo
  dias_semana           TEXT NOT NULL DEFAULT '1,2,3,4,5,6',
  updated_by            TEXT,
  updated_at            TEXT NOT NULL
);

INSERT OR IGNORE INTO campaign_policy (id, updated_at) VALUES (1, datetime('now'));
