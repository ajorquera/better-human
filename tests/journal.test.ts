import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

// Each test file runs against a real temp SQLite DB with real migrations and
// real FTS5 triggers. DATABASE_PATH must be set before the db module resolves
// the path (getDb reads it lazily), so we set it here at module load.
let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-test-"));
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
});

afterEach(() => {
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("journal capture end-to-end", () => {
  it("POST creates a journal Source Document, persists it, indexes it in FTS5, and reads back via the view route", async () => {
    const { POST } = await import("@/app/api/journal/route");
    const { GET } = await import("@/app/api/documents/[id]/route");
    const { getDb } = await import("@/db");
    const { sourceDocuments } = await import("@/db/schema");

    // POST a journal entry through the route handler (Request in -> Response out).
    const res = await POST(
      new Request("http://localhost/api/journal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "First entry",
          content: "# Hello\n\nToday I felt anxious about the deadline.",
          authoredAt: "2026-07-05T10:00:00.000Z",
        }),
      }),
    );
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.id).toBeTypeOf("number");
    expect(created.type).toBe("journal");

    // Assert the DB row exists with the submitted content.
    const rows = getDb().select().from(sourceDocuments).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("First entry");
    expect(rows[0].content).toContain("anxious about the deadline");
    expect(rows[0].type).toBe("journal");
    expect(rows[0].authoredAt).toBe("2026-07-05T10:00:00.000Z");

    // Assert the FTS5 index is in sync via the insert trigger (queryable).
    const hits = getDb().all<{ id: number }>(
      sql`SELECT rowid AS id FROM source_documents_fts WHERE source_documents_fts MATCH 'anxious'`,
    );
    expect(hits.map((h) => h.id)).toContain(created.id);

    // Read it back via the document view route.
    const viewRes = await GET(new Request(`http://localhost/api/documents/${created.id}`), {
      params: Promise.resolve({ id: String(created.id) }),
    });
    expect(viewRes.status).toBe(200);
    const doc = await viewRes.json();
    expect(doc.title).toBe("First entry");
    expect(doc.content).toContain("Today I felt anxious");
    expect(doc.authoredAt).toBe("2026-07-05T10:00:00.000Z");
  });

  it("rejects invalid journal input with 400 and writes nothing", async () => {
    const { POST } = await import("@/app/api/journal/route");
    const { getDb } = await import("@/db");
    const { sourceDocuments } = await import("@/db/schema");

    const res = await POST(
      new Request("http://localhost/api/journal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "", content: "" }),
      }),
    );
    expect(res.status).toBe(400);
    expect(getDb().select().from(sourceDocuments).all()).toHaveLength(0);
  });

  it("returns 404 for a missing document", async () => {
    const { GET } = await import("@/app/api/documents/[id]/route");
    const res = await GET(new Request("http://localhost/api/documents/999"), {
      params: Promise.resolve({ id: "999" }),
    });
    expect(res.status).toBe(404);
  });

  it("Source Documents are immutable — no update or delete route exists", async () => {
    const journalRoute = await import("@/app/api/journal/route");
    const documentRoute = await import("@/app/api/documents/[id]/route");
    // No mutation verbs anywhere in the corpus routes.
    for (const mod of [journalRoute, documentRoute]) {
      expect(mod).not.toHaveProperty("PUT");
      expect(mod).not.toHaveProperty("PATCH");
      expect(mod).not.toHaveProperty("DELETE");
    }
  });
});
