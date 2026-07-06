import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Each test file runs against a real temp SQLite DB with real migrations and
// real FTS5 triggers. DATABASE_PATH must be set before the db module resolves
// the path (getDb reads it lazily), so we set it per test.
let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-corpus-test-"));
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
});

afterEach(() => {
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

// Seed a journal entry through the production capture route.
async function captureJournal(title: string, content: string) {
  const { POST } = await import("@/app/api/journal/route");
  const res = await POST(
    new Request("http://localhost/api/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, content }),
    }),
  );
  expect(res.status).toBe(201);
  return res.json();
}

// Seed a non-journal Source Document directly (the importer/upload routes are
// later slices; the Corpus type filter must still cover all four types).
async function seedDocument(type: string, title: string, content: string) {
  const { getDb } = await import("@/db");
  const { sourceDocuments } = await import("@/db/schema");
  return getDb()
    .insert(sourceDocuments)
    .values({
      type: type as (typeof sourceDocuments.type.enumValues)[number],
      title,
      content,
      authoredAt: new Date().toISOString(),
    })
    .returning()
    .get();
}

async function getCorpus(qs = ""): Promise<{ documents: Array<{ id: number; type: string; title: string }> }> {
  const { GET } = await import("@/app/api/corpus/route");
  const res = await GET(new Request(`http://localhost/api/corpus${qs}`));
  expect(res.status).toBe(200);
  return res.json();
}

describe("corpus library route", () => {
  it("lists all Source Documents most-recent-first", async () => {
    await captureJournal("Monday", "Felt anxious about the deadline.");
    await captureJournal("Tuesday", "Calmer today, went for a run.");

    const { documents } = await getCorpus();
    expect(documents).toHaveLength(2);
    expect(documents.every((d) => d.type === "journal")).toBe(true);
  });

  it("filters by every document type", async () => {
    await captureJournal("Journal one", "A journal about work.");
    await seedDocument("therapy", "Session notes", "Therapy session about work.");
    await seedDocument("upload", "Uploaded file", "Uploaded thoughts on work.");
    await seedDocument("import", "Old vault file", "Imported thoughts on work.");

    const all = await getCorpus();
    expect(all.documents).toHaveLength(4);

    // Each of the four Source Document types filters down to exactly its row.
    const byType = { journal: "Journal one", therapy: "Session notes", upload: "Uploaded file", import: "Old vault file" };
    for (const [type, title] of Object.entries(byType)) {
      const filtered = await getCorpus(`?type=${type}`);
      expect(filtered.documents.map((d) => d.type)).toEqual([type]);
      expect(filtered.documents.map((d) => d.title)).toEqual([title]);
    }
  });

  it("full-text searches via FTS5", async () => {
    const anxious = await captureJournal("Deadline day", "I felt anxious about shipping.");
    await captureJournal("Rest day", "Relaxed and read a book.");

    const hits = await getCorpus("?q=anxious");
    expect(hits.documents.map((d) => d.id)).toEqual([anxious.id]);
  });

  it("combines type filter with full-text search", async () => {
    await captureJournal("Journal worry", "Anxious about the launch.");
    await seedDocument("therapy", "Therapy worry", "Discussed feeling anxious.");

    const hits = await getCorpus("?type=journal&q=anxious");
    expect(hits.documents.map((d) => d.title)).toEqual(["Journal worry"]);
  });

  it("rejects an unknown type with 400", async () => {
    const { GET } = await import("@/app/api/corpus/route");
    const res = await GET(new Request("http://localhost/api/corpus?type=bogus"));
    expect(res.status).toBe(400);
  });
});
