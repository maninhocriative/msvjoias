# Os meus erros neste sistema, e o que cada um ensinou

Registro honesto, em ordem de quando aconteceram. Não é desabafo: cada item
termina na **trava** que hoje impede a repetição, ou no buraco que ainda
existe. O Thiago pediu isto com estas palavras:

> *"eu preciso que você crie memórias MD dentro do nosso repositório para você
> começar a entender os seus erros e fazer checagens ao invés de ficar
> adivinhando"*

As checagens estão em [antes-de-codar.md](antes-de-codar.md). Aqui está o
**porquê** de cada uma existir.

---

## O padrão, em uma frase

**Eu escrevo código contra o que SUPONHO que o sistema faz, em vez de ler.**
Depois escrevo um teste que confirma a minha suposição — ele passa verde e
não me diz nada.

O defeito que isso produz é sempre do mesmo tipo: **falha calado**. Não dá
erro, não aparece em log, não quebra teste. A tabela fica vazia, a trava não
prende, o pedido morre antes de sair da máquina.

E tem um agravante estrutural: **eu não entro no sistema.** A senha é dele.
Então tudo que o compilador e os testes não pegam chega nele. Ele virou o meu
teste de integração — e foi por isso que a mesma tela voltou feia três vezes.

---

## 1. Dez avisos automáticos de madrugada, e a Meta restringiu o número

**29/12/2026.** O pior de todos, porque teve consequência fora do computador.

A agente mandava aviso atrás de aviso para o número dele durante a noite. A
Meta leu aquilo como disparo e restringiu a conta.

A causa: **a "porta única" de envio não era única.** O comentário no topo do
arquivo prometia que um teste garantia que ninguém escrevia na fila por fora.
O teste nomeava os dois arquivos que eu já tinha migrado — e havia **seis**
outros caminhos escrevendo direto em `outbox_messages`, incluindo a agente
respondendo cliente.

**Trava:** `envio/porta.test.ts` varre a árvore inteira procurando
`INSERT INTO outbox_messages`. Lista de permitidos com dois nomes virou
varredura. Provada: ao ser ligada, ela nomeou os seis.

**Lição:** teste que confere uma LISTA que eu escrevi confirma a minha
suposição. Teste que varre o código encontra o que eu não sabia que existia.

---

## 2. O freio de emergência mentia

Ele mandava parar tudo. O código fazia `pararTudo(...).catch(() => {})` e
respondia **"Parei."** sempre — inclusive quando o banco recusava.

Um freio que diz que parou sem ter parado é pior do que não ter freio: ele
tira a pessoa do estado de alerta no momento em que ela mais precisa estar.

**Conserto:** ou para e diz que parou, ou diz que NÃO conseguiu e manda
desconectar o número no painel, que corta na hora.

**Lição:** `catch` vazio em cima de uma promessa ao usuário é uma mentira com
sintaxe válida.

---

## 3. Tabela lida em três lugares e escrita em nenhum

`agent_pendencias` era consultada pela ficha do cliente, pelo resumo do dia e
pela tela. **Ninguém gravava nela.** Ela respondia "nada pendente" para
sempre, e isso não dá para descobrir olhando: um dia sem pendência parece só
um dia calmo.

`agent_assuntos` não era nem lida nem escrita. Foi a segunda vez que eu criei
tabela que ninguém alimentava.

**Trava:** `agentes/tabelas-orfas.test.ts`. Provada desligando o gravador de
propósito.

**Lição:** antes de dizer que uma peça está pronta, conferir que alguém CHAMA
e alguém ESCREVE. **Tabela vazia não grita; ela mente calada.**

---

## 4. O banco recusava `mes` e `ano`, e o INSERT caía num catch

`agent_resumos.tipo` tinha `CHECK (tipo IN ('dia','semana'))`. O código
gravava também `mes` e `ano`. O INSERT falhava dentro de um `try/catch`.

**Resumo do mês e do ano nunca gravaram.** Ele descobriria daqui a um mês,
perguntando o que aconteceu em janeiro — quando já não daria para
reconstruir, porque o resumo do mês se faz das semanas e as semanas
envelhecem.

**Trava:** `agentes/valores-do-banco.test.ts` lê todo `CHECK (coluna IN ...)`
das migrações e compara com as listas do código. Provada pondo `"decada"`.

---

## 5. Inventei um papel que não existe

Escrevi `PAPEIS_QUE_ABREM = ["owner", "admin"]` de cabeça. **Não existe
`owner` neste sistema**: os papéis são `master_admin`, `admin`, `gerente`,
`gestor` e `vendedor`. Ele é `master_admin`.

Eu o barrava antes de sequer perguntar a senha. Nenhuma senha abriria.

**Trava:** `agentes/senha-do-admin.test.ts` compara a lista com a de
`normalizeRole`. Provada pondo `owner` de volta.

---

## 6. Um erro de digitação deslogava ele do sistema

A recusa de senha saía como **401**. A tela trata 401 como "a sessão morreu" e
faz `signOut()` + `reload()`. Então errar a senha da gaveta o jogava para fora
do sistema inteiro.

**Conserto:** 422 para senha errada, 429 para excesso de tentativas. E a tela
só desloga num 401 que realmente fale de sessão.

**Lição:** o código de status não é decoração. **Pergunte o que a outra ponta
FAZ com essa resposta** antes de escolher o número.

---

## 7. A senha estava certa e o navegador cancelava a busca seguinte

**01/01/2027.** A tela passou a mandar o cabeçalho `x-passe-particular`, e eu
não o pus na lista do CORS.

O servidor aceitava a senha e devolvia o passe. A busca seguinte era
**cancelada pelo navegador antes de sair da máquina** — sem log no servidor,
porque o servidor nunca foi chamado. E o React guarda o dado anterior, então
a mesma tranca era redesenhada sem uma palavra.

Do lado dele: *"a senha nem entra"*.

O comentário no topo do próprio `cors.ts` **descrevia esse defeito**, porque
já tinha acontecido com o método PUT. Eu li e acrescentei um cabeçalho logo
abaixo sem pôr na lista.

**Trava:** `http/cors.test.ts` lê o código da tela e exige cada cabeçalho na
lista. Provada tirando o nome.

**Lição, e é a maior daqui:** quando uma ação pode dar certo no servidor e
falhar na volta, **a tela tem de DIZER**. Redesenhar o mesmo estado é mentir
calado.

---

## 8. Entreguei design três vezes sem nunca ter visto a tela

**02/01/2027.** Ele reclamou do design duas vezes; na segunda, depois de eu ter
"redesenhado". As palavras dele: *"Eu peço para melhorar um design, você não
melhora."*

O motivo de fundo não era preguiça: **eu nunca tinha visto a tela.** Eu não
entro no sistema, então escrevia CSS no escuro e perguntava a ele se tinha
ficado bom. Ele era o meu monitor.

**Conserto estrutural:** `apps/web/vitrine.html` — os componentes de verdade,
com dados de mentira, numa página local, sem login. Rodar com
`npx vite dev` e abrir `/vitrine.html`.

Com ela eu achei em dez minutos dois defeitos que ele vinha apontando sem eu
entender:

- **o botão "Guardar" 22px abaixo do campo**, porque `align-items: end` numa
  linha flex alinha pelo fim do BLOCO — e o fim é a linha da dica, não o
  campo;
- **a explicação da tranca espremida em 34 caracteres** dentro de um card de
  420px, virando cinco linhas curtas e centralizadas.

**E a vitrine quase me traiu na primeira tentativa:** escolhi as folhas de
estilo a olho e esqueci `ds/ds.css`. A tela apareceu desmontada e eu quase
"consertei" um design que estava certo.

**Trava:** `vitrine.test.ts` exige que a vitrine carregue as mesmas folhas do
`main.tsx`, na mesma ordem, e que ela nunca entre no pacote publicado —
o servidor de mentira dela aceita qualquer senha de três letras. Provada
tirando o `ds/ds.css`.

**Lição:** não existe "melhorar o design" sem olhar. Se eu não tenho como
ver, o primeiro trabalho é construir o jeito de ver.

---

## 9. Falsos positivos que eu mesmo fabriquei

Vale registrar, porque fazem perder a confiança na trava — e trava em que
ninguém confia acaba desligada.

- **Acusei `agent_memories.origem` de violar um CHECK.** Meu grep foi
  grosseiro: o valor ia em `criado_por`. Não havia defeito.
- **O teste de rotas públicas acusou `/mcp`.** Eu cortava a lista na primeira
  linha em branco, e não há nenhuma: logo abaixo vem outro bloco. O teste leu
  além do fim. Consertado para cortar no ponto-e-vírgula, que é o fim real da
  expressão.

**Lição:** quando uma trava acusa, **o primeiro suspeito é a trava.**

---

## O que ainda NÃO está coberto

Honestidade sobre os buracos:

1. **Eu não entro no sistema.** A vitrine cobre o desenho e o comportamento da
   tela, não o caminho inteiro com o servidor de verdade e o login dele.
2. **Nada do caminho de envio migrado entregou mensagem de verdade** — o
   número está desconectado por decisão dele.
3. **Não há teste de ponta a ponta.** Os três conjuntos testam peças; nenhum
   sobe tela + API + banco juntos.
4. **O repositório é público.** Levantei duas vezes, ele não decidiu.
