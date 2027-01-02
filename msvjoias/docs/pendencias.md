# Pendências — o que falta construir

Lista viva do que foi pedido e ainda não está pronto. Atualizada a cada rodada.
Ordem dentro de cada bloco = ordem sugerida de execução.

---

## É SEGURO CONECTAR O NÚMERO? — conferido em 02/01/2027

Ele disse: *"Eu nem conectei o número ontem, com medo de ter algum erro."*
Medo justo. Então foi medido, não suposto:

| O que poderia disparar | Estado conferido |
|---|---|
| Fila de envio | **0 pendentes.** 15 falhadas e 33 enviadas, e o gateway só puxa `status = pending` — falhada NÃO é retentada |
| Campanhas | **Nenhuma cadastrada.** O motor roda a cada 5 min, mas sem campanha aprovada não há alvo |
| Supervisora (a dos dez avisos) | teto de **6 por dia**, 1h de silêncio, só das 8h às 21h, e não repete assunto — a contagem vem do banco |
| O instante da conexão | só grava uma linha em `whatsapp_connection_log`. Não envia nada |
| Caminhos de envio | **um só.** `INSERT INTO outbox_messages` existe em 1 arquivo: `envio/porta.ts` |

**Conclusão honesta:** nada sai sozinho no momento em que o número conectar.
O que NÃO foi provado é o caminho de envio funcionando de verdade — com o
número desconectado, a porta única nunca entregou uma mensagem. O primeiro
envio depois de parear tem de ser **um, para o número dele**, e observado.

Risco que fica anotado: o teto da política é **60/dia** para uma base em que
2.005 de 2.007 contatos estão frios há +90 dias. Rever antes da 1ª campanha.

---

## AMANHÃ, ANTES DE QUALQUER COISA

- [ ] **Perguntar a ele se a gaveta particular abriu.** Agentes → Mel →
      Memória → Diário, com a senha de admin dele. Falhou três vezes em
      01/01, por três defeitos em sequência (papel inexistente, 401 que
      deslogava, CORS sem o cabeçalho). O terceiro foi consertado e
      publicado, mas **ninguém exercitou depois** — eu não entro no sistema.
      Se não abrir, pedir a FRASE que aparece na tela.
- [ ] **Mostrar a ele as telas que ele ainda não viu:** perfil do negócio,
      gaveta dos assuntos, "Esperando você", a tranca redesenhada. Ele
      reprovou o design duas vezes; alinhamento e polimento vêm antes de eu
      dizer que está pronto.

**O número só será pareado no FINAL**, por decisão dele em 31/12: *"o número
a gente só vai parear no final, depois que a gente concluir tudo mesmo"*. Não
tentar conectar sem ele mandar. Quando for:

- [ ] **Apagar as conversas e mensagens de teste ANTES de parear.** São do
      número pessoal e do "Maninho Criativos"; se ficarem, a base da loja
      nasce com conversa que não é de cliente, e a IA vai analisá-las como
      se fossem.
- [ ] Conferir que o gateway reconectou com o número novo antes de ligar
      qualquer automação.

---

## 1. Campanhas — o motor EXISTE e está ligado ao cron

**Esta seção dizia que o worker não existia. Estava errada, e errada do jeito
perigoso:** `rodarCampanhas` roda a cada 5 minutos, um alvo por ciclo,
chamado em `index.ts`, dentro do `scheduled`. Conferido em 02/01 lendo o cron.

Por que não aconteceu nada até agora: **não há nenhuma campanha cadastrada**
(um `SELECT` em `campaigns` volta vazio, conferido em produção). No dia em
que houver uma aprovada com alvos `previsto`, ela começa a sair sozinha.

A política em produção hoje: teto de **60 por dia**, das **9h às 20h**, de
segunda a sábado, intervalo mínimo de **30 dias** por pessoa.

- [ ] Rever o teto de 60/dia ANTES da primeira campanha: a base é fria, e 60
      por dia num número recém-restrito é alto
- [ ] Conferir que o motor grava em `marketing_contacts` a cada envio — é o
      que faz a regra de frequência valer ENTRE campanhas
- [ ] Substituir `{{primeiro_nome}}` no texto
- [ ] Campanha com `product_sku` sai como CARD, pelo mesmo caminho do painel
- [ ] Gravar em `marketing_contacts` a cada envio — é o que faz a regra de
      frequência valer entre campanhas
- [ ] Substituir `{{primeiro_nome}}` no texto
- [ ] Campanha com `product_sku` sai como CARD, pelo mesmo caminho do painel

Decidido com ele: **a estratégia é do conector do ChatGPT**, não da tela e
não de quem programa. O worker só executa o que foi aprovado.

**O número que manda no desenho:** 2.005 dos 2.007 contatos estão parados há
mais de 90 dias, importados do sistema antigo. Zero vendas, uma conversa.
Disparar para essa base é o caminho mais curto para perder o número.

---

## 2. Agentes de IA — a Luna existe, falta a chave

Feito em 27/12: tabela `agents` no **D1**, tela em cards com foto, o motor
que faz o agente atender, e a **Luna** criada (desligada, com foto e
instruções).

**Onde rodam, e por quê:** na Cloudflare, lendo o que entra de agora em
diante. O agente roda no Worker e lê a conversa a cada mensagem — dados no
Supabase seriam uma ida à internet por leitura, e o plano free de lá pausa o
projeto depois de uma semana parado. As 43.735 mensagens antigas ficam no
Supabase para **consulta em campanha**, não como memória dele.

**Como ela responde:** o CRM responde sozinho o básico; o Thiago assume pelo
conector do ChatGPT quando quiser. A resposta entra na fila, com "digitando"
e intervalo — agente que responde no mesmo segundo é o padrão que o WhatsApp
reconhece como robô.

**O que a faz calar:** atendente assumiu, automação pausada, última mensagem
já é nossa, agente sem instruções, teto de conversas, sem API Key. Cada caso
devolve o motivo em português.

- [ ] **Pôr a API Key de IA no API Hub** — é só isso que falta para ela
      atender. O campo `modelo` é texto livre; nome começando com `claude`
      vai para a Anthropic, o resto para a OpenAI
- [ ] Revisar as instruções da Luna (escrevi um primeiro texto para ela não
      nascer vazia; o tom da loja é do Thiago)
- [ ] Ligar a `orientacao_agente` da campanha ao agente que atende quem
      responde

---

## 3. Rotinas de atendimento — base pronta, desligada

Feita em 27/12, em homologação. Oito gatilhos no catálogo, **nenhum ligado**,
envio real atrás de `ENVIO_REAL_DESLIGADO`.

- [ ] Escolher qual gatilho ligar primeiro (decisão do Thiago)
- [ ] Rotas HTTP de disparo manual e de aprovação
- [ ] Ligar o redator de verdade no lugar do simulado

---

## 4. Telas — todas as principais já saíram do genérico

Campanhas, Automações, Agentes, Clientes, Catálogo, Pedidos, Vendas e
Usuários têm tela própria. O `ResourceView` genérico ficou só para o que
não tem tela dedicada.

---

## 5. Pontas soltas

- [ ] "Visto por último" real no chat (hoje é deduzido da última mensagem,
      não da presença que o WhatsApp informa)
- [ ] Rolagem para carregar mensagens antigas: o código existe, nunca foi
      exercitado com conversa longa
- [ ] Marca "MSV Joias / ACIUM" nos textos ao cliente
- [ ] Organizar `.secrets/production.env` (pedido em 27/12, não feito)
- [ ] Z-API como segundo número (card existe, nunca configurado)
- [ ] O Render não puxa push sozinho: o auto-deploy está ligado, mas o
      repositório foi ligado por URL pública, sem webhook do GitHub. Hoje
      publica-se pelo card do CRM. Para ser automático de verdade, conectar
      a conta GitHub no Render.

---

## Conector do ChatGPT (MCP) — referência, não pendência

O CRM é servidor MCP em `/mcp`. Conectar = colar o endereço no ChatGPT e
entrar; o registro dinâmico cuida da credencial.

**19 ferramentas**, cada uma amarrada a uma permissão. A lista que o ChatGPT
recebe já vem filtrada pelo papel de quem autorizou, e a chamada confere de
novo. As de escrita exigem escopo `crm.write`.

O papel `admin` perdeu Configurações e Usuários — era idêntico ao
`master_admin`, e sem isso o conector do Marcelo não teria como ser menor
que o do dono.

Falta, quando o Marcelo for usar:
- [ ] criar o usuário dele com o papel `admin` em Usuários

---

## Histórico dos blocos anteriores

## 1. Inbox / Chat ← PRÓXIMA TAREFA

Combinado com o usuário em 26/12: é a **primeira coisa** da retomada.

- [ ] **Etiqueta do lead no chat que atualiza o cadastro do cliente** (o mais valioso)
  - quando a IA ou a pessoa muda a etiqueta para "interesse", reflete no cliente
  - é a base da automação seguinte: "teve interesse e não comprou" → mensagem
    controlada, em vez de disparo cego
  - reduz risco de bloqueio do número: troca disparo em massa por envio segmentado
- [ ] Filtros do topo **todos do mesmo tamanho**, sem a barra de rolagem cortando
- [ ] Campo de pesquisa funcionando de verdade
- [ ] Rodapé do chat cortado
- [ ] Barra de rolagem da lista de conversas sumiu
- [ ] Refinar a barra superior (mais minimalista)

Referência visual: o mais próximo possível do WhatsApp Web.

Falta ainda, do produto no registro de venda:
- [ ] trazer os **tamanhos disponíveis** do produto escolhido

---

## 2. Cards de Pedidos e Vendas — enriquecer

- [ ] **Pedidos**: cards maiores, com quem vendeu, forma de pagamento,
      se pagou, e o vendedor responsável
- [ ] **Pedidos**: normalizar o número de contato e o nome
      (usar a mesma função de Clientes, não reescrever)
- [ ] **Vendas**: mesma informação — de onde veio, quem comprou, valor, vendedor

---

## 3. Telas que ainda não foram reconstruídas

### Campanhas (a mais quebrada)
Hoje é só uma lista enorme de envios, sem controle nenhum.

- [ ] Cadastrar campanha (nome, mensagem, período)
- [ ] Escolher o público: leads qualificados, por etiqueta, por origem
- [ ] **Ativar / desativar** campanha
- [ ] Definir **quantos envios por vez** e o intervalo
- [ ] Ver o que foi enviado, o que falhou e por quê
- Observação: o ritmo de envio tem que respeitar as travas anti-bloqueio
  (intervalo variável, teto por hora/dia) — ver `_entrada/chat-maninho`

### Automações
- [ ] Finalizar a tela (hoje é só uma listagem)
- [ ] Ligar/desligar automação com efeito real

### Usuários
- [ ] Cards mais bonitos e com mais informação
- [ ] **Toggles com efeito real no banco** (hoje não gravam)
- [ ] Administrador master liga/desliga qualquer permissão por usuário


---

## 4. Transversal

- [ ] **Hero nas páginas** — nenhuma tela tem
- [ ] Marca nos textos ao cliente: **"MSV Joias / ACIUM"** (as duas juntas)
      — prompts das agentes, chave PIX, assinatura, logo
      — ainda não aplicado, vem junto com a reconstrução das agentes

---

## 5. Gateway de WhatsApp

- [ ] Hospedar o gateway (projeto em `_entrada/chat-maninho`)
- [ ] Preencher o card do WhatsApp no API Hub e publicar no servidor
- [ ] Parear o número pelo QR Code (já existe painel no API Hub)

Dados necessários, conferidos na documentação do Baileys:
não existe chave de API nem credencial da Meta. O vínculo é por
**QR Code** ou **código de pareamento** (`requestPairingCode`, 8 caracteres,
número só com dígitos e DDI). O que precisa ser guardado para não parear de
novo é o estado de autenticação inteiro — `creds` **e** as chaves do Signal,
que mudam a cada mensagem.

---

## Feito até aqui

- Clientes, Catálogo e Vendas reconstruídos sobre o sistema de design
- Cadastro de produto com os dados que o agente precisa (atributos, tamanhos, aliases)
- Edição de estoque por tamanho
- Cache nas telas (troca de aba deixou de recarregar tudo)
- Renovação de token (fim do "Unauthorized" em todas as telas)
- Memória de erros: captura no front, agrupamento e tela de Diagnóstico
- Registro de venda guiado: cliente por nome ou número, produto do catálogo com preço, total na tela

## Chat — o que falta (27/12, tarde)

Entregue e conferido no navegador nesta rodada:
- barra do topo com tema e sair; chat sem a moldura que o cortava
- barras de rolagem finas e no tema (o projeto não tinha nenhuma regra)
- selo do canal entalhado no avatar
- cards de produto todos do mesmo tamanho, com nome, preço, ficha e descrição
- negrito/itálico/riscado aparecem formatados em vez de `*asteriscos*`
- colar de um documento preserva a formatação, convertida para o WhatsApp
- ações no cabeçalho (Etiquetas, Venda, Catálogo, Atendimento) com modais
- **a etiqueta grava no cadastro do cliente** (provado no D1: stage=interesse)
- **CORS aceitava só GET/POST/PATCH**: PUT e DELETE eram bloqueados pelo
  navegador antes de sair da máquina. Quebrava editar produto no catálogo,
  salvar secret nas Configurações, limpar erros e as etiquetas.

Falta, em ordem de valor:
1. **IA ler a conversa e classificar sozinha** — hoje a etiqueta é manual. O
   agente precisa ler o histórico, dizer o produto de interesse (já há coluna
   `customers.interest` e `interest_sku`) e propor a etapa. Depende do agente
   novo, que ainda não existe.
2. **Reconhecer comprovante de pagamento** na conversa e preencher a venda
   (valor, forma de pagamento) sem digitação.
3. **Follow-up a partir da etapa** — "em interesse há N dias e não comprou"
   usa `customers.stage_at`, que já é gravado. É a tela de Campanhas.
4. Gateway do WhatsApp: hospedar, preencher o card e parear.
5. Tamanhos disponíveis do produto na tela de venda.

## Clientes e conector (27/12, fim da tarde)

Entregue e conferido no navegador:
- **Clientes**: paginação de 20 (101 páginas), cards clicáveis por inteiro com
  faixa da etapa, ficha em modal central com abas Dados / Compras / Cashback /
  Conversa, endereço completo, e **cashback como extrato** (não saldo num campo)
- A etiqueta marcada no chat aparece no card do cliente — a ponte funciona
- **Conector do ChatGPT completo**: 8 ações no `/openapi.json`

As 8 ações do conector:
| ação | responde |
|---|---|
| `resumoDoDia` | como está o dia, mensagens, espera, vendas, vs ontem |
| `quemEstaEsperando` | fila ordenada do mais antigo, com tempo de espera |
| `quemEstaAtendendo` | quem assumiu qual conversa, há quanto tempo |
| `consultarVendas` | vendas, faturamento, ticket, por período |
| `cadastrosPendentes` | o que falta em cada cliente incompleto |
| `lerConversa` | mensagens, inclusive do histórico legado |
| `responderNoChat` | envia pelo chat — exige `crm.write`, passa pela fila |
| `buscarClientes` / `consultarCatalogo` | consulta direta |

Correções de layout desta rodada:
- hero de Clientes era flex e o pai comprimia a altura: `overflow: hidden`
  cortava os números. Virou grid.
- cards do cliente: só o link do canto abria; agora o card inteiro abre
- "Observação" e "Não enviar campanhas" estavam colados
- painel do conector colava na borda do card (entra fora de `.hub-card-fields`)
- uma regra minha, `.gpt-painel > section { display: block }`, desmontou o
  formulário de criar conector, que é uma `<section>` em flex

Falta, na ordem que o Thiago pediu:
1. **Catálogo**: modal no centro (hoje é gaveta lateral), upload de foto
   principal e secundárias, imagens 1080×1080 em WebP com peso reduzido
2. **Pedidos**: cards com mapa de etapas (pagamento pendente etc.)
3. IA classificar a conversa sozinha (depende do agente novo)
4. Gateway do WhatsApp: hospedar, preencher o card, parear

## Catálogo e Pedidos (27/12, noite)

**Catálogo** — gaveta lateral virou modal no centro, nos dois casos (editar e
novo). Galeria de fotos com até 8 por produto, principal marcada, arrastar não,
mas clicar na estrela troca. Toda foto é convertida ANTES de subir:
1080×1080, WebP, `contain` sobre branco (joia cortada não vende), qualidade
caindo por degraus até caber em ~180 KB.

Medido com foto real: **3000×2000 JPEG de 1060 KB → 1080×1080 WebP de 81 KB,
redução de 92%.** O tratamento é no navegador porque o Worker não tem canvas
e fazer no servidor exigiria serviço pago — além de obrigar a subir 5 MB.

**Pedidos** — não existia tabela de pedidos no D1; a tela lia "intenção
identificada na conversa" da base antiga, que é palpite, não pedido.
Agora: tabela `orders`, `order_stages` (8 etapas) e `order_stage_history`.
Card com o mapa das etapas e o tempo parado em cada uma. "Atrasado" não é
prazo de entrega: é tempo parado NA MESMA etapa além do que aquela etapa
aguenta — 3 dias em "pagamento pendente" pede cobrança, 3 dias em "produção"
é normal. É daqui que sai a automação de cobrança.

### Bug de dinheiro, achado testando pela tela
R$ 218,00 virou **R$ 21.800,00**. O campo mostrava `218.00` (de `toFixed`) e
ao salvar o ponto era lido como separador de milhar. Estava em **11 lugares**:
preço do produto no catálogo, valor da venda, cashback, pedidos.

Corrigido com `lerCentavos` em `packages/shared/src/moeda.ts` — uma regra só
para a tela e a API, que lê os dois formatos ("218.00" e "1.234,56") e conta
em texto, sem float (`Math.round(1.005 * 100)` dá 100, não 101: centavo
sumido). 10 testes, incluindo ida e volta campo→valor→campo.

Falta:
1. IA classificar a conversa sozinha (depende do agente novo)
2. Gateway do WhatsApp: hospedar, preencher o card, parear
3. Campanhas e Automações
4. Vendas: trazer tamanhos do produto escolhido

## Chat do WhatsApp — fechado em 27/12 à noite

No ar e testado com número real:
- gateway Baileys no Render (free, com vigia a cada 5 min que o acorda)
- recebe e envia; anexos baixados do WhatsApp e guardados no R2
- recibos de entrega (✓ / ✓✓) pelo `messages.update`
- tempo real pelo WebSocket, sem recarregar a página
- player de áudio próprio: onda, velocidade, clique para pular
- gravação com faixa vermelha, cronômetro, cancelar e descarte de áudio mudo
- prévia de mídia antes de enviar, com legenda
- baixar e apagar mensagem (apaga também no WhatsApp quando foi nossa)
- um botão por vez no campo: microfone ou enviar

Erros meus nesta rodada, para não repetir:
1. Escrevi o gateway sem ler `docs/05-armadilhas.md`, que começa com "LEIA
   ANTES DE CODAR", e repeti três erros que ele descreve.
2. Pus TODA mensagem na fila, inclusive a resposta do atendente: a trava de
   ritmo existe para disparo em massa, não para conversa ao vivo.
3. A cópia da sessão mandava os 28.472 arquivos de chave do Signal num PUT só;
   estourava e falhava calada.
4. Disse "corrigido" duas vezes sem exercitar o caminho real. Na segunda, a
   "correção" fez o botão de PARAR sumir durante a gravação.

Próximo: **Campanhas** (a mais quebrada, e a que destrava o follow-up — os
dados já existem em `customers.stage` e `stage_at`), depois Automações,
Agentes IA e Usuários.

Antes de parear o número da ACIUM: apagar as conversas de teste.

---

## 29/12/2026 — infraestrutura do gateway

**A causa das quedas em deploy.** O Render iniciava o gateway por
`npm start`. O SIGTERM parava no npm e nunca chegava ao processo: o
desligamento limpo existia no código e nunca rodava, então cada publicação
matava o gateway sem guardar a sessão. Corrigido para `node dist/index.js`
**no painel do Render**, que manda sobre o `render.yaml` — o serviço foi
criado pela interface, não por blueprint. Quem recriar o serviço, confira
esse campo primeiro.

**Provado em produção.** Número da ACIUM pareado às 17:04. Até 18:16 houve
3 reinícios e nenhum `aguardando_qr`: toda volta em 4 a 5 segundos, sem QR.

**Publicação automática.** Webhook do GitHub → `/webhooks/github` → API do
Render. Filtra o caminho: dos últimos 20 commits, 11 não tocam o gateway, e
publicar a cada push derrubaria o WhatsApp à toa. O cron de 5 minutos
continua como rede.

**Contas do GitHub, para não perder tempo de novo.** `maninhocriative` (sem
S) é dono do repositório; `maninhocriativos` (com S) é a conta do token de
push e lá dentro é só colaborador (`admin: false`). Tudo que pede admin —
webhook, app, secret do repositório — só pela conta sem S.

### Corrigido nesta rodada

- Arquivo recebido do cliente não executa no navegador (`.html`, `.svg`)
- Diário das quedas no D1, com código e decisão de cada mudança
- Aviso de queda espera 3 minutos; só "conectado" cancela o relógio
- QR só enquanto alguém espera (reiniciava a sessão a cada 26s, para sempre)
- `/saude` diz a versão no ar, se está conectado e há quantos segundos
- Endereço do contato vem do WhatsApp (`onWhatsApp`), não é montado na mão —
  era por isso que a foto não vinha, a presença nunca chegava e o envio podia
  sair para um endereço inexistente parecendo bem-sucedido
- Telefone quebrado não entra, conferido no gateway e de novo no CRM
- Defeito não tratado entrega a fila antes de sair
- Cards do API Hub: card fechado uniforme + modal

### Ainda aberto

- Arquivo no R2 é servido sem sessão; a documentação pede sessão válida. Hoje
  é público porque o WhatsApp baixa a imagem do card por essa URL.
- Atualização automática da biblioteca (Anexo A da documentação)
- API Key de IA no API Hub, para ligar a Luna
- Validar o conector do ChatGPT

---

## 31/12/2026 — o que a documentação do chat estável apontou

Comparação item por item contra a documentação do sistema que roda em produção.
O que **já** estava igual: tabela de `quedas.ts` (idêntica), cache das chaves do
Signal, cópia a cada 20 s, `markOnlineOnConnect: false`, autovisita de 10 min +
vigia de 5, `node dist/index.js`, Baileys 7.3.1 exata, cópia da sessão
comprimida (e, na nossa, cifrada).

Corrigido nesta rodada:

| O que estava errado | Custo | Onde |
|---|---|---|
| Versão do WhatsApp consultada **sem prazo**, a cada abertura | A conexão parava esperando um servidor de fora | `gateway/src/versao.ts` |
| `version: undefined` passado ao Baileys | Apagava o padrão dele (ele junta opções com spread) | `gateway/src/session.ts` |
| Sem resposta tratada como falha → ia para a fila | **Duplicava mensagem sozinho**, sem ninguém clicar | `api/src/whatsapp/envio-incerto.ts` |
| Identificador só existia depois do envio | Não dava para perguntar "já saiu?" | `web/src/api/uid.ts`, `gateway/src/uma-vez.ts` |
| Qualquer 4xx descartava o lote inteiro | Perdia mensagem de cliente boa junto com a ruim | `gateway/src/lote.ts` |
| Eventos do Baileys tratados em paralelo | Conversa fora de ordem | `gateway/src/ordem.ts` |
| Desligamento não esperava o que estava em tratamento | Mensagem morria no SIGTERM de cada publicação | `gateway/src/session.ts` |

Presença passou a 12 contatos por conexão com 700 ms entre eles (era 50 com
250 ms), no ritmo da referência.

**Ainda sem prova de produção:** o caminho da mensagem incerta. Tem teste, mas
exige o número pareado e forçar o gateway a não responder — combinado fazer
junto com o Thiago quando ele for parear.

---

## 31/12/2026 — noite

### Resolvido hoje

| O que | Causa |
|---|---|
| O clique não abria conexão | `marcarPedidoDeQr` devolvia em `status !== "aguardando_qr"` — e "desconectado" é o estado de quem vai parear |
| O botão do QR girava sem parar | `EsperaDoQr.limpar()` existia e **nunca era chamado**: o código morto ficava na fila para sempre |
| Ela avisava o dono sobre ele mesmo | O número dele existia como conversa de cliente, esperando resposta que nunca viria |
| Aviso velho disparando na reconexão | Criado às 17:40, saía às 19:26 — agora é cancelado antes da reserva da fila |
| Ela não obedecia ao "pare" | Não existia comando de parar, e o aviso é cron, não a agente falando |
| Conversas e contatos duplicados | O nono dígito. Chave canônica + índice único + gatilhos |
| 25 contatos repetidos | Juntados: 2.007 → 1.982, nenhum nome perdido |
| Card estourando a borda | Item de grid tem `min-width: auto`; conteúdo largo empurra para fora |
| "amor" em toda mensagem | O exemplo do registro começava com "oi amor" — ensinava o vício |
| "digitando" não aparecia | `markOnlineOnConnect: false` impede transmitir presença. Uma trava anulava a outra |
| Áudio invisível para a agente | A leitura dela filtrava por `body <> ''`, e mídia chega sem texto |

### Construído hoje

- **Ficha com `quem_disse`** (0039) — só a loja vira combinado
- **Lado do dono** (0040) — sentimentos, evolução, diário, resumos, assuntos, ações
- **Cérebro de IA por agente** (0041–0043) — chave cifrada, teto, medidor de gasto real
- **Leitura de mídia** (0044) — áudio transcrito, imagem descrita, guardados
- **Prepara ≠ executa**, fracionamento de mensagem, espaçamento de carinho

### Falta

1. **A tela da agente.** O card mostra "Memórias 8" e não há onde clicar.
   Reclamação direta dele: *"não vi nada na memória dela lá"*.
2. **Resumo do dia, busca na memória, diário gravando sozinho** — tabelas
   prontas (0040), módulos não.
3. **A porta única de envio** — `apps/api/src/envio/porta.ts` escrito, não
   integrado.
4. **A voz dela** — pedido dele, adiado por ele: *"não hoje"*.
5. **Documento ainda não é lido** — áudio e imagem sim.
6. **O repositório é público** e tem dado de cliente passando perto. Vale
   perguntar se ele quer torná-lo privado.

### Testes: 738

530 API · 167 gateway · 41 tela.
