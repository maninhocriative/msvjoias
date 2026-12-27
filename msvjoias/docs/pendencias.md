# Pendências — o que falta construir

Lista viva do que foi pedido e ainda não está pronto. Atualizada a cada rodada.
Ordem dentro de cada bloco = ordem sugerida de execução.

---

## Conector do ChatGPT (MCP) — feito em 27/12

Serve de referência para o que vem depois, não é pendência.

O CRM é servidor MCP em `/mcp`. Conectar = colar o endereço no ChatGPT e
entrar: o registro dinâmico cuida da credencial. Sete ferramentas, cada uma
amarrada a uma permissão; a lista que o ChatGPT recebe já vem filtrada pelo
papel de quem autorizou, e a chamada confere de novo.

O papel `admin` perdeu Configurações e Usuários — era idêntico ao
`master_admin`, e sem isso o conector do Marcelo não teria como ser menor
que o do dono. Os secrets do API Hub ficam só com o dono.

Falta, quando o Marcelo for usar:
- [ ] criar o usuário dele com o papel `admin` em Usuários
- [ ] ferramentas novas conforme ele pedir (o inventário em `mcp.test.ts`
      obriga a declarar se cada uma escreve)

---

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
