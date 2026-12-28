-- Agentes de IA, no D1.
--
-- Decidido com o Thiago em 27/12: os agentes rodam na Cloudflare e leem o
-- que acontece DE AGORA EM DIANTE. As 43.735 mensagens antigas ficam no
-- Supabase, para consulta em campanha -- nao sao a memoria do agente.
--
-- Por que aqui e nao no Supabase: o agente roda no Worker e precisa ler a
-- conversa a cada mensagem que chega. Dados no Supabase seriam uma ida a
-- internet por leitura, com latencia que o cliente sente -- e o plano free
-- de la pausa o projeto depois de uma semana parado, o que derrubaria o
-- atendimento sem aviso.

CREATE TABLE IF NOT EXISTS agents (
  id          TEXT PRIMARY KEY,
  nome        TEXT NOT NULL,
  -- o que ele faz, em uma frase, para aparecer no card
  papel       TEXT,

  /* Foto do agente no R2, como as do catalogo.
   *
   * Guardamos a chave, nao a URL: a URL nasce na hora de mostrar, entao
   * trocar a foto vale em todo lugar de uma vez. Mesma licao do card de
   * produto, onde a URL congelada deixou cards sem imagem. */
  foto_key    TEXT,

  modelo      TEXT NOT NULL DEFAULT 'gpt-4.1-mini',
  -- as instrucoes que definem como ele fala e o que pode fazer
  instrucoes  TEXT,

  /* Nasce DESLIGADO, sempre.
   *
   * Agente ligado atende cliente sozinho. Criar e ligar precisam ser dois
   * gestos: quem cria esta escrevendo, quem liga esta decidindo. */
  ativo       INTEGER NOT NULL DEFAULT 0,

  -- quantas conversas ele pode ter ao mesmo tempo; 0 = sem teto
  limite_conversas INTEGER NOT NULL DEFAULT 0,

  criado_por  TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_nome ON agents(nome);
CREATE INDEX IF NOT EXISTS idx_agents_ativo ON agents(ativo);
