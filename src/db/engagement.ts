import { asc } from "drizzle-orm";
import { getDb } from "./index";
import { engagementRules } from "./schema";

/**
 * Store the Owner's vault engagement rules (from `index.md`) for the Companion's
 * system prompt. Idempotent on `source_path`: re-importing the same file inserts
 * nothing, so re-running the importer never duplicates the rules.
 */
export function saveEngagementRules(sourcePath: string, content: string): void {
  getDb()
    .insert(engagementRules)
    .values({ sourcePath, content })
    .onConflictDoNothing({ target: engagementRules.sourcePath })
    .run();
}

/**
 * The engagement rules the Companion loads into its system prompt, newest first
 * and joined into one block. Empty string when the vault had no `index.md`.
 */
export function getEngagementRules(): string {
  return getDb()
    .select()
    .from(engagementRules)
    .orderBy(asc(engagementRules.id))
    .all()
    .map((r) => r.content)
    .join("\n\n");
}
