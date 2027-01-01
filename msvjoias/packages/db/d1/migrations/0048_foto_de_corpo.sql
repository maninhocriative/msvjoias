-- A foto de corpo inteiro, para dentro do card.
--
-- `foto_key` continua sendo o RETRATO: e o que vai no avatar redondo, na
-- lista e no topo da pagina dela. Sao usos diferentes e recortes diferentes:
-- retrato cortado em circulo funciona; corpo inteiro cortado em circulo vira
-- um borrao.
--
-- A de corpo tem fundo transparente de proposito, para o card poder usar
-- como figura, com o degrade do sistema atras.
ALTER TABLE agents ADD COLUMN foto_corpo_key TEXT;

UPDATE agents SET foto_key = 'agentes/mel/avatar.png',
                  foto_corpo_key = 'agentes/mel/corpo.png',
                  updated_at = datetime('now')
 WHERE atende_cliente = 0;
