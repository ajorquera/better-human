import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

// Integration tests for the distillation pipeline. Each drives the real journal
// route against a real temp SQLite DB (real migrations + FTS5 triggers), with
// the Anthropic client replaced by a scripted fake at its single injection
// point. Everything downstream of the fake — claim writes, citations — runs real.
let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-distill-"));
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
});

afterEach(async () => {
  const { setLLMClient } = await import("@/llm/client");
  setLLMClient(null);
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

/** POST a Journal Entry through the real route handler. */
async function postJournal(body: unknown) {
  const { POST } = await import("@/app/api/journal/route");
  return POST(
    new Request("http://localhost/api/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("distillation pipeline", () => {
  it("distills a saved entry into an approved auto claim and a proposed pattern claim, each with a citation", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { waitForDistillations } = await import("@/distill/distill");
    const { getDb } = await import("@/db");
    const { profileClaims, claimCitations } = await import("@/db/schema");

    // Scripted fake: returns two claims — one auto, one pattern — each cited.
    setLLMClient({
      async complete() {
        return JSON.stringify({
          claims: [
            {
              domain: "Work",
              tier: "auto",
              text: "Has a looming project deadline.",
              citations: [{ excerpt: "anxious about the deadline" }],
            },
            {
              domain: "Psychology",
              tier: "pattern",
              text: "Tends to catastrophize under work pressure.",
              citations: [{ excerpt: "I keep imagining the worst" }],
            },
          ],
        });
      },
    });

    const res = await postJournal({
      title: "Deadline",
      content: "Today I felt anxious about the deadline. I keep imagining the worst.",
    });
    expect(res.status).toBe(201);
    const created = await res.json();

    await waitForDistillations();

    const db = getDb();
    const claims = db.select().from(profileClaims).all();
    expect(claims).toHaveLength(2);

    const auto = claims.find((c) => c.tier === "auto");
    const pattern = claims.find((c) => c.tier === "pattern");
    expect(auto?.status).toBe("approved");
    expect(auto?.domain).toBe("Work");
    expect(pattern?.status).toBe("proposed");
    expect(pattern?.domain).toBe("Psychology");

    // Every claim has ≥1 citation pointing at the real Source Document.
    for (const claim of claims) {
      const cites = db
        .select()
        .from(claimCitations)
        .where(eq(claimCitations.claimId, claim.id))
        .all();
      expect(cites.length).toBeGreaterThanOrEqual(1);
      expect(cites[0].documentId).toBe(created.id);
      expect(cites[0].excerpt.length).toBeGreaterThan(0);
    }
  });

  it("does not wait on the LLM: the save responds before the model resolves", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { waitForDistillations } = await import("@/distill/distill");

    // A deferred fake we resolve manually, to prove the save doesn't block on it.
    let resolveLLM: () => void = () => {};
    const llmDone = new Promise<void>((r) => (resolveLLM = r));
    let llmResolved = false;

    setLLMClient({
      async complete() {
        await llmDone;
        llmResolved = true;
        return JSON.stringify({ claims: [] });
      },
    });

    const res = await postJournal({ title: "Quick", content: "A fast note." });
    expect(res.status).toBe(201);
    // The save returned while the LLM is still pending.
    expect(llmResolved).toBe(false);

    resolveLLM();
    await waitForDistillations();
    expect(llmResolved).toBe(true);
  });

  it("drops citations whose excerpt is not verbatim in the entry, and skips claims left uncited", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { waitForDistillations } = await import("@/distill/distill");
    const { getDb } = await import("@/db");
    const { profileClaims, claimCitations } = await import("@/db/schema");

    // The fake invents excerpts the Owner never wrote. Traceability must reject
    // them: a claim keeps only its real citations, and a claim with none survives
    // nowhere in the Profile.
    setLLMClient({
      async complete() {
        return JSON.stringify({
          claims: [
            {
              domain: "Work",
              tier: "auto",
              // One real excerpt, one fabricated — only the real one may persist.
              text: "Ships work under pressure.",
              citations: [
                { excerpt: "shipped the release" },
                { excerpt: "this excerpt was never written" },
              ],
            },
            {
              domain: "Psychology",
              tier: "pattern",
              // Entirely fabricated citation — the whole claim must be skipped.
              text: "Fabricated trait with no basis in the entry.",
              citations: [{ excerpt: "a line the owner never typed" }],
            },
          ],
        });
      },
    });

    const res = await postJournal({
      title: "Release day",
      content: "Long day but I shipped the release. Relieved it's out.",
    });
    expect(res.status).toBe(201);
    const created = await res.json();
    await waitForDistillations();

    const db = getDb();
    const claims = db.select().from(profileClaims).all();
    // Only the claim with a real citation survives; the fully-fabricated one is gone.
    expect(claims).toHaveLength(1);
    expect(claims[0].domain).toBe("Work");

    const cites = db
      .select()
      .from(claimCitations)
      .where(eq(claimCitations.claimId, claims[0].id))
      .all();
    // The fabricated excerpt was dropped; only the verbatim one remains.
    expect(cites).toHaveLength(1);
    expect(cites[0].excerpt).toBe("shipped the release");
    expect(cites[0].documentId).toBe(created.id);
  });

  it("only approved claims surface on the Profile, grouped into all six Domains with citations", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { waitForDistillations } = await import("@/distill/distill");
    const { listApprovedProfile } = await import("@/db/profile");

    setLLMClient({
      async complete() {
        return JSON.stringify({
          claims: [
            {
              domain: "Health",
              tier: "auto",
              text: "Started running in the mornings.",
              citations: [{ excerpt: "went for a morning run" }],
            },
            {
              domain: "Relationships",
              tier: "pattern",
              text: "Withdraws from friends when stressed.",
              citations: [{ excerpt: "cancelled on everyone again" }],
            },
          ],
        });
      },
    });

    const res = await postJournal({
      title: "Sunday",
      content: "I went for a morning run. Then I cancelled on everyone again.",
    });
    expect(res.status).toBe(201);
    await waitForDistillations();

    const profile = await import("@/db/profile").then(() => listApprovedProfile());

    // All six Domains present, in canonical order.
    expect(profile.map((g) => g.domain)).toEqual([
      "Identity",
      "Psychology",
      "Relationships",
      "Health",
      "Work",
      "Growth",
    ]);

    const health = profile.find((g) => g.domain === "Health");
    expect(health?.claims).toHaveLength(1);
    expect(health?.claims[0].text).toContain("running");
    expect(health?.claims[0].citations[0].excerpt).toBe("went for a morning run");

    // The proposed pattern claim is NOT on the read-only Profile.
    const relationships = profile.find((g) => g.domain === "Relationships");
    expect(relationships?.claims).toHaveLength(0);
  });
});
