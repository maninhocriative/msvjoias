# Antes de codar — as checagens que eu não fiz

> Escrito em 01/01/2027, depois de um dia errando a mesma coisa de quatro
> jeitos diferentes. Não é uma lista de desculpas: é a lista de comandos que
> teriam evitado cada erro, e o nome da trava que hoje pega cada um.

## O padrão do erro

**Eu escrevo código contra o que SUPONHO que o sistema faz, em vez de ler o
que ele faz.** Depois escrevo um teste que confirma a minha suposição — o
teste passa verde e não me diz nada.

Isso produz um tipo específico de defeito, e é o pior deles: **o que falha
calado**. Não dá erro, não aparece em log, não quebra teste. A tabela fica
vazia, a trava não prende, a mensagem não sai. Ninguém percebe hoje; percebe
meses depois, confiando numa resposta errada.

E tem uma coisa estrutural que piora: **eu não entro no sistema** — não uso a
senha do Thiago. Então tudo que `tsc` e `vitest` não pegam chega nele. Ele
virou o teste de integração. Por isso cada erro aqui vira uma trava que lê o
código de verdade: é a única forma de eu não depender dele para achar.

---

## Antes de escrever a primeira linha

Cinco perguntas. Cada uma tem um comando, e o comando demora segundos.

### 1. Esse valor existe mesmo? (papéis, status, tipos)

Nunca escreva um valor de cabeça. Procure o que o sistema conhece:

```bash
# papéis de usuário
grep -n "function normalizeRole" -A 4 apps/api/src/middleware/auth.ts

# valores que o banco EXIGE
grep -rhoE "CHECK \([a-z_]+ IN \([^)]+\)\)" packages/db/d1/migrations/*.sql | sort -u
```

> **Custou:** escrevi que só `owner` e `admin` abrem a gaveta particular.
> Não existe `owner` neste sistema — o dono é `master_admin`. Eu o barrava
> antes de sequer perguntar a senha; nenhuma senha abriria.
>
> **Trava hoje:** `apps/api/src/agentes/senha-do-admin.test.ts`

### 2. O banco aceita o que eu vou gravar?

```bash
# o que a produção aceita de verdade, não o que a migração diz
npx wrangler d1 execute msvjoias --remote \
  --command "SELECT sql FROM sqlite_master WHERE name='<tabela>';"

# as colunas que existem
npx wrangler d1 execute msvjoias --remote \
  --command "SELECT name FROM pragma_table_info('<tabela>') ORDER BY name;"
```

> **Custou:** `agent_resumos.tipo` aceitava só `dia` e `semana`, e o código
> escrevia `mes` e `ano`. O INSERT falhava dentro de um `catch`. O Thiago
> descobriria daqui a um mês, perguntando o que aconteceu em janeiro — quando
> já não daria para reconstruir, porque o resumo do mês se faz das semanas.
>
> **Trava hoje:** `apps/api/src/agentes/valores-do-banco.test.ts`

### 3. Alguém CHAMA isto? E alguém ESCREVE nessa tabela?

```bash
# quem importa o módulo (cuidado: este repositório importa com .js no fim)
grep -rn "from \".*<modulo>\(\.js\)\?\"" apps/api/src --include=*.ts | grep -v "\.test\."

# quem escreve na tabela
grep -rl "INSERT INTO <tabela>\|UPDATE <tabela>" apps/api/src --include=*.ts
```

> **Custou, duas vezes.** Primeiro: criei as tabelas da memória, nada
> escrevia nelas, nenhuma tela mostrava — *"cadê a memória?"*. Depois:
> `agent_pendencias` era **lida em três lugares** e escrita em nenhum. Ela
> via "nada pendente" para sempre. Um dia sem pendência parece só um dia
> calmo: **tabela vazia não grita, ela mente calada.**
>
> **Trava hoje:** `apps/api/src/agentes/tabelas-orfas.test.ts`

### 4. O que a outra ponta faz com essa resposta?

Antes de escolher um código HTTP, leia quem recebe:

```bash
grep -n "401\|signOut\|status ===" apps/web/src/api/client.ts
```

> **Custou:** respondi 401 para "senha errada". A tela trata 401 como *sessão
> morta* e desloga. Um erro de digitação jogava o Thiago para fora do
> sistema. 401 é da camada de autenticação; recusa de negócio é 422 ou 429.
>
> **Trava hoje:** `apps/api/src/agentes/senha-do-admin.test.ts`

### 5. O meu teste PEGA, ou só confirma o que eu pensei?

Um teste que nomeia os arquivos que eu já arrumei não é trava: é uma lista
do que eu já arrumei. Trava varre a árvore.

**Sempre prove que a trava falha:** quebre o código de propósito, veja o
teste vermelho com a mensagem certa, e restaure.

> **Custou:** `porta.ts` dizia no topo que *"um teste garante que ninguém
> mais escreve na fila por fora"*. O teste olhava dois arquivos. **Seis**
> caminhos escreviam direto — inclusive a agente respondendo cliente. Era a
> mesma arquitetura que fez a Meta restringir o número em 29/12.
>
> **Trava hoje:** `apps/api/src/envio/porta.test.ts` (varre `src/` inteiro)

---

### 6. O navegador vai DEIXAR esse pedido sair?

Cabeçalho próprio, método novo: o navegador pergunta antes (preflight). Se o
servidor não liberar aquele nome exato, ele **cancela o pedido antes de sair
da máquina** — sem log no servidor, porque o servidor nunca foi chamado.

```bash
# o que a tela manda, contra o que o servidor libera
grep -rnoE "headers\.set\("[a-z0-9-]+"" apps/web/src --include=*.ts --include=*.tsx
grep -n "allow-headers" apps/api/src/http/cors.ts
```

**O erro que isto teria evitado:** a tela passou a mandar
`x-passe-particular` e eu não pus no CORS. A senha dele estava **certa**, o
servidor devolvia o passe — e a busca seguinte morria no preflight. Pior: o
React guarda o dado anterior, então a mesma tranca era redesenhada sem uma
palavra. Do lado dele: *"a senha nem entra"*. Já tinha acontecido antes neste
mesmo arquivo, com o método PUT.

**Corolário:** quando uma ação pode dar certo no servidor e falhar na volta,
a tela tem de DIZER. Redesenhar o mesmo estado é mentir calado.

## As travas que existem, e o que cada uma protege

| Arquivo | Quebra quando |
|---|---|
| `envio/porta.test.ts` | alguém escreve em `outbox_messages` fora da porta |
| `envio/porta.test.ts` | o esquema de teste tem menos colunas que a produção |
| `agentes/tabelas-orfas.test.ts` | uma tabela da agente é lida e ninguém escreve nela |
| `agentes/valores-do-banco.test.ts` | o código grava um valor que o `CHECK` recusa |
| `agentes/senha-do-admin.test.ts` | um papel que não existe; 401 onde devia ser 422 |
| `http/cors.test.ts` | cabeçalho que a tela manda e o CORS não libera |
| `seguranca/rotas-publicas.test.ts` | rota liberada sem autenticação que não confere credencial |
| `../web/src/vitrine.test.ts` | a vitrine com CSS diferente do da produção |

**Ao criar tabela nova, acrescente-a a `tabelas-orfas.test.ts` no mesmo
commit.** Ao criar uma lista de valores, acrescente-a a
`valores-do-banco.test.ts`.

---

## Regras que vieram dele, e que eu quebrei

- **"Leia TODA a documentação que eu passar. Não leia só um trecho."**
  Regra prioritária, dita com essas palavras.
- **"Testar no navegador antes de dizer que corrigiu."** Conferir string no
  bundle não prova nada.
- **CI e cron só contam como prontos depois de rodarem no ambiente deles**,
  não na minha máquina.
- **O repositório é PÚBLICO.** Nada de nome, telefone ou dado de cliente em
  migração, comentário ou teste.

---

## Antes de publicar

```bash
# os três, não só um
(cd apps/api && npx vitest run)
(cd apps/web && npx vitest run)
(cd services/whatsapp-gateway && npx vitest run)
```

Publiquei uma vez hoje com dois testes vermelhos porque rodei o deploy e os
testes no mesmo comando e só olhei o fim. **Olhe o resultado dos testes antes
de o deploy subir.**
