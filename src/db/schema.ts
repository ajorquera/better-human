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

/**
 * Profile claims — the living, distilled understanding of the Owner. Every claim
 * is tagged with one of the six Domains, carries a governance `tier`, and has a
 * `status`. Low-stakes `auto` claims are applied immediately as `approved`;
 * high-stakes `pattern` claims (Pattern Claims) are created `proposed` and wait
 * for the Owner's approval. Every claim must be traceable to sources via
 * `claim_citations`.
 */
export const domain = [
  "Identity",
  "Psychology",
  "Relationships",
  "Health",
  "Work",
  "Growth",
] as const;
export type Domain = (typeof domain)[number];

export const claimTier = ["auto", "pattern"] as const;
export type ClaimTier = (typeof claimTier)[number];

export const claimStatus = ["proposed", "approved", "rejected"] as const;
export type ClaimStatus = (typeof claimStatus)[number];

export const profileClaims = sqliteTable("profile_claims", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  domain: text("domain", { enum: domain }).notNull(),
  tier: text("tier", { enum: claimTier }).notNull(),
  status: text("status", { enum: claimStatus }).notNull(),
  text: text("text").notNull(),
  // Set for claims seeded from a vault profile file (the file's vault-relative
  // path); null for claims distilled from Journal Entries. It is the idempotency
  // key for seeding: a profile file already represented here is never re-seeded.
  sourcePath: text("source_path"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type ProfileClaim = typeof profileClaims.$inferSelect;
export type NewProfileClaim = typeof profileClaims.$inferInsert;

/**
 * Claim citations — the source-traceability link. Each row ties a Profile claim
 * to a Source Document plus the excerpt that supports it. Every claim has ≥1.
 */
export const claimCitations = sqliteTable("claim_citations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  claimId: integer("claim_id")
    .notNull()
    .references(() => profileClaims.id),
  documentId: integer("document_id")
    .notNull()
    .references(() => sourceDocuments.id),
  excerpt: text("excerpt").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type ClaimCitation = typeof claimCitations.$inferSelect;
export type NewClaimCitation = typeof claimCitations.$inferInsert;

/**
 * Engagement rules — the Owner's vault `index.md`, stored verbatim so the
 * Companion can load it into its system prompt. This is configuration for how
 * the AI talks to the Owner, NOT a claim about him, so it lives outside
 * `profile_claims`. Keyed on `source_path` for idempotent re-import.
 */
export const engagementRules = sqliteTable("engagement_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourcePath: text("source_path").notNull().unique(),
  content: text("content").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type EngagementRule = typeof engagementRules.$inferSelect;
export type NewEngagementRule = typeof engagementRules.$inferInsert;

/**
 * Chats — a Companion conversation. Each Chat owns an ordered transcript of
 * `chat_messages`. Transcripts persist across sessions and are revisitable. Per
 * the PRD's governance boundary, Chat transcripts are NOT distilled into the
 * Profile in v1 — only Journal Entries and uploads feed distillation.
 */
export const chats = sqliteTable("chats", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type Chat = typeof chats.$inferSelect;
export type NewChat = typeof chats.$inferInsert;

export const chatMessageRole = ["user", "assistant"] as const;
export type ChatMessageRole = (typeof chatMessageRole)[number];

/**
 * Chat messages — one turn of a Companion conversation. `content` is the visible
 * text of the turn (the user's message, or the Companion's streamed answer). The
 * agentic tool-use scaffolding (search/read tool calls and their results) is not
 * persisted; only the final visible transcript is.
 */
export const chatMessages = sqliteTable("chat_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  chatId: integer("chat_id")
    .notNull()
    .references(() => chats.id),
  role: text("role", { enum: chatMessageRole }).notNull(),
  content: text("content").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export type ChatMessage = typeof chatMessages.$inferSelect;
export type NewChatMessage = typeof chatMessages.$inferInsert;
