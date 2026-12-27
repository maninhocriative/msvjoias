# Continuidade — 19/07/2026

Este registro foi reconstruído a partir do estado do Git e dos horários de modificação dos arquivos. Não houve commit em 19/07/2026; o último commit encontrado é `42da82d`, de 08/07/2026 (`fix(instagram): disable public comment replies`). Portanto, as mudanças descritas abaixo ainda estão no diretório de trabalho e podem incluir trabalho iniciado antes de hoje.

## Trabalho identificado

- Evolução do inbox/chat: novo `InboxView2`, estado de leitura, não lidos, presença, compositor, tags únicas, ajustes responsivos e correções de layout.
- Autenticação e autorização: integração Supabase no frontend, contexto de autenticação, tela de login, middleware da API, usuários e RBAC.
- Área comercial: rotas e telas de vendas, pedidos, catálogo/recursos e suporte a cashback e tempos comerciais.
- Integrações de mensagens: ajustes em Meta/WhatsApp, Instagram e Facebook, fila de webhooks e serviço dedicado ao WhatsApp.
- Mídia e migração: melhorias no armazenamento de mídia, nova rota de mídia e rota de migração legada.
- Agentes/automação: fatos de negócio com testes e migração para locks de automação.
- Banco de dados: novas migrações D1 (`0002` a `0005`) e Supabase (`0002` e `0003`), além da atualização do schema D1.
- Configuração e documentação: CORS, secrets de exemplo, arquitetura, banco e documentação de webhooks.
- Dependências: instalação/atualização de pacotes, incluindo cliente Supabase; `pnpm-lock.yaml` foi alterado.
- Verificação visual: existem capturas `chat-layout-check.png` e `chat-layout-check-loaded.png`.

## Estado ao encerrar

- 33 arquivos rastreados modificados: aproximadamente 2.083 inserções e 158 remoções.
- Há vários arquivos novos ainda não rastreados pelo Git.
- Não há alterações no staging area.
- Existe um arquivo local `.secrets/production.env`; preservar seus valores e nunca registrá-lo no Git.

## Retomada sugerida

1. Revisar o diff por área (API, web, banco e integrações).
2. Executar testes, typecheck e build do monorepo.
3. Confirmar quais migrações já foram aplicadas nos ambientes.
4. Validar login/RBAC, inbox em tempo real, envio de mensagens e fluxos comerciais.
5. Separar as mudanças em commits pequenos e coerentes, evitando arquivos de segredos e artefatos locais.
