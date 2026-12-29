-- O que a Luna sabe.
--
-- Decidido com o Thiago em 29/12: a Luna nao responde sozinha por API. Quem
-- a aciona e o ChatGPT pelo conector, e por isso o que ela "sabe" precisa
-- estar legivel aqui -- o conector le antes de escrever qualquer resposta.
-- Sem isso, cada conversa comeca do zero e a IA inventa o que nao sabe.
CREATE TABLE IF NOT EXISTS agent_memories (
  id          TEXT PRIMARY KEY,

  /* De quem e esta memoria.
   *
   * Nulo quer dizer "de todos os agentes": o endereco da loja nao muda
   * conforme quem atende. Memoria presa a um agente seria copiada a cada
   * agente novo, e as copias envelheceriam em ritmos diferentes. */
  agent_id    TEXT REFERENCES agents(id) ON DELETE CASCADE,

  /* fato       — o que e verdade sobre a loja (endereco, prazo, pagamento)
   * regra      — o que ela pode e nao pode (teto de desconto, quando passar
   *              para humano). E a trava que impede a IA de inventar.
   * aprendizado— o que ela anotou sozinha de uma conversa; nasce para
   *              revisao, porque IA tambem anota bobagem.
   * cliente    — sobre uma pessoa especifica; vem com customer_id. */
  tipo        TEXT NOT NULL CHECK (tipo IN ('fato','regra','aprendizado','cliente')),

  conteudo    TEXT NOT NULL,

  /* So em memoria do tipo cliente. */
  customer_id TEXT REFERENCES customers(id) ON DELETE CASCADE,

  /* De onde veio: 'pessoa' (escrita na tela) ou 'agente' (anotada sozinha).
   * Separado de criado_por porque a confianca e diferente: o que a pessoa
   * escreveu vale; o que a IA anotou espera revisao. */
  origem      TEXT NOT NULL DEFAULT 'pessoa' CHECK (origem IN ('pessoa','agente')),

  /* Aprendizado do agente nasce nao revisado e NAO entra na resposta ate
   * alguem aprovar. Memoria que a IA escreveu e a IA le de volta, sem
   * ninguem olhar, e como ela se convence do que inventou. */
  revisado    INTEGER NOT NULL DEFAULT 1,

  criado_por  TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memorias_agente ON agent_memories (agent_id, tipo);
CREATE INDEX IF NOT EXISTS idx_memorias_cliente ON agent_memories (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_memorias_revisar ON agent_memories (revisado, created_at DESC) WHERE revisado = 0;
