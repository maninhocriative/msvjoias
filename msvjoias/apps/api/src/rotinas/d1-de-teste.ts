import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

/**
 * Um D1 de mentira, com SQLite de verdade.
 *
 * Por que não um mock de objeto: um mock responde o que eu mandar responder,
 * e então o teste prova que eu sei o que escrevi — não que a consulta
 * funciona. Aqui o SQL roda de verdade, contra o schema de verdade, e um
 * erro de coluna ou de junção aparece no teste em vez de aparecer em
 * produção.
 *
 * Só para teste. Não entra em nada que roda no Worker.
 */

type Linha = Record<string, unknown>;

class StatementDeTeste {
  constructor(private db: DatabaseSync, private sql: string, private params: unknown[] = []) {}

  bind(...params: unknown[]) {
    return new StatementDeTeste(this.db, this.sql, params);
  }

  private normalizar(v: unknown) {
    // SQLite não guarda boolean nem undefined
    if (typeof v === "boolean") return v ? 1 : 0;
    if (v === undefined) return null;
    return v as never;
  }

  async first<T = Linha>(): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const r = stmt.get(...this.params.map((p) => this.normalizar(p)));
    return (r as T) ?? null;
  }

  async all<T = Linha>(): Promise<{ results: T[] }> {
    const stmt = this.db.prepare(this.sql);
    return { results: stmt.all(...this.params.map((p) => this.normalizar(p))) as T[] };
  }

  async run(): Promise<{ success: boolean }> {
    const stmt = this.db.prepare(this.sql);
    stmt.run(...this.params.map((p) => this.normalizar(p)));
    return { success: true };
  }
}

export class D1DeTeste {
  readonly db: DatabaseSync;

  constructor() {
    this.db = new DatabaseSync(":memory:");
  }

  prepare(sql: string) {
    return new StatementDeTeste(this.db, sql);
  }

  async batch(stmts: StatementDeTeste[]) {
    for (const s of stmts) await s.run();
    return [];
  }

  exec(sql: string) {
    this.db.exec(sql);
  }
}

/** O schema mínimo que o motor das rotinas toca, do jeito que ele é. */
export function montarBanco(): D1DeTeste {
  const d1 = new D1DeTeste();

  d1.exec(`
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      customer_ref TEXT,
      channel TEXT NOT NULL,
      channel_customer_id TEXT,
      customer_name TEXT,
      stage TEXT,
      status TEXT,
      human_takeover INTEGER DEFAULT 0,
      automation_paused INTEGER DEFAULT 0,
      last_message_at TEXT,
      last_customer_message_at TEXT,
      last_agent_message_at TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      direction TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      sender_id TEXT,
      body TEXT,
      message_type TEXT NOT NULL,
      external_message_id TEXT,
      status TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_messages_external ON messages(external_message_id)
      WHERE external_message_id IS NOT NULL;
    /* Copiado da migracao 0007, incluindo o que NAO existe: catalog_products
     * nao tem coluna stock. Inventar a coluna aqui foi o que deixou passar
     * uma consulta quebrada para producao. */
    CREATE TABLE catalog_products (
      id TEXT PRIMARY KEY, sku TEXT NOT NULL, category_slug TEXT,
      name TEXT NOT NULL, description TEXT, price_cents INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE catalog_product_sizes (
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL, size TEXT NOT NULL,
      stock INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE catalog_product_images (
      id TEXT PRIMARY KEY, product_id TEXT, r2_key TEXT, content_type TEXT,
      is_primary INTEGER DEFAULT 0
    );
    CREATE TABLE outbox_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT, channel TEXT,
      to_channel_customer_id TEXT, message_type TEXT, body TEXT, payload_json TEXT,
      status TEXT, attempts INTEGER, scheduled_for TEXT, created_at TEXT,
      updated_at TEXT, product_sku TEXT, last_error TEXT
    );
  `);

  /* As tabelas das rotinas saem da própria migração, não de uma cópia
   * escrita à mão: se a migração e o teste discordarem, é a migração que
   * vale, e o teste tem de sentir isso. */
  const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const migracao = path.resolve(aqui, "../../../../packages/db/d1/migrations/0021_rotinas_homologacao.sql");
  d1.exec(fs.readFileSync(migracao, "utf8"));

  return d1;
}
