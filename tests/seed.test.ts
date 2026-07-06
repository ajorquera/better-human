import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The Profile-seeding slice of the vault importer is tested through its public
// seam: point importVault at a fixture vault (profile files + an index.md +
// dated documents) with the Anthropic client replaced by a scripted fake, then
// assert on the resulting DB state and the returned report. Everything
// downstream of the fake — claim writes, citations, engagement-rule storage —
// runs against a real temp SQLite DB with real migrations.

let tmpDir: string;
let vaultDir: string;

function write(rel: string, content: string): void {
  const abs = join(vaultDir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

/**
 * Build a fixture vault: two dated documents (so date-referencing evidence can
 * be matched to citations), two Domain profile files, and an index.md of
 * engagement rules.
 */
function buildFixtureVault(): void {
  write("journal/2024-03-15-deadline.md", "# Deadline\n\nToday I felt anxious about the deadline.");
  write("therapy/2021-06-01-first-session.md", "# First session\n\nStarted therapy today.");

  write(
    "profile/psychology.md",
    "# Psychology\n\n## Key Facts\n- Started therapy in 2021.\n\n## Patterns\n- Catastrophizes under work pressure (see 2024-03-15).",
  );
  write("profile/identity.md", "# Identity\n\n## Key Facts\n- Lives in Berlin.");

  write(
    "index.md",
    "# Engagement rules\n\nBe direct and honest. No sugar-coating. CBT-aligned.",
  );
}

/**
 * Scripted seeding fake: routes on the Domain named in the prompt and returns
 * claims tiered as the vault sections imply (Key Facts -> auto, Patterns ->
 * pattern), with evidence lines that reference dates where citations should form.
 */
function scriptedSeedClient() {
  return {
    async complete({ prompt }: { system: string; prompt: string }) {
      if (prompt.includes("Domain: Psychology")) {
        return JSON.stringify({
          claims: [
            { tier: "auto", text: "Started therapy in 2021.", evidence: ["Started therapy in 2021 (2021-06-01)."] },
            {
              tier: "pattern",
              text: "Catastrophizes under work pressure.",
              evidence: ["Anxious before the deadline on 2024-03-15."],
            },
          ],
        });
      }
      if (prompt.includes("Domain: Identity")) {
        return JSON.stringify({
          claims: [{ tier: "auto", text: "Lives in Berlin.", evidence: ["Moved to Berlin."] }],
        });
      }
      return JSON.stringify({ claims: [] });
    },
  };
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-seed-"));
  vaultDir = join(tmpDir, "vault");
  mkdirSync(vaultDir, { recursive: true });
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
  buildFixtureVault();
});

afterEach(async () => {
  const { setLLMClient } = await import("@/llm/client");
  setLLMClient(null);
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("vault profile seeding", () => {
  it("seeds discrete approved claims per Domain with the right tiers and date-matched citations", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { importVault } = await import("@/import/vault");
    const { getDb } = await import("@/db");
    const { profileClaims, claimCitations, sourceDocuments } = await import("@/db/schema");

    setLLMClient(scriptedSeedClient());
    const report = await importVault(vaultDir);

    const db = getDb();
    const claims = db.select().from(profileClaims).all();
    // Two Psychology claims + one Identity claim; index.md is NOT a claim.
    expect(claims).toHaveLength(3);

    // Every seeded claim is approved — the Owner already curated the vault.
    expect(claims.every((c) => c.status === "approved")).toBe(true);

    // Tiers follow the vault sections: Key Facts -> auto, Patterns -> pattern.
    const psych = claims.filter((c) => c.domain === "Psychology");
    expect(psych.map((c) => c.tier).sort()).toEqual(["auto", "pattern"]);
    const identity = claims.filter((c) => c.domain === "Identity");
    expect(identity).toHaveLength(1);
    expect(identity[0].tier).toBe("auto");

    // The claim whose evidence references 2024-03-15 cites that day's document.
    const deadlineDoc = db
      .select()
      .from(sourceDocuments)
      .where(eq(sourceDocuments.sourcePath, "journal/2024-03-15-deadline.md"))
      .get()!;
    const patternClaim = psych.find((c) => c.tier === "pattern")!;
    const patternCites = db
      .select()
      .from(claimCitations)
      .where(eq(claimCitations.claimId, patternClaim.id))
      .all();
    expect(patternCites).toHaveLength(1);
    expect(patternCites[0].documentId).toBe(deadlineDoc.id);

    // Report carries per-Domain claim counts.
    expect(report.claims).toBe(3);
    expect(report.byDomain.Psychology).toBe(2);
    expect(report.byDomain.Identity).toBe(1);
  });

  it("seeded claims appear on the Profile without entering the approval queue", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { importVault } = await import("@/import/vault");
    const { listApprovedProfile, countPendingApprovals } = await import("@/db/profile");

    setLLMClient(scriptedSeedClient());
    await importVault(vaultDir);

    expect(countPendingApprovals()).toBe(0);
    const profile = listApprovedProfile();
    const psych = profile.find((g) => g.domain === "Psychology")!;
    expect(psych.claims).toHaveLength(2);
  });

  it("stores index.md as engagement rules, not as claims", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { importVault } = await import("@/import/vault");
    const { getEngagementRules } = await import("@/db/engagement");

    setLLMClient(scriptedSeedClient());
    await importVault(vaultDir);

    const rules = getEngagementRules();
    expect(rules).toContain("Be direct and honest");
    expect(rules).toContain("CBT-aligned");
  });

  it("is idempotent — re-running duplicates no claims or engagement rules", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { importVault } = await import("@/import/vault");
    const { getDb } = await import("@/db");
    const { profileClaims, engagementRules } = await import("@/db/schema");

    setLLMClient(scriptedSeedClient());
    await importVault(vaultDir);
    const second = await importVault(vaultDir);

    expect(second.claims).toBe(0);
    expect(getDb().select().from(profileClaims).all()).toHaveLength(3);
    expect(getDb().select().from(engagementRules).all()).toHaveLength(1);
  });
});
