import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { dataDir } from './config.js';
type Result<T> = { rows: T[]; rowCount?: number | null; affectedRows?: number };
type Database = { query: <T = any>(sql: string, params?: any[]) => Promise<Result<T>>; close: () => Promise<void> };
let instance: Database | undefined;
export async function db(): Promise<Database> {
  if (instance) return instance;
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
    instance = { query: (s, p) => pool.query(s, p) as Promise<any>, close: () => pool.end() };
  } else {
    await mkdir(dataDir, { recursive: true });
    const pg = new PGlite(join(dataDir, 'pglite'));
    await pg.waitReady;
    instance = { query: (s, p) => pg.query(s, p), close: () => pg.close() };
  }
  return instance!;
}
export async function query<T = any>(sql: string, params: any[] = []) { return (await db()).query<T>(sql, params); }
export async function migrate() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL, role text NOT NULL DEFAULT 'user', created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS decks (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), revision integer NOT NULL DEFAULT 1, document jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS versions (id text PRIMARY KEY, deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE, revision integer NOT NULL, document jsonb NOT NULL, label text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(deck_id, revision))`,
    `CREATE TABLE IF NOT EXISTS fonts (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), name text NOT NULL, filename text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS jobs (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE, base_revision integer NOT NULL, request jsonb NOT NULL, working_document jsonb NOT NULL, rules jsonb NOT NULL, status text NOT NULL DEFAULT 'queued', progress integer NOT NULL DEFAULT 0, log jsonb NOT NULL DEFAULT '[]', result jsonb, error text, usage integer NOT NULL DEFAULT 0, attempts integer NOT NULL DEFAULT 0, lease_owner text, lease_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE INDEX IF NOT EXISTS jobs_pending ON jobs (status, created_at)`,
    `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS token_budget integer`,
    `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS checkpoint jsonb`,
    `UPDATE jobs SET token_budget=COALESCE((rules->'agent'->>'maxTokens')::integer,150000) WHERE token_budget IS NULL`,
    `CREATE INDEX IF NOT EXISTS decks_owner ON decks (user_id)`,
  ];
  for (const statement of statements) await query(statement);
}
