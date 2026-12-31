-- Uma pessoa, uma linha -- agora tambem em customers.
--
-- Aplicado na producao em 31/12/2026. Os 2.007 contatos importados eram, na
-- verdade, 1.982 pessoas: 25 estavam cadastradas duas vezes, uma com o nono
-- digito e outra sem. Mesmo mecanismo que criou as duas conversas do dono e
-- fez a supervisora avisar ele sobre ele mesmo por dois dias.
--
-- A JUNCAO EM SI NAO ESTA NESTE ARQUIVO, DE PROPOSITO.
--
-- Ela foi feita por comandos gerados a partir dos dados, e esses comandos
-- carregam nome e telefone de cliente. Este repositorio e PUBLICO: dado
-- pessoal nao entra aqui. Os comandos que rodaram, e as 50 linhas como
-- estavam antes, ficam fora do repositorio, em
-- backups/customers-duplicados-2026-12-31.json (pasta no .gitignore).
--
-- Como foi decidido quem fica: vence o cadastro com mais informacao; empate
-- vai para o mais antigo, que e quem a loja conheceu primeiro. Campo vazio no
-- vencedor recebeu o valor do outro, quando havia. Nenhum nome foi jogado
-- fora: em 14 pares os dois cadastros traziam nomes diferentes para o mesmo
-- numero, e o nome do cadastro que saiu foi para `notes`. Nenhuma das 50
-- linhas tinha venda, pedido, etiqueta, cashback ou referencia em outra
-- tabela -- eram linhas de contato puras.
--
-- O que ESTE arquivo faz e so o que vale para qualquer banco: trancar a porta.
-- Num banco ainda com repetidos, este indice FALHA de proposito -- junte
-- primeiro, senao a trava entraria escondendo o problema.

CREATE UNIQUE INDEX IF NOT EXISTS idx_clientes_uma_por_pessoa
  ON customers (phone_key) WHERE phone_key IS NOT NULL;
