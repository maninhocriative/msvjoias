-- Quando a supervisora precisa calar a boca.
--
-- Em 31/12 o Thiago mandou ela parar de avisar e nada aconteceu: nao existia
-- comando de parar, e o aviso nao e a agente falando -- e um cron que le o
-- banco e monta texto. A ordem dele nao tinha onde ser recebida.
--
-- Uma linha so, com a hora ate quando o silencio vale. Passou da hora, os
-- avisos voltam sozinhos: silencio permanente faz a pessoa perder o aviso que
-- importava e e pior do que aviso demais.

CREATE TABLE IF NOT EXISTS aviso_silencio (
  id          INTEGER PRIMARY KEY CHECK (id = 1),  -- so existe uma
  ate         TEXT    NOT NULL,                    -- ISO, UTC
  motivo      TEXT,                                -- o que ele escreveu
  created_at  TEXT    NOT NULL
);

-- O intervalo entre avisos, que ele quer poder afrouxar sem mexer em codigo.
INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('aviso_intervalo_min', '60', datetime('now'));
