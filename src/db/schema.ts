import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Source Documents — the immutable Corpus. A row is a single artifact: a
 * Journal Entry, a therapy transcript, an upload, or an imported vault file.
 * Immutable by contract: rows are only ever inserted, never updated or deleted.
 * The FTS5 index (`source_documents_fts`) is kept in sync by triggers defined
 * in the migrations, not by application code.
 */
export const sourceDocumentType = ["journal", "therapy", "upload", "import"] as const;
export type SourceDocumentType = (typeof sourceDocumentType)[number];

export const sourceDocuments = sqliteTable("source_documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  type: text("type", { enum: sourceDocumentType }).notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  authoredAt: text("authored_at").notNull(),
  sourcePath: text("source_path"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type SourceDocument = typeof sourceDocuments.$inferSelect;
export type NewSourceDocument = typeof sourceDocuments.$inferInsert;
