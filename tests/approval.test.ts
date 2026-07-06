import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Integration tests for the Pattern Claim approval queue. Proposed claims are
// seeded through the real distillation path (journal route + a scripted LLM),
// then approve/reject/edit are driven through the real claims route handler and
// asserted against what the profile route returns afterward. Real temp SQLite
// DB, real migrations + FTS5 triggers; only the Anthropic client is faked.
let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-approval-"));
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
  const res = await POST(
    new Request("http://localhost/api/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  expect(res.status).toBe(201);
  return res.json();
}

/** PATCH a claim (approve/reject/edit-then-approve) through the real route handler. */
async function patchClaim(id: number, body: unknown) {
  const { PATCH } = await import("@/app/api/claims/[id]/route");
  return PATCH(
    new Request(`http://localhost/api/claims/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
}

/** Read the profile route: approved Profile by Domain + the pending queue. */
async function getProfile() {
  const { GET } = await import("@/app/api/profile/route");
  const res = await GET();
  expect(res.status).toBe(200);
  return res.json() as Promise<{
    profile: Array<{ domain: string; claims: Array<{ id: number; text: string }> }>;
    pending: Array<{ id: number; domain: string; text: string; citations: Array<{ excerpt: string }> }>;
    pendingCount: number;
  }>;
}

// Seed exactly one proposed Pattern Claim (plus one immediate auto claim) via
// distillation, and return the proposed claim's id.
async function seedProposedClaim(): Promise<number> {
  const { setLLMClient } = await import("@/llm/client");
  const { waitForDistillations } = await import("@/distill/distill");
  setLLMClient({
    async complete() {
      return JSON.stringify({
        claims: [
          {
            domain: "Work",
            tier: "auto",
            text: "Shipped a release today.",
            citations: [{ excerpt: "shipped the release" }],
          },
          {
            domain: "Psychology",
            tier: "pattern",
            text: "Tends to catastrophize under work pressure.",
            citations: [{ excerpt: "imagining the worst" }],
          },
        ],
      });
    },
  });
  await postJournal({
    title: "Deadline",
    content: "I shipped the release but kept imagining the worst.",
  });
  await waitForDistillations();

  const { pending } = await getProfile();
  expect(pending).toHaveLength(1);
  return pending[0].id;
}

describe("pattern claim approval queue", () => {
  it("lists every proposed Pattern Claim with its citations", async () => {
    const id = await seedProposedClaim();
    const { pending, pendingCount } = await getProfile();

    expect(pendingCount).toBe(1);
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(id);
    expect(pending[0].domain).toBe("Psychology");
    expect(pending[0].text).toContain("catastrophize");
    expect(pending[0].citations.map((c) => c.excerpt)).toEqual(["imagining the worst"]);
  });

  it("approve moves a claim to approved and it appears in its Domain tab", async () => {
    const id = await seedProposedClaim();

    const res = await patchClaim(id, { action: "approve" });
    expect(res.status).toBe(200);

    const { profile, pending, pendingCount } = await getProfile();
    expect(pending).toHaveLength(0);
    expect(pendingCount).toBe(0);

    const psychology = profile.find((g) => g.domain === "Psychology");
    expect(psychology?.claims.map((c) => c.id)).toContain(id);
    expect(psychology?.claims[0].text).toContain("catastrophize");
  });

  it("reject moves a claim to rejected and it never appears in any Profile read", async () => {
    const id = await seedProposedClaim();

    const res = await patchClaim(id, { action: "reject" });
    expect(res.status).toBe(200);

    const { profile, pending, pendingCount } = await getProfile();
    expect(pending).toHaveLength(0);
    expect(pendingCount).toBe(0);

    // Not in the pending queue and not in any Domain tab.
    const allApproved = profile.flatMap((g) => g.claims.map((c) => c.id));
    expect(allApproved).not.toContain(id);
  });

  it("edit-then-approve persists the edited text as the approved claim", async () => {
    const id = await seedProposedClaim();

    const edited = "Catastrophizes under pressure, but is learning to name it.";
    const res = await patchClaim(id, { action: "approve", text: edited });
    expect(res.status).toBe(200);

    const { profile } = await getProfile();
    const psychology = profile.find((g) => g.domain === "Psychology");
    const claim = psychology?.claims.find((c) => c.id === id);
    expect(claim?.text).toBe(edited);
  });

  it("home pending-approval count matches the number of proposed claims", async () => {
    await seedProposedClaim();
    const { countPendingApprovals } = await import("@/db/profile");
    expect(countPendingApprovals()).toBe(1);

    const { pending } = await getProfile();
    await patchClaim(pending[0].id, { action: "reject" });
    expect(countPendingApprovals()).toBe(0);
  });

  it("rejects a decision on a non-proposed or missing claim with 404", async () => {
    const id = await seedProposedClaim();
    // First approval succeeds; a second decision finds no proposed claim.
    expect((await patchClaim(id, { action: "approve" })).status).toBe(200);
    expect((await patchClaim(id, { action: "reject" })).status).toBe(404);
    expect((await patchClaim(99999, { action: "approve" })).status).toBe(404);
  });

  it("rejects an invalid claim id or body with 400", async () => {
    expect((await patchClaim(-1, { action: "approve" })).status).toBe(400);
    const id = await seedProposedClaim();
    expect((await patchClaim(id, { action: "bogus" })).status).toBe(400);
  });
});
