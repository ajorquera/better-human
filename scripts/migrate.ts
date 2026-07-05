// Apply all Drizzle migrations (schema + FTS5 triggers) to the configured DB.
// Run with `npm run db:migrate`; DATABASE_PATH overrides the default ./data/app.db.
import { resolve } from "node:path";
import { createDb } from "../src/db";

const path = process.env.DATABASE_PATH ?? resolve(process.cwd(), "data", "app.db");
createDb(path);
console.log(`Migrations applied to ${path}`);
