import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Test dùng DB trong RAM. Container: DATA_DIR=/app/data (volume).
function dbPath(): string {
  if (process.env.DB_PATH) return process.env.DB_PATH;
  if (process.env.VITEST) return ":memory:";
  const dir = process.env.DATA_DIR ?? fileURLToPath(new URL("../../data", import.meta.url));
  mkdirSync(dir, { recursive: true });
  return join(dir, "gofind.db");
}

export const db = new Database(dbPath());
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS listings (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS places (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY, brief TEXT, last_checked_at TEXT);
CREATE TABLE IF NOT EXISTS sessions (session_id TEXT PRIMARY KEY, created_at TEXT NOT NULL,
  last_results TEXT, plan TEXT, plan_ctx TEXT);
CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, slot TEXT NOT NULL,
  user_id TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (listing_id, slot));
CREATE TABLE IF NOT EXISTS confirmations (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_id TEXT NOT NULL,
  action TEXT NOT NULL, params TEXT NOT NULL, token TEXT NOT NULL, token_hash TEXT NOT NULL, listing_version TEXT NOT NULL, status TEXT NOT NULL,
  slot_options TEXT NOT NULL, listing_title TEXT NOT NULL, expires_at TEXT NOT NULL, plan_id TEXT, subtask_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sent_messages (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, user_id TEXT NOT NULL,
  message TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, at TEXT NOT NULL, real_at TEXT NOT NULL,
  actor TEXT NOT NULL, action TEXT NOT NULL, params TEXT NOT NULL, result TEXT NOT NULL);
`);

export function kvGet(k: string): string | null {
  const row = db.prepare("SELECT v FROM kv WHERE k = ?").get(k) as { v: string } | undefined;
  return row?.v ?? null;
}

export function kvSet(k: string, v: string | null): void {
  if (v === null) db.prepare("DELETE FROM kv WHERE k = ?").run(k);
  else db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);
}
