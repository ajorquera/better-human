import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

const MIGRATIONS_FOLDER = resolve(process.cwd(), "drizzle");

/**
 * Resolve the SQLite file path. Defaults to the gitignored `./data/` directory;
 * overridable via `DATABASE_PATH` so tests (and other environments) can point at
 * a temp file. `:memory:` is passed through untouched.
 */
function resolveDbPath(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured) return configured;
  return resolve(process.cwd(), "data", "app.db");
}

/**
 * Open a SQLite database at `path`, apply all Drizzle migrations (schema + FTS5
 * triggers), and return a Drizzle instance. Each distinct path gets its own
 * connection; production uses a single default path, tests use one temp path per
 * file. Exposed for tests that need a fresh, fully-migrated DB.
 */
export function createDb(path: string): DB {
  if (path !== ":memory:") {
    const dir = dirname(path);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

// Memoize one connection per resolved path so route handlers share a DB within
// a process instead of re-opening (and re-migrating) on every request.
const connections = new Map<string, DB>();

export function getDb(): DB {
  const path = resolveDbPath();
  let db = connections.get(path);
  if (!db) {
    db = createDb(path);
    connections.set(path, db);
  }
  return db;
}
