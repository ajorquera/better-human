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
