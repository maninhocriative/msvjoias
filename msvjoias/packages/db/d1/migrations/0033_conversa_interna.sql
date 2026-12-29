-- Conversa que nao e atendimento.
--
-- A Mel manda relatorio ao Thiago pelo WhatsApp. Isso precisa de uma
-- conversa, porque a fila de envio exige uma -- mas essa conversa nao e
-- atendimento: nao conta como cliente esperando, nao entra em campanha, nao
-- aparece na base que a IA analisa. Sem esta marca, o dono do sistema vira
-- um cliente da loja nas proprias metricas.
ALTER TABLE conversations ADD COLUMN interna INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_conversas_internas ON conversations (interna) WHERE interna = 1;
