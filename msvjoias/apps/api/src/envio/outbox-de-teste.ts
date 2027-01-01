/**
 * O esquema da fila, para os testes, num lugar só.
 *
 * Havia TRÊS cópias escritas à mão — em `campanhas/envio.test.ts`,
 * `seguranca/vigia.test.ts` e `rotinas/d1-de-teste.ts` — e cada uma tinha as
 * colunas que o autor precisava no dia. Quando a porta passou a gravar
 * `bloco` e `origem`, dez testes quebraram com "no such column" num código
 * que estava certo.
 *
 * Pior do que quebrar à toa: o contrário. Um teste com menos colunas do que
 * a produção PASSA enquanto o código grava errado no banco de verdade.
 *
 * Esta é a lista que a produção tem, conferida em 01/01/2027 com
 * `pragma_table_info`. Coluna nova na migração entra aqui também.
 */
export const OUTBOX_DE_TESTE = `
  CREATE TABLE outbox_messages (
    id                     TEXT PRIMARY KEY,
    conversation_id        TEXT,
    channel                TEXT,
    to_channel_customer_id TEXT,
    channel_account_id     TEXT,
    message_type           TEXT,
    body                   TEXT,
    payload_json           TEXT,
    origem                 TEXT,
    bloco                  TEXT,
    status                 TEXT,
    attempts               INTEGER,
    scheduled_for          TEXT,
    sent_at                TEXT,
    created_at             TEXT,
    updated_at             TEXT,
    product_sku            TEXT,
    card_batch_id          TEXT,
    card_position          INTEGER,
    last_error             TEXT
  );
`;
