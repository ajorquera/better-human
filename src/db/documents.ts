import { desc, eq } from "drizzle-orm";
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
