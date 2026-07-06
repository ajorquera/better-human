import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The importer is tested through its public seam: point it at a fixture vault
// directory and assert on the resulting DB state and the returned report.
// A real temp SQLite DB with real migrations/FTS5 triggers backs each test.

let tmpDir: string;
let vaultDir: string;

function write(rel: string, content: string): void {
  const abs = join(vaultDir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

function git(args: string[], env?: Record<string, string>): void {
  execFileSync("git", ["-C", vaultDir, ...args], {
    env: { ...process.env, ...env },
    stdio: "ignore",
  });
}

/**
 * Build a fixture vault: journal + therapy documents (some with YYYY-MM-DD
 * filename prefixes, one without so the git-history fallback is exercised),
 * plus attachments / PDFs / plumbing files that must be skipped. Then init a
 * git repo and commit the no-prefix file with a fixed author date.
 */
function buildFixtureVault(): void {
  write("journal/2024-03-15-deadline.md", "# Deadline\n\nToday I felt anxious about the deadline.");
  write("journal/anxiety-note.md", "# Anxiety\n\nA journal entry without a date prefix.");
  write("therapy/2024-02-10-notes.md", "# Therapy notes\n\nWe talked about avoidance.");
  write("notes/2024-04-01-session-with-psych.md", "# Session\n\nA session file classified as therapy.");

  // Must be skipped:
  write("attachments/photo.png", "not really a png");
  write("medical/2023-bloodwork.pdf", "not really a pdf");
  write(".claude/config.md", "# plumbing\n\nvault agent config");
  write("processed.md", "# processed\n\nvault plumbing marker");
  write("profile/identity.md", "# Identity\n\nProfile file — not a document in this slice.");

  git(["init", "-q"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test"]);
  git(["add", "-A"]);
  const date = "2024-05-20T12:00:00";
  git(["commit", "-q", "-m", "seed vault"], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  });
}

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-import-"));
  vaultDir = join(tmpDir, "vault");
  mkdirSync(vaultDir, { recursive: true });
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
  buildFixtureVault();
  // Profile seeding runs through the LLM seam; these tests assert on document
  // import, so a fake that proposes no claims keeps seeding a no-op.
  const { setLLMClient } = await import("@/llm/client");
  setLLMClient({ async complete() { return JSON.stringify({ claims: [] }); } });
});

afterEach(async () => {
  const { setLLMClient } = await import("@/llm/client");
  setLLMClient(null);
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("vault importer", () => {
  it("imports journal and therapy documents with correct types, resolving authored_at", async () => {
    const { importVault } = await import("@/import/vault");
    const { getDb } = await import("@/db");
    const { sourceDocuments } = await import("@/db/schema");

    const report = await importVault(vaultDir);

    expect(report.imported).toBe(4);
    expect(report.byType.journal).toBe(2);
    expect(report.byType.therapy).toBe(2);
    expect(report.duplicates).toBe(0);

    const rows = getDb().select().from(sourceDocuments).all();
    expect(rows).toHaveLength(4);

    const byPath = new Map(rows.map((r) => [r.sourcePath, r]));

    // Journal path -> journal; authored_at from the YYYY-MM-DD filename prefix.
    const deadline = byPath.get("journal/2024-03-15-deadline.md")!;
    expect(deadline.type).toBe("journal");
    expect(deadline.authoredAt.startsWith("2024-03-15")).toBe(true);

    // No filename prefix -> authored_at falls back to the first git commit date.
    const anxiety = byPath.get("journal/anxiety-note.md")!;
    expect(anxiety.type).toBe("journal");
    expect(anxiety.authoredAt.startsWith("2024-05-20")).toBe(true);

    // Therapy path -> therapy.
    expect(byPath.get("therapy/2024-02-10-notes.md")!.type).toBe("therapy");

    // A *session* filename -> therapy, regardless of its directory.
    expect(byPath.get("notes/2024-04-01-session-with-psych.md")!.type).toBe("therapy");
  });

  it("skips attachments, PDFs, and vault plumbing files", async () => {
    const { importVault } = await import("@/import/vault");
    const { getDb } = await import("@/db");
    const { sourceDocuments } = await import("@/db/schema");

    await importVault(vaultDir);

    const paths = getDb()
      .select()
      .from(sourceDocuments)
      .all()
      .map((r) => r.sourcePath);

    expect(paths).not.toContain("attachments/photo.png");
    expect(paths).not.toContain("medical/2023-bloodwork.pdf");
    expect(paths).not.toContain(".claude/config.md");
    expect(paths).not.toContain("processed.md");
    expect(paths).not.toContain("profile/identity.md");
  });

  it("is idempotent — re-running creates no duplicates", async () => {
    const { importVault } = await import("@/import/vault");
    const { getDb } = await import("@/db");
    const { sourceDocuments } = await import("@/db/schema");

    await importVault(vaultDir);
    const second = await importVault(vaultDir);

    expect(second.imported).toBe(0);
    expect(second.duplicates).toBe(4);
    expect(getDb().select().from(sourceDocuments).all()).toHaveLength(4);
  });

  it("produces a printable import report with counts per document type", async () => {
    const { importVault, formatReport } = await import("@/import/vault");

    const text = formatReport(await importVault(vaultDir));

    expect(text).toContain("journal");
    expect(text).toContain("therapy");
    expect(text).toMatch(/4/);
  });

  it("imported documents appear in the Corpus library, filterable by type", async () => {
    const { importVault } = await import("@/import/vault");
    const { listCorpus } = await import("@/db/documents");

    await importVault(vaultDir);

    // The whole Corpus is listed by default.
    const all = listCorpus();
    expect(all).toHaveLength(4);
    expect(all.map((d) => d.type).sort()).toEqual(["journal", "journal", "therapy", "therapy"]);

    // Filtering by type narrows the library to one document type.
    const therapyOnly = listCorpus({ type: "therapy" });
    expect(therapyOnly).toHaveLength(2);
    expect(therapyOnly.every((d) => d.type === "therapy")).toBe(true);

    const journalOnly = listCorpus({ type: "journal" });
    expect(journalOnly).toHaveLength(2);
    expect(journalOnly.every((d) => d.type === "journal")).toBe(true);
  });

  it("imported documents are readable via the document view route", async () => {
    const { importVault } = await import("@/import/vault");
    const { GET } = await import("@/app/api/documents/[id]/route");
    const { listRecentDocuments } = await import("@/db/documents");

    await importVault(vaultDir);

    const recent = listRecentDocuments(50);
    expect(recent).toHaveLength(4);

    const doc = recent[0];
    const res = await GET(new Request(`http://localhost/api/documents/${doc.id}`), {
      params: Promise.resolve({ id: String(doc.id) }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(doc.id);
  });
});
