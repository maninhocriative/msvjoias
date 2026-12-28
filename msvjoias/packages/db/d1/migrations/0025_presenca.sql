-- Presenca de verdade, informada pelo WhatsApp.
--
-- Ate agora a tela deduzia "visto por ultimo" da ultima mensagem: se a
-- pessoa escreveu as 14h, dizia "visto as 14h". Isso nao e presenca -- e a
-- hora em que ela FALOU. Quem abriu o WhatsApp as 20h e nao escreveu
-- aparecia como sumido desde as 14h.
--
-- O WhatsApp informa presenca de verdade, mas SO de quem permite: a pessoa
-- pode esconder "visto por ultimo" nas configuracoes de privacidade dela.
-- Por isso guardamos tambem se ja chegou alguma informacao -- sem isso, nao
-- da para distinguir "nunca vi" de "esta sumido ha muito tempo", e a tela
-- acabaria inventando uma certeza que ninguem tem.
ALTER TABLE conversations ADD COLUMN presence_status TEXT;
ALTER TABLE conversations ADD COLUMN presence_at TEXT;
