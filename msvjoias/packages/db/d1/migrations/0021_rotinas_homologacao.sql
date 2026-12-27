-- Rotinas de atendimento: a base, em homologacao.
--
-- NAO APLICAR EM PRODUCAO NESTA FASE. O Thiago pediu a base montada e
-- testada, sem gatilho escolhido e sem envio real. Aplicar isto em producao
-- nao quebra nada por si so -- tudo nasce desligado -- mas a ordem foi
-- explicita, e ordem explicita vale mais do que a avaliacao de quem executa.
--
-- O desenho em uma frase: um evento cria uma EXECUCAO; um worker pede a
-- rascunho a IA; a pessoa aprova; so entao o envio acontece. Cada passo
-- deixa registro de status e motivo, porque rotina que falha calada e pior
-- do que rotina que nao existe.

-- ---------------------------------------------------------------- gatilhos
-- Catalogo do que PODERIA disparar uma rotina. Tudo nasce desligado: a
-- escolha de qual ligar primeiro e do Thiago, e ele disse que decide depois.
CREATE TABLE IF NOT EXISTS routine_triggers (
  slug         TEXT PRIMARY KEY,
  label        TEXT NOT NULL,
  description  TEXT NOT NULL,
  -- 0 = desligado. Nenhum gatilho e ligado por migracao: so pela tela, de
  -- proposito, por alguem que saiba o que vai acontecer.
  enabled      INTEGER NOT NULL DEFAULT 0,
  -- JSON com o que aquele gatilho precisa saber (janela de horas, etapa...)
  config_json  TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- --------------------------------------------------------------- execucoes
-- Uma linha por vez que uma rotina rodou. E a "tarefa" do pedido: nasce no
-- evento, recebe o rascunho da IA, espera aprovacao e termina em enviado ou
-- bloqueado.
CREATE TABLE IF NOT EXISTS routine_runs (
  id                TEXT PRIMARY KEY,
  trigger_slug      TEXT NOT NULL,

  /* Chave do evento que criou esta execucao.
   *
   * UNICA de proposito: e isto que impede a mesma coisa virar duas
   * execucoes. O mesmo webhook reentregue, o mesmo cron rodando duas vezes,
   * o mesmo clique dado em dobro -- todos chegam com a mesma chave e o
   * segundo esbarra no indice em vez de criar tarefa nova. */
  event_key         TEXT NOT NULL,

  conversation_id   TEXT,

  /* pendente -> executando -> aguardando_aprovacao -> aprovada -> enviada
   *                        \-> falhou                \-> bloqueada
   * cancelada sai de qualquer ponto. */
  status            TEXT NOT NULL DEFAULT 'pendente',

  /* Quando a rotina mostra um produto, e o SKU dele.
   *
   * Guardamos o SKU, nao a foto nem o preco: assim o card sai com o dado
   * ATUAL do catalogo na hora do envio. Congelar preco aqui faria a rotina
   * mandar valor velho depois de um reajuste. */
  product_sku       TEXT,

  -- o que a IA escreveu, e com que contexto
  draft             TEXT,
  draft_at          TEXT,
  draft_model       TEXT,
  draft_context_json TEXT,

  /* Retrato da conversa no momento do rascunho.
   *
   * Serve para uma pergunta so: mudou alguma coisa desde que a IA escreveu?
   * Se o cliente mandou outra mensagem, ou um atendente ja respondeu, o
   * rascunho ficou velho e nao pode sair como se nada tivesse acontecido. */
  conversation_fingerprint TEXT,

  approved_by       TEXT,
  approved_at       TEXT,

  sent_at           TEXT,
  -- id da mensagem criada pelo envio (ou o simulado, em homologacao)
  sent_message_id   TEXT,
  -- 1 enquanto o envio real estiver desligado
  simulated         INTEGER NOT NULL DEFAULT 1,

  -- por que parou, em palavras que a pessoa entenda na tela
  blocked_reason    TEXT,
  error            TEXT,

  attempts          INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_routine_runs_event ON routine_runs(event_key);
CREATE INDEX IF NOT EXISTS idx_routine_runs_status ON routine_runs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_routine_runs_conversa ON routine_runs(conversation_id, created_at);

-- ------------------------------------------------------------------ trilha
-- Cada passo de cada execucao. Existe para responder "por que esta parada?"
-- sem ter de ler log de servidor.
CREATE TABLE IF NOT EXISTS routine_run_events (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL,
  status      TEXT NOT NULL,
  reason      TEXT,
  actor       TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_routine_run_events_run ON routine_run_events(run_id, created_at);

-- Os gatilhos que fazem sentido neste CRM, todos DESLIGADOS. Isto e uma
-- lista para o Thiago escolher, nao uma decisao tomada.
INSERT OR IGNORE INTO routine_triggers (slug, label, description, enabled, created_at, updated_at) VALUES
  ('mensagem_sem_resposta', 'Cliente esperando resposta',
   'Cliente mandou mensagem e ninguem respondeu dentro da janela combinada.', 0, datetime('now'), datetime('now')),
  ('orcamento_sem_retorno', 'Orcou e sumiu',
   'Recebeu orcamento e nao respondeu desde entao.', 0, datetime('now'), datetime('now')),
  ('pagamento_pendente', 'Pedido esperando pagamento',
   'Pedido parado na etapa de pagamento ha mais tempo que o combinado.', 0, datetime('now'), datetime('now')),
  ('pedido_pronto', 'Pedido pronto para retirada',
   'Pedido mudou para pronto e o cliente ainda nao foi avisado.', 0, datetime('now'), datetime('now')),
  ('pos_venda', 'Pos-venda',
   'Passou o prazo combinado depois da entrega; vale perguntar como ficou.', 0, datetime('now'), datetime('now')),
  ('aniversario_cliente', 'Aniversario do cliente',
   'Data de aniversario cadastrada, para uma mensagem no dia.', 0, datetime('now'), datetime('now')),
  ('carrinho_de_catalogo', 'Viu o catalogo e parou',
   'Recebeu os cards do catalogo e nao respondeu.', 0, datetime('now'), datetime('now')),
  ('reativacao_inativo', 'Cliente sumido',
   'Comprou antes e esta ha muito tempo sem falar com a loja.', 0, datetime('now'), datetime('now'));
