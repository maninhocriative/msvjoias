-- A trava de quem esta no celular dele.
--
-- Do documento: "Minha familia as vezes fala com ela pelo meu celular.
-- Quando a trava de outra pessoa estiver fechada, o servidor nao busca nem
-- entrega nada particular. So eu abro, no CRM."
--
-- FECHAR e barato e reversivel; ABRIR e que precisa de decisao. Por isso
-- fechar vale por comando na conversa, e abrir so na tela.
INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('trava_do_dono_fechada', '0', datetime('now'));

INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('trava_do_dono_motivo', '', datetime('now'));
