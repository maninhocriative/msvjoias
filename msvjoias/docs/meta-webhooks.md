# Meta Webhooks

Endpoints:

- `GET /webhooks/meta`: validates `hub.verify_token` and returns `hub.challenge`.
- `POST /webhooks/meta`: validates signature when configured, sanitizes payload, stores `webhook_events`, pushes to Queue and returns quickly.

Queue processing:

1. Normalize WhatsApp, Instagram or Facebook payload.
2. Upsert D1 conversation.
3. Insert D1 message with idempotency.
4. Notify Durable Object conversation room.
5. Mark webhook event as processed.

WhatsApp Cloud API:

- META_GRAPH_API_VERSION controls the Graph API version without a redeploy of application code.
- META_WHATSAPP_PHONE_NUMBER_ID identifies the sending number.
- META_WHATSAPP_TOKEN authenticates sending and media downloads.
- Manual messages are sent directly to the Meta messages endpoint and immediately pause the AI.
- Delivery webhooks update message states: sent, delivered, read and failed.
- Received WhatsApp media is downloaded with the Meta token and persisted in R2 before rendering.

Payloads are sanitized before persistence. Secrets and tokens are redacted.
