// Apply all Drizzle migrations (schema + FTS5 triggers) to the configured DB.
// Run with `npm run db:migrate`; DATABASE_PATH overrides the default ./data/app.db.
import { createDb, resolveDbPath } from "../src/db";

const path = resolveDbPath();
createDb(path);
console.log(`Migrations applied to ${path}`);
