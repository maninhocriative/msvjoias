# Database

## D1

D1 stores fast operational messaging data:

- conversations
- messages
- message_statuses
- message_attachments
- channel_accounts
- conversation_assignments
- conversation_tags
- conversation_stage_history
- outbox_messages
- webhook_events
- followup_jobs
- followup_attempts
- human_handoffs
- realtime_events

## Supabase

Supabase is the operational brain. It stores product, customer, user, order and intelligence data:

- profiles
- user_roles
- store_settings
- products
- product_variants
- categories
- catalog_product_facts
- catalog_product_embeddings
- customers
- customer_memory
- orders and payments
- agent decision logs

## R2

R2 stores all media bytes:

- inbound images, audio, videos and documents
- outbound attachments and recorded audio
- product media copies when a channel needs durable delivery
- previews or generated media

Only store R2 keys, public delivery URLs and content metadata in D1 or Supabase.

Never store secrets in either database.
