import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "./index";
import { sourceDocuments, type SourceDocument, type SourceDocumentType } from "./schema";

export interface CreateJournalEntryInput {
  title: string;
  content: string;
  /** ISO-8601 timestamp the entry pertains to; defaults to now. */
  authoredAt?: string;
}

/**
 * Persist a new Journal Entry as an immutable Source Document of type `journal`.
 * The FTS5 index is populated by the insert trigger, not here.
 */
export function createJournalEntry(input: CreateJournalEntryInput): SourceDocument {
  const db = getDb();
  return db
    .insert(sourceDocuments)
    .values({
      type: "journal",
      title: input.title,
      content: input.content,
      authoredAt: input.authoredAt ?? new Date().toISOString(),
    })
    .returning()
    .get();
}

/** Fetch a single Source Document by id, or undefined if it does not exist. */
export function getDocument(id: number): SourceDocument | undefined {
  return getDb().select().from(sourceDocuments).where(eq(sourceDocuments.id, id)).get();
}

/** Most-recently-created Source Documents first, for the home / library views. */
export function listRecentDocuments(limit = 20): SourceDocument[] {
  return getDb()
    .select()
    .from(sourceDocuments)
    .orderBy(desc(sourceDocuments.createdAt), desc(sourceDocuments.id))
    .limit(limit)
    .all();
}

export interface ListDocumentsInput {
  /** Restrict to a single Source Document type. */
  type?: SourceDocumentType;
  /** Free-text query; matched against title + content via the FTS5 index. */
  query?: string;
  limit?: number;
}

/**
 * Turn arbitrary user input into a safe FTS5 MATCH expression. We keep only
 * word characters (dropping FTS operators like `"`, `*`, `(`, `-` that would
 * otherwise be a syntax error) and make each token a prefix query so partial
 * words match. Returns null when the query has no searchable tokens.
 */
function toFtsMatch(query: string | undefined): string | null {
  if (!query) return null;
  const tokens = query.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(" ");
}

// Map a raw (snake_case) source_documents row to the camelCase SourceDocument
// shape Drizzle would produce, for the hand-written FTS join query.
function rowToDocument(r: Record<string, unknown>): SourceDocument {
  return {
    id: r.id as number,
    type: r.type as SourceDocumentType,
    title: r.title as string,
    content: r.content as string,
    authoredAt: r.authored_at as string,
    sourcePath: (r.source_path ?? null) as string | null,
    createdAt: r.created_at as string,
  };
}

/**
 * The Corpus library query: list Source Documents, optionally filtered by type
 * and/or a full-text search. With a search, results come from the FTS5 index
 * joined back to the documents and ordered by relevance (`rank`); without one,
 * they are ordered most-recent-first.
 */
export function listDocuments({ type, query, limit = 100 }: ListDocumentsInput = {}): SourceDocument[] {
  const db = getDb();
  const match = toFtsMatch(query);

  if (match) {
    const rows = db.all<Record<string, unknown>>(sql`
      SELECT d.*
      FROM source_documents_fts
      JOIN source_documents d ON d.id = source_documents_fts.rowid
      WHERE source_documents_fts MATCH ${match}
      ${type ? sql`AND d.type = ${type}` : sql``}
      ORDER BY rank
      LIMIT ${limit}
    `);
    return rows.map(rowToDocument);
  }

  return db
    .select()
    .from(sourceDocuments)
    .where(type ? eq(sourceDocuments.type, type) : undefined)
    .orderBy(desc(sourceDocuments.createdAt), desc(sourceDocuments.id))
    .limit(limit)
    .all();
}

export interface CorpusQuery {
  /** Restrict the library to a single document type; omit for the whole Corpus. */
  type?: SourceDocumentType;
}

/**
 * The Corpus library view: all Source Documents (imported or Owner-written),
 * newest authored first, optionally narrowed to a single type. Unlike the home
 * feed this is not capped — the library shows the entire Corpus.
 */
export function listCorpus(query: CorpusQuery = {}): SourceDocument[] {
  const db = getDb();
  const base = db.select().from(sourceDocuments);
  const filtered = query.type
    ? base.where(eq(sourceDocuments.type, query.type))
    : base;
  return filtered
    .orderBy(desc(sourceDocuments.authoredAt), desc(sourceDocuments.id))
    .all();
}
