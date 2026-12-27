# Architecture

ACIUM Sales AI is a new monorepo. Legacy code is reference material only.

## Runtime

- Cloudflare Pages hosts `apps/web`.
- Cloudflare Workers hosts `apps/api`.
- Cloudflare D1 stores high-speed messaging state: normalized conversations, messages, statuses, outbox, webhook events and follow-up jobs.
- Cloudflare Durable Objects coordinate realtime conversation rooms.
- Cloudflare Queues decouple Meta webhooks from message normalization and agent routing.
- Cloudflare R2 stores all media files: inbound media, outbound attachments, product media copies when needed, audio, documents and previews.
- Supabase is the operational brain: users, roles, catalog intelligence, orders, customer memory, embeddings, agent configs, business rules and decision logs.

## Message Flow

Meta webhook enters `/webhooks/meta`, is verified, sanitized and stored in D1, then queued. Queue consumers normalize channel payloads into `NormalizedInboundMessage`, upsert conversations, insert messages, notify the Durable Object room and then hand off to the agent router.

Agents never receive raw Meta payloads.

## Storage Rules

- Store media bytes only in R2.
- Store media URLs, storage keys and metadata in D1 or Supabase according to the workflow.
- Keep Supabase focused on intelligence and business state, not file storage.
- Keep agent routing deterministic, auditable and easy to maintain: planner, catalog intelligence, channel sender and human handoff remain separate responsibilities.
