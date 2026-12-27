export type Env = {
  DB: D1Database;
  META_WEBHOOK_QUEUE: Queue;
  MEDIA_BUCKET: R2Bucket;
  CONVERSATION_ROOM: DurableObjectNamespace;
  META_VERIFY_TOKEN: string;
  META_WEBHOOK_SECRET?: string;
  META_WHATSAPP_TOKEN?: string;
  META_WHATSAPP_PHONE_NUMBER_ID?: string;
  META_GRAPH_API_VERSION?: string;
  META_DATASET_ID?: string;
  META_ACCESS_TOKEN?: string;
  META_CONVERSIONS_ACCESS_TOKEN?: string;
  /** URL do app web, para onde o OAuth manda a tela de consentimento. */
  APP_URL?: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  INTERNAL_API_TOKEN?: string;
  CRON_SECRET?: string;
  SECRETS_MASTER_KEY?: string;
};
