# Documento estrutural do sistema ACIUM

Data: 2026-07-04

## Objetivo deste documento

Este documento consolida a leitura estrutural do repositório `crm_acium` para servir como base antes de uma mudança arquitetural grande. Ele descreve o sistema atual, os fluxos principais, as dependências entre frontend, Supabase, Edge Functions, integrações externas, banco de dados e agentes de IA.

O foco é dar visibilidade suficiente para decidir uma refatoração com baixo risco operacional.

## Resumo executivo

O sistema é um CRM operacional para atendimento, vendas e automação comercial da ACIUM. Ele combina:

- frontend em React/Vite/TypeScript;
- Supabase como banco, autenticação, realtime e Edge Functions;
- WhatsApp via Z-API;
- Instagram/Meta para inbound e importação de leads;
- OpenAI para agentes, transcrição, visão, catálogo e geração de respostas;
- Asaas para criação e acompanhamento de cobranças;
- automações de follow-up, campanha, catálogo, pedidos e atendimento humano.

A parte mais crítica do sistema é o atendimento automatizado por WhatsApp/Instagram, hoje sustentado por `zapi-unified`, `aline-reply`, módulos compartilhados V2 e tabelas de conversa/mensagem/memória.

Há uma arquitetura-alvo já documentada em `agent-platform-v2-plan.md` e `zapi-unification-plan.md`. O código mostra avanço nessa direção, mas ainda existe concentração forte de regra legada em `aline-reply` e em telas grandes como `Chat.tsx`.

## Stack principal

### Frontend

- Vite 5;
- React 18;
- TypeScript;
- React Router;
- TanStack Query;
- shadcn-ui/Radix;
- Tailwind CSS;
- Lucide Icons;
- Recharts;
- Supabase JS.

Scripts declarados:

- `npm run dev`;
- `npm run build`;
- `npm run build:dev`;
- `npm run lint`;
- `npm run preview`.

Observação: no checkout analisado, `vite` e `eslint` não estavam disponíveis em `node_modules/.bin`, então `npm run build` e `npm run lint` não executaram.

### Backend e infraestrutura

- Supabase Auth;
- Supabase Postgres;
- Supabase Realtime;
- Supabase Edge Functions em Deno;
- Migrations SQL versionadas;
- Secrets em Edge Functions;
- integração Z-API;
- integração Meta/Instagram;
- integração OpenAI;
- integração Resend;
- integração Asaas.

## Estrutura principal do repositório

```txt
src/
  App.tsx
  main.tsx
  contexts/
  hooks/
  lib/
  integrations/supabase/
  pages/
  components/

supabase/
  config.toml
  migrations/
  functions/
    _shared/
    zapi-webhook/
    zapi-unified/
    aline-reply/
    ...

docs/
  agent-platform-v2-plan.md
  zapi-unification-plan.md
  historico-operacional.txt
  ...
```

## Rotas do frontend

As rotas são declaradas em `src/App.tsx`.

### Rotas públicas

- `/auth`;
- `/register`;
- `/pending-approval`;
- `/docs`;
- `/nomenclatura`;
- `/privacidade`;
- `/termos-de-servico`;
- `/exclusao-de-dados`.

### Rotas protegidas

- `/` Dashboard;
- `/products`;
- `/products/:id`;
- `/chat`;
- `/sales`;
- `/reports`;
- `/settings`;
- `/users`;
- `/users/:id`;
- `/webhook-tester`;
- `/api-docs`;
- `/db-nomenclature`;
- `/customers`;
- `/offers`;
- `/store-settings`;
- `/ai`;
- `/ai/config`;
- `/ai/followups`;
- `/seller-monitor`;
- `/pedidos/pendentes`;
- `/campaigns`;
- `/importar-leads`;
- `/influencers`.

## Autenticação e autorização

### Autenticação

O contexto de autenticação fica em `src/contexts/AuthContext.tsx`.

Responsabilidades:

- observar sessão Supabase;
- carregar perfil em `profiles`;
- expor `signIn`, `signUp`, `signOut`;
- atualizar presença do vendedor em `seller_presence`;
- marcar vendedor online/offline.

### Proteção de rota

`src/components/auth/ProtectedRoute.tsx` bloqueia usuários não autenticados e redireciona perfis não aprovados para `/pending-approval`.

### Papéis

`src/hooks/useUserRole.ts` lê a tabela `user_roles` e expõe:

- `admin`;
- `gerente`;
- `vendedor`.

Permissões de UI:

- admin gerencia usuários;
- admin/gerente gerenciam produtos e estoque;
- admin/gerente/vendedor acessam pedidos e chat;
- admin/gerente acessam relatórios.

Observação: a UI usa esses papéis, mas a segurança real deve continuar sendo garantida por RLS, policies e validação nas Edge Functions.

## Mapa funcional do frontend

### Núcleo operacional

- `Dashboard.tsx`: visão geral, indicadores e listas recentes.
- `Chat.tsx`: central de atendimento, mensagens, handoff, envio, mídia, pedidos, edição/exclusão e realtime.
- `SellerMonitor.tsx`: monitoramento de vendedores e presença.
- `FollowupMonitor.tsx`: acompanhamento de follow-ups, filas e saúde de automação.

### Catálogo e comércio

- `Products.tsx`: listagem, filtros, estoque, importação e ações em massa.
- `ProductDetail.tsx`: edição detalhada de produto.
- `ProductVariantsDialog.tsx`: variantes.
- `CategorySelect.tsx`: categorias.
- `Offers.tsx`: ofertas.
- `PendingOrders.tsx`: pedidos pendentes.
- `Sales.tsx`: vendas.
- `Reports.tsx`: relatórios.
- `Customers.tsx`: clientes.

### IA e agentes

- `AI.tsx`: painel principal de IA.
- `AIConfig.tsx`: configuração de agentes, prompts, automação e parâmetros.
- `FollowupMonitor.tsx`: execução e monitoramento de follow-up.

### Campanhas e leads

- `CampaignBroadcast.tsx`: disparos/campanhas.
- `ImportarLeads.tsx`: importação e gestão de leads Meta/Facebook.
- `Influencers.tsx`: influenciadores e leads relacionados.

### Administração e documentação

- `Users.tsx`;
- `UserDetail.tsx`;
- `Settings.tsx`;
- `StoreSettings.tsx`;
- `ApiDocs.tsx`;
- `PublicApiDocs.tsx`;
- `WebhookTester.tsx`;
- páginas legais.

## Banco de dados

O arquivo tipado `src/integrations/supabase/types.ts` lista as tabelas e RPCs conhecidas pelo frontend.

### Tabelas principais

- `profiles`;
- `user_roles`;
- `store_settings`;
- `products`;
- `product_variants`;
- `categories`;
- `customers`;
- `loyalty_transactions`;
- `offers`;
- `orders`;
- `conversations`;
- `messages`;
- `seller_presence`;
- `crm_alerts`.

### Tabelas de automação, agentes e memória

- `aline_conversations`;
- `aline_messages`;
- `customer_agent_memory`;
- `conversation_state`;
- `conversation_events`;
- `conversation_facts`;
- `conversation_pending_questions`;
- `agent_sessions`;
- `agent_memory_snapshots`;
- `agent_decision_logs`;
- `agent_flow_definitions`;
- `agent_flow_steps`;
- `agent_global_rules`;
- `ai_agent_config`;
- `ai_prompt_templates`;
- `inbound_batches`.

### Tabelas de catálogo inteligente

- `catalog_sessions`;
- `catalog_items_sent`;
- `catalog_product_facts`;
- `catalog_product_embeddings`.

### Tabelas de marketing e campanhas

- `campaign_sends`;
- `influencers`;
- `influencer_leads`;
- `scheduled_callbacks`;
- `processed_messages`.

### Tabelas de pagamento

- `payment_charges`;
- `payment_webhook_events`.

### RPCs detectadas

- `add_catalog_item`;
- `add_customer_cashback`;
- `cleanup_bot_data`;
- `get_recent_catalog_context`;
- `get_user_role`;
- `has_role`;
- `redeem_customer_cashback`;
- `unaccent_text`;
- `upsert_conversation_state`.

## Edge Functions

### Gateway e WhatsApp/Z-API

- `zapi-webhook`: endpoint público fino que encaminha para `zapi-unified`.
- `automation-webhook`: endpoint legado/externo que também encaminha para `zapi-unified`.
- `zapi-unified`: gateway canônico de inbound/outbound Z-API, normalização, persistência, deduplicação, acumulador, chamada de agente, envio e espelhamento.
- `zapi-send`: envio direto para Z-API.
- `zapi-status`: checagem/status.
- `zapi-profile-picture`: foto de perfil.

### Agentes e IA

- `aline-reply`: orquestrador legado/principal de agentes. Concentra regras de Aline, Keila, Kate, Malu, catálogo, memória, handoff e fluxos.
- `ai-chat`: motor de IA usado internamente/compatibilidade.
- `ai-catalog-search`: busca de catálogo com suporte a facts V2.
- `aline-followup`: follow-up automatizado.
- `aline-takeover`: transferência/tomada por humano.
- `aline-scheduled-callback`: callbacks agendados.
- `sync-assistant`: sincronização de assistente/configuração.
- `transcribe-audio`: transcrição de áudio.

### Catálogo

- `catalog-api`;
- `catalog-categories`;
- `catalog-session`;
- `catalog-item`;
- `catalog-latest`;
- `catalog-facts-sync`;
- `catalog-facts-report`;
- `daily-stock-check`;
- `product-metrics`.

### Pedidos, vendas e pagamentos

- `orders-pending`;
- `order-detail`;
- `sales-webhook`;
- `asaas-payment`;
- `asaas-webhook`.

### Campanhas, leads e Instagram

- `campaign-broadcast`;
- `automation-send`;
- `import-facebook-leads`;
- `instagram-webhook`;
- `send-offer-test`;
- `waiting-customers-report`;
- `seller-offline-alert`.

### Administração

- `send-approval-email`;
- `delete-user`;
- `cleanup-processed-messages`;
- `update-customer-state`;
- `chat-media-proxy`.

### Pastas sem `index.ts`

- `ai-chat-auto-reply`;
- `fiqon-catalog-send`.

Essas pastas devem ser auditadas. Podem ser resíduo de migração, código removido ou funções incompletas.

## Fluxo atual do WhatsApp/Z-API

Fluxo de entrada esperado:

```txt
Z-API
  -> zapi-webhook
  -> zapi-unified
  -> normalização inbound
  -> persistência em conversations/messages
  -> deduplicação
  -> acumulador
  -> decisão V2 em sombra/piloto
  -> aline-reply / fluxo legado principal
  -> envio Z-API
  -> espelhamento em messages
```

`zapi-webhook` e `automation-webhook` já estão implementados como proxies finos para `zapi-unified`, o que está alinhado com o plano de unificação.

## Fluxo alvo de agentes V2

O plano V2 documentado propõe:

```txt
Z-API / Instagram / CRM
  -> zapi-unified
  -> inbound-normalizer-v2
  -> inbound-batches / accumulator
  -> agent-orchestrator-v2
  -> catalog-intelligence
  -> agent-flow-runner
  -> response-planner
  -> zapi sender + CRM messages
  -> memory writer + decision logs
```

Módulos V2 existentes em `supabase/functions/_shared/`:

- `inbound-normalizer-v2.ts`;
- `agent-accumulator-v2.ts`;
- `agent-orchestrator-v2.ts`;
- `agent-flow-runner-v2.ts`;
- `response-planner-v2.ts`;
- `agent-pilot-v2.ts`;
- `agent-scenarios-v2.ts`;
- `catalog-intelligence-v2.ts`;
- `agent-system-context.ts`;
- `zapi-governor.ts`;
- `phone.ts`;
- `inbound.ts`;
- `forward-to-zapi-unified.ts`;
- `asaas-client.ts`.

O status documentado indica V2 em modo sombra/piloto, sem substituir totalmente a resposta real do fluxo atual.

## Agentes

### Aline

Agente genérica:

- acolhe;
- qualifica;
- responde dúvidas gerais;
- direciona para especialista;
- aciona humano quando necessário.

### Keila

Especialista em alianças:

- casamento;
- modelos de tungstênio/alianças;
- tamanho;
- catálogo;
- retirada/delivery;
- pagamento;
- handoff humano.

### Kate

Especialista em pingentes fotograváveis:

- identifica pingente;
- pergunta cor/modelo;
- envia catálogo compatível;
- pede foto;
- gera prévia;
- conduz aprovação;
- pagamento/entrega;
- handoff humano.

### Malu

Especialista adicionada para óculos/linha relacionada, presente em tipos e roteamento V2.

### Humano

Estado de atendimento humano deve bloquear automação. Esse é um princípio central da V2:

- humano ativo silencia agente;
- handoff deve ter mensagem ponte;
- automação não deve reassumir sem regra explícita.

## Integrações externas e secrets

Secrets encontrados por leitura de `Deno.env.get`:

- `SUPABASE_URL`;
- `SUPABASE_SERVICE_ROLE_KEY`;
- `OPENAI_API_KEY`;
- `OPENAI_INTELLIGENCE_MODEL`;
- `OPENAI_IMAGE_MODEL`;
- `OPENAI_EYEWEAR_IMAGE_MODEL`;
- `OPENAI_VISION_MODEL`;
- `ZAPI_INSTANCE_ID`;
- `ZAPI_TOKEN`;
- `ZAPI_CLIENT_TOKEN`;
- `ZAPI_SEQUENCE_INTRO_GAP_MS`;
- `ZAPI_SEQUENCE_ITEM_GAP_MS`;
- `AUTOMATION_OUTGOING_WEBHOOK`;
- `AUTOMATION_MAX_PRODUCTS`;
- `RESEND_API_KEY`;
- `SITE_URL`;
- `FACEBOOK_PAGE_ACCESS_TOKEN`;
- `META_ACCESS_TOKEN`;
- `IG_ACCESS_TOKEN`;
- `INSTAGRAM_ACCESS_TOKEN`;
- `INSTAGRAM_PAGE_ACCESS_TOKEN`;
- `INSTAGRAM_BUSINESS_ACCOUNT_ID`;
- `INSTAGRAM_PAGE_ID`;
- `INSTAGRAM_VERIFY_TOKEN`;
- `INSTAGRAM_TOKEN`;
- `AGENT_V2_SHADOW_ENABLED`;
- `AGENT_ACCUMULATOR_DELAY_MS`;
- `AGENT_ACCUMULATOR_WINDOW_MS`;
- `ASAAS_API_KEY`;
- `ASAAS_ENV`;
- `ASAAS_API_BASE_URL`;
- `ASAAS_WEBHOOK_TOKEN`;
- `ASAAS_DEFAULT_DUE_DAYS`;
- `ASAAS_AUTOMATIC_PAYMENT_ENABLED`.

## Segurança e exposição

### Pontos positivos

- Há RLS e policies em várias tabelas.
- Roles estão modeladas em `user_roles`.
- Edge Functions sensíveis como `delete-user`, `send-approval-email`, `sync-assistant`, `transcribe-audio`, `asaas-payment` e funções de facts usam JWT conforme `supabase/config.toml`.

### Pontos de atenção

Muitas Edge Functions estão com `verify_jwt = false`. Algumas precisam ser públicas por natureza, como webhooks. Mesmo assim, toda função pública deve ter validação própria quando executa ação sensível.

Funções públicas que merecem auditoria especial:

- `zapi-webhook`;
- `zapi-unified`;
- `aline-reply`;
- `automation-webhook`;
- `instagram-webhook`;
- `catalog-api`;
- `ai-chat`;
- `ai-catalog-search`;
- `sales-webhook`;
- `orders-pending`;
- `order-detail`;
- `asaas-webhook`;
- `send-offer-test`.

### Cliente Supabase duplicado

Há dois clientes Supabase no frontend:

- `src/integrations/supabase/client.ts`, usando `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`;
- `src/lib/supabase.ts`, com URL e anon key hardcoded.

Isso aumenta risco de inconsistência, dificulta troca de ambiente e confunde o limite entre código gerado e código de aplicação.

Recomendação: consolidar em um único cliente tipado, preferencialmente usando variáveis de ambiente.

### `.env` versionado

O arquivo `.env` aparece versionado. Mesmo contendo apenas variáveis públicas `VITE_`, isso cria risco operacional. Recomenda-se:

- remover `.env` do Git;
- manter `.env.example`;
- documentar secrets reais fora do repositório.

## Observabilidade

O sistema possui alguns mecanismos de observabilidade:

- `agent_decision_logs`;
- logs de Edge Functions;
- `processed_messages`;
- estados de conversa;
- painéis internos como `FollowupMonitor`;
- docs operacionais em `docs/`.

Mas a observabilidade ainda depende bastante de logs dispersos e comportamento embutido em funções grandes.

Recomendações:

- padronizar `decision_log` para toda decisão de agente;
- registrar `ingress_route`;
- registrar payload normalizado;
- registrar agente decidido;
- registrar motivo do roteamento;
- registrar se V1 e V2 divergiram;
- registrar handoff e bloqueio por humano;
- criar painel de divergência V1 vs V2.

## Pontos críticos de complexidade

Arquivos maiores detectados:

- `supabase/functions/aline-reply/index.ts`: cerca de 7002 linhas;
- `src/pages/Chat.tsx`: cerca de 3140 linhas;
- `supabase/functions/zapi-unified/index.ts`: cerca de 2152 linhas;
- `src/pages/FollowupMonitor.tsx`: cerca de 1832 linhas;
- `src/components/chat/SellerToolsPanel.tsx`: cerca de 1392 linhas;
- `src/pages/ImportarLeads.tsx`: cerca de 1383 linhas;
- `src/pages/AIConfig.tsx`: cerca de 1107 linhas;
- `supabase/functions/aline-followup/index.ts`: cerca de 1062 linhas;
- `supabase/functions/automation-send/index.ts`: cerca de 1038 linhas.

Esses arquivos concentram comportamento demais e devem ser tratados como áreas de risco para qualquer mudança estrutural.

## Qualidade e testes

### Situação atual

- Não foram encontrados testes `*.test.*` ou `*.spec.*`.
- O lint ignora `supabase/functions`.
- Regras importantes estão desligadas:
  - `react-hooks/exhaustive-deps`;
  - `@typescript-eslint/no-explicit-any`;
  - `@typescript-eslint/no-unused-vars`.

### Risco

O sistema tem muita regra de negócio em TypeScript sem suíte automatizada. Isso torna mudanças estruturais arriscadas, principalmente em:

- roteamento de agentes;
- normalização de inbound;
- escolha de catálogo;
- deduplicação de mensagens;
- acumulador de mensagens;
- handoff humano;
- espelhamento no CRM;
- pagamentos;
- campanhas.

### Recomendação mínima antes da refatoração

Criar testes para:

- normalização de telefone;
- normalização de payload Z-API;
- detecção de mídia;
- deduplicação de mensagens;
- decisão de agente V2;
- resposta a humano ativo;
- perguntas operacionais;
- pedido de catálogo;
- seleção de produto;
- handoff por comprovante/documento;
- cálculo de preço/pedido;
- geração de cobrança Asaas em sandbox.

## Riscos principais para mudança estrutural

### 1. Dupla fonte de verdade da conversa

Existem múltiplas tabelas relacionadas a estado:

- `conversations`;
- `messages`;
- `aline_conversations`;
- `aline_messages`;
- `conversation_state`;
- `conversation_events`;
- `customer_agent_memory`;
- `conversation_facts`;
- `conversation_pending_questions`.

Risco: uma mudança pode atualizar uma fonte e deixar outra obsoleta, quebrando chat, contexto ou agente.

Direção recomendada:

- `conversations` + `messages` como fonte operacional do CRM;
- `conversation_facts` + `conversation_pending_questions` + `agent_memory_snapshots` para memória estruturada;
- `aline_*` como legado/fallback até a migração encerrar;
- `conversation_state`/`conversation_events` apenas compatibilidade temporária.

### 2. Fluxo de agente concentrado em `aline-reply`

`aline-reply` virou um orquestrador grande demais.

Risco:

- correções pontuais criam regressões distantes;
- especialistas contaminam contexto entre si;
- regras de catálogo, pagamento, mídia e handoff ficam acopladas;
- difícil testar em isolamento.

Direção recomendada:

- extrair módulos puros;
- manter compatibilidade por wrapper;
- substituir aos poucos por V2 em piloto.

### 3. `zapi-unified` como gateway crítico

`zapi-unified` já é o caminho canônico, mas também concentra muita responsabilidade.

Risco:

- alteração de gateway quebra inbound e outbound ao mesmo tempo;
- duplicidade ou perda de mensagens;
- efeitos ruins no CRM.

Direção recomendada:

- congelar contrato de entrada/saída;
- separar normalização, persistência, dedupe, envio e chamada de agente;
- cobrir com cenários de payload reais.

### 4. Chat CRM pesado

`Chat.tsx` gerencia muitas responsabilidades:

- conversas;
- mensagens;
- cache;
- realtime;
- envio;
- mídia;
- edição/exclusão;
- pedidos;
- handoff;
- filtros;
- notificações;
- presença;
- fallback de `aline_messages`.

Risco:

- refatoração backend quebra comportamento visual;
- performance degrada em conversas longas;
- fallback mascara bugs de espelhamento.

Direção recomendada:

- extrair hooks por responsabilidade;
- virtualizar lista;
- padronizar leitura em `messages`;
- remover fallback quando espelhamento estiver confiável.

### 5. Funções públicas com service role

Várias functions públicas usam `SUPABASE_SERVICE_ROLE_KEY`.

Risco:

- qualquer falha de validação de payload ou origem pode permitir ação indevida;
- webhooks falsos podem gerar mensagens, pedidos ou alterações.

Direção recomendada:

- validar tokens/assinaturas por origem;
- limitar ações por função;
- registrar auditoria;
- separar endpoints públicos de endpoints internos.

## Arquitetura recomendada para a mudança estrutural

### Princípio 1: gateway único

Todo inbound externo deve entrar por:

```txt
zapi-webhook / instagram-webhook
  -> zapi-unified / ingress-unified
```

Nenhum provedor externo deve chamar diretamente:

- `ai-chat`;
- `aline-reply`;
- `automation-send`;
- funções internas de catálogo;
- funções internas de agente.

### Princípio 2: contrato normalizado

Criar e preservar um contrato único de mensagem normalizada:

```ts
type NormalizedInbound = {
  source: "whatsapp" | "instagram" | "crm";
  phone: string;
  contactName: string | null;
  text: string;
  normalizedText: string;
  media: {
    type: "text" | "image" | "video" | "audio" | "document" | "sticker" | "location" | "contact" | "button" | "list" | "reaction" | "unknown";
    url: string | null;
    caption: string | null;
  };
  externalReferenceType: "ig_reel" | "ig_post" | "ig_story" | "link" | null;
  productSignals: string[];
  operationalQuestions: string[];
  commerceSignals: string[];
  handoffSignals: string[];
  safetySignals: string[];
};
```

### Princípio 3: decisão separada de execução

Separar:

- normalizar entrada;
- decidir agente;
- decidir ação;
- montar resposta;
- enviar resposta;
- persistir memória;
- registrar log.

Isso permite testar decisão sem chamar OpenAI, Z-API ou Supabase real.

### Princípio 4: modo sombra antes de ativar

Para cada troca:

1. V1 responde real;
2. V2 decide em sombra;
3. logs comparam V1 x V2;
4. V2 ativa por telefone interno;
5. V2 ativa por agente;
6. V2 ativa por percentual;
7. V1 vira fallback;
8. V1 é removida.

### Princípio 5: fonte única de conversa

O CRM deve depender de:

- `conversations`;
- `messages`;
- tabelas auxiliares de fatos/memória.

Fallback para `aline_messages` deve ser temporário e medido.

## Roteiro de mudança estrutural

### Fase 0: estabilização antes de mexer

Objetivo: garantir que o estado atual é reproduzível.

Ações:

- restaurar dependências;
- fazer `npm run build` passar;
- fazer `npm run lint` passar para frontend;
- criar comando separado para lint/check das Edge Functions;
- remover `.env` do versionamento;
- criar `.env.example`;
- documentar secrets por ambiente;
- congelar URLs externas oficiais.

Critério de saída:

- build local reproduzível;
- lint mínimo executável;
- documentação de ambiente confiável.

### Fase 1: segurança e observabilidade

Objetivo: mudar com capacidade de ver e reverter.

Ações:

- registrar rota de entrada real;
- registrar payload normalizado;
- registrar agente decidido;
- registrar motivo da decisão;
- registrar quando humano bloqueia automação;
- registrar divergência V1/V2;
- revisar functions públicas com service role;
- validar webhooks com tokens/assinaturas;
- criar dashboard simples de erros e divergências.

Critério de saída:

- toda mensagem relevante tem trilha auditável.

### Fase 2: contratos e testes de núcleo

Objetivo: proteger regra crítica.

Ações:

- criar fixtures reais de payload Z-API;
- criar fixtures reais de Instagram;
- testar `phone.ts`;
- testar `inbound.ts`;
- testar `inbound-normalizer-v2.ts`;
- testar `agent-orchestrator-v2.ts`;
- testar dedupe/merge de mensagens;
- testar casos Keila/Kate/Aline/Malu/humano.

Critério de saída:

- mudança em normalização/roteamento falha em teste se quebrar casos conhecidos.

### Fase 3: extração gradual de `aline-reply`

Objetivo: reduzir risco do monólito.

Extrações sugeridas:

- detecção de intenção;
- roteamento de agente;
- estado/memória por agente;
- catálogo Keila;
- catálogo Kate;
- catálogo Malu;
- fluxo de pagamento;
- handoff humano;
- geração de prévia;
- respostas operacionais;
- persistência de decisão.

Critério de saída:

- `aline-reply` vira um orquestrador fino ou wrapper de compatibilidade.

### Fase 4: V2 em piloto real

Objetivo: trocar motor sem impacto amplo.

Ações:

- ativar V2 apenas por telefones internos;
- ativar por agente menos arriscado;
- comparar taxa de silêncio, handoff, catálogo e resposta;
- manter V1 como fallback;
- revisar logs diariamente.

Critério de saída:

- V2 responde corretamente em amostra controlada.

### Fase 5: consolidação do chat

Objetivo: CRM refletir exatamente o WhatsApp.

Ações:

- garantir persistência de toda entrada em `messages`;
- garantir persistência de toda saída em `messages`;
- remover dependência funcional de `aline_messages`;
- manter fallback apenas para consulta histórica;
- paginar por cursor;
- virtualizar mensagens;
- separar hooks do `Chat.tsx`.

Critério de saída:

- conversa grande abre rápido;
- mensagens do WhatsApp e CRM batem;
- fallback não é necessário para operação normal.

### Fase 6: aposentadoria do legado

Objetivo: remover caminhos concorrentes.

Ações:

- medir chamadas a endpoints legados;
- transformar endpoints legados em proxy ou 410 controlado;
- remover branches não usados;
- remover tabelas legadas apenas após janela de retenção;
- atualizar docs e telas.

Critério de saída:

- fluxo único previsível;
- menos exceções;
- menos acoplamento;
- operação monitorável.

## Checklist antes de iniciar a mudança grande

- [ ] Dependências restauradas.
- [ ] `npm run build` passando.
- [ ] `npm run lint` passando.
- [ ] `.env` fora do Git.
- [ ] `.env.example` criado.
- [ ] Cliente Supabase único decidido.
- [ ] Functions públicas auditadas.
- [ ] Tokens de webhook validados.
- [ ] Fixtures reais de payload coletadas.
- [ ] Testes mínimos de normalização criados.
- [ ] Testes mínimos de roteamento criados.
- [ ] Plano de rollback escrito.
- [ ] Feature flags definidas.
- [ ] Telefones internos de piloto definidos.
- [ ] Métricas de sucesso definidas.

## Métricas recomendadas

### Atendimento

- mensagens recebidas por canal;
- mensagens respondidas automaticamente;
- mensagens silenciadas por humano ativo;
- mensagens sem resposta;
- tempo médio até resposta;
- handoffs para humano;
- motivo de handoff.

### Agentes

- agente decidido;
- agente anterior;
- troca de agente;
- confiança da decisão;
- perguntas operacionais respondidas;
- pedidos de catálogo;
- seleções de produto;
- divergência V1/V2.

### Catálogo

- produtos enviados;
- produtos sem estoque bloqueados;
- produtos sem mídia bloqueados;
- produtos com `needs_review`;
- cliques/seleções por SKU.

### Operação

- erros por Edge Function;
- latência de Z-API;
- falhas de envio;
- duplicidade de mensagens;
- callbacks de pagamento;
- cobranças criadas;
- cobranças pagas.

## Decisões arquiteturais pendentes

1. Qual será a fonte definitiva de memória do agente?
2. Quando `aline_messages` deixa de ser fallback?
3. `conversation_state` será migrada ou aposentada?
4. Quais endpoints públicos precisam continuar públicos?
5. Qual assinatura/token valida cada webhook?
6. O V2 responderá primeiro por telefone, agente ou percentual?
7. Qual suíte de testes será adotada para Edge Functions?
8. O cliente Supabase hardcoded será removido ou mantido temporariamente?
9. Qual política de retenção para logs e mensagens?
10. Como será feita a reconciliação de conversas duplicadas por telefone?

## Recomendações finais

O sistema está funcional e tem uma direção arquitetural clara, mas a mudança estrutural deve começar por estabilização, observabilidade e testes mínimos. O maior risco não é escrever a V2; ela já começou. O maior risco é trocar o motor sem enxergar divergências e sem proteger os fluxos que vendem hoje.

Ordem recomendada:

1. tornar o ambiente verificável;
2. proteger entrada, decisão e espelhamento com testes;
3. medir V1 vs V2;
4. ativar V2 em piloto;
5. reduzir `aline-reply` e `Chat.tsx` por extrações pequenas;
6. aposentar legado somente depois de evidência operacional.

Este documento deve ser atualizado conforme as decisões forem tomadas e conforme a refatoração avançar.
