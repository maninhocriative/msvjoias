-- O que o agente precisa saber para conduzir quem responder.
--
-- Sem isto, a campanha entrega o cliente a um agente que nao sabe por que
-- aquela pessoa foi procurada: alguem recebe "faz tempo que nao conversamos",
-- responde "oi", e o agente atende como se fosse um contato novo qualquer.
--
-- Quem escreve isto e o conector do ChatGPT, junto com a campanha -- e por
-- isso o campo e texto livre, e nao uma lista de opcoes: a orientacao muda
-- conforme a estrategia, que e dele.
ALTER TABLE campaigns ADD COLUMN orientacao_agente TEXT;
