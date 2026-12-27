# Auditoria do chat — 27/12/2026

Varredura feita antes de seguir, a pedido do usuário: achar o que está solto
enquanto o código ainda é pequeno.

Resultado: **6 problemas**, todos do mesmo tipo — a reconstrução mudou a fonte
de dados e o chat continuou apontando para a antiga.

---

## 1. Envio em lote sem intervalo — RISCO DE BLOQUEIO 🔴

`InboxView2.tsx` dispara **todos os produtos e todas as mídias de uma vez**:

```ts
Promise.allSettled(products.map(async (product) => { ... }))   // até 20 em paralelo
Promise.allSettled(files.map(async (file) => { ... }))
```

Zero intervalo. É exatamente o padrão que queima número de WhatsApp.

Contradiz o que já foi combinado e construído: `planejarCards()` em
`@msvjoias/shared` espaça 2 a 5 segundos entre cards, e a tabela
`catalog_card_batches` existe para controlar o lote. **Nada disso é usado
pelo chat.**

## 2. Seletor de catálogo lê a fonte errada 🔴

O chat chama `/resources/catalog` → tabela `products` do **Supabase**.
O catálogo verdadeiro agora é `catalog_products` no **D1**.

Consequência: produto cadastrado na tela nova de Catálogo **não aparece**
para enviar no chat. Preço e estoque editados também não refletem.

## 3. Registrar venda pelo chat está quebrado 🔴

`createSale()` manda o formato antigo (`customer_name`, `total_price`,
`product_name`), mas `/sales` foi reconstruída e espera `clienteNome`,
`produtoNome`, `valorCents`.

Resultado: 422 "Informe o nome do cliente" em toda venda feita pelo chat.

## 4. Chamada para função apagada 🔴

`conversations.ts:179` chama `/functions/v1/automation-send` — removida na
limpeza de 26/12. Envio em conversa do histórico legado dá 404.

## 5. Envio aponta para o provedor errado 🟡

`meta-whatsapp.ts` envia por `graph.facebook.com` (Meta Cloud API), mas a
decisão foi usar o **gateway Baileys**. Enquanto o gateway não existe, o envio
não funciona de qualquer forma — mas o código precisa apontar para o lugar certo.

## 6. Infra anti-bloqueio ociosa 🟡

`outbox_messages` (com `scheduled_for`), `catalog_card_batches`,
`planejarCards`, `clampIntervalo`, `MENSAGEM_INTERRUPCAO` — tudo construído,
testado e **não ligado em nada**.

---

## O que não está quebrado (verificado)

- Nenhuma chamada órfã a edge function no `InboxView2`
- Nenhum `catch` vazio engolindo erro
- `setInterval` e `addEventListener` com limpeza correta
- WebSocket conectando e invalidando cache certo
- Áudio com prévia funcionando
- Múltiplas imagens funcionando
