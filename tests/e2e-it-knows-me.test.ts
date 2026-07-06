import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantTurn, LLMClient, LLMStreamParams } from "@/llm/client";

// Parent-PRD end-to-end test (issue #1): the whole v1 "It knows me" loop stitched
// together across every real seam — vault import, journal capture + distillation,
// Pattern Claim approval, and Companion Chat — on one real temp SQLite DB (real
// migrations + FTS5 triggers). Only the Anthropic client is faked, and it is
// swapped per phase through its single injection point. No child test exercises
// all four seams as one continuous flow; this asserts the PRD's central promise:
// after import + a new entry + an approval, the Companion demonstrably knows the
// Owner from the seeded + distilled + approved Profile and can search the Corpus.

let tmpDir: string;
let vaultDir: string;

function write(rel: string, content: string): void {
  const abs = join(vaultDir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

/**
 * A fixture vault: one dated journal document (the only place a specific memory
 * lives, so the Companion must search for it), one Domain profile file the
 * importer seeds into an approved Pattern Claim, and an index.md of engagement
 * rules that must reach the Companion's system prompt as configuration.
 */
function buildFixtureVault(): void {
  write(
    "journal/2023-11-04-rothko.md",
    "# Rothko chapel\n\nI visited the Rothko chapel and felt a rare, complete stillness.",
  );
  write(
    "profile/psychology.md",
    "# Psychology\n\n## Patterns\n- Struggles with chronic avoidance (see 2023-11-04).",
  );
  write(
    "index.md",
    "# Engagement rules\n\nChallenge my avoidance head-on. Be direct and CBT-aligned.",
  );
}

/**
 * Seeding fake: the importer runs one `complete` pass per Domain profile file.
 * Only Psychology has a file here; it yields a single approved Pattern Claim.
 */
function seedingClient(): LLMClient {
  return {
    async complete({ prompt }) {
      if (prompt.includes("Domain: Psychology")) {
        return JSON.stringify({
          claims: [
            {
              tier: "pattern",
              text: "Struggles with chronic avoidance.",
              evidence: ["Avoidance surfaced again (2023-11-04)."],
            },
          ],
        });
      }
      return JSON.stringify({ claims: [] });
    },
  };
}

/**
 * Distillation fake: turns the new Journal Entry into one immediate `auto` claim
 * and one `proposed` Pattern Claim, each cited by a verbatim excerpt so the
 * grounding filter keeps them.
 */
function distillationClient(): LLMClient {
  return {
    async complete() {
      return JSON.stringify({
        claims: [
          {
            domain: "Work",
            tier: "auto",
            text: "Signed up for a public speaking course.",
            citations: [{ excerpt: "signed up for the public speaking course" }],
          },
          {
            domain: "Growth",
            tier: "pattern",
            text: "Pushes through avoidance despite catastrophizing.",
            citations: [{ excerpt: "I keep imagining the worst" }],
          },
        ],
      });
    },
  };
}

/** The recorded input to each streamTurn call, so the test can inspect the loop. */
interface RecordedCall {
  system: string;
  params: LLMStreamParams;
}

/**
 * Scripted Companion: replays `turns` (one per streamTurn), streaming each turn's
 * text character-by-character and recording the system prompt + tool feedback.
 */
function scriptedCompanion(turns: AssistantTurn[]): {
  client: LLMClient;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let i = 0;
  const client: LLMClient = {
    async complete() {
      return "{}";
    },
    async streamTurn(params, onText) {
      calls.push({ system: params.system, params });
      const turn = turns[Math.min(i, turns.length - 1)];
      i += 1;
      for (const ch of turn.text) onText(ch);
      return turn;
    },
  };
  return { client, calls };
}

/** Read an SSE Response body fully and return the decoded `data:` events. */
async function readSse(res: Response): Promise<Array<Record<string, unknown>>> {
  const text = await res.text();
  return text
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.startsWith("data:"))
    .map((chunk) => JSON.parse(chunk.slice("data:".length).trim()));
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-e2e-"));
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

describe('v1 "It knows me" — end to end', () => {
  it("imports the vault, distills a new entry, approves a Pattern Claim, then the Companion knows the Owner and searches the Corpus", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { getDb } = await import("@/db");
    const { importVault } = await import("@/import/vault");
    const { waitForDistillations } = await import("@/distill/distill");
    const { sourceDocuments, profileClaims } = await import("@/db/schema");

    // ---- Phase 1: one-time vault import ------------------------------------
    setLLMClient(seedingClient());
    const report = await importVault(vaultDir);
    expect(report.byType.journal).toBe(1);
    expect(report.claims).toBe(1); // the seeded Psychology Pattern Claim
    expect(report.byDomain.Psychology).toBe(1);

    const db = getDb();
    // The imported memory is in the Corpus; its id is what search will surface.
    const rothko = db
      .select()
      .from(sourceDocuments)
      .where(eq(sourceDocuments.sourcePath, "journal/2023-11-04-rothko.md"))
      .get()!;
    expect(rothko.type).toBe("journal");

    // The seeded claim is already approved — no re-review of curated knowledge.
    const seeded = db
      .select()
      .from(profileClaims)
      .where(eq(profileClaims.text, "Struggles with chronic avoidance."))
      .get()!;
    expect(seeded.status).toBe("approved");

    // ---- Phase 2: capture a new Journal Entry, which distills -------------
    setLLMClient(distillationClient());
    const { POST: postJournal } = await import("@/app/api/journal/route");
    const journalRes = await postJournal(
      new Request("http://localhost/api/journal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Signed up",
          content:
            "I finally signed up for the public speaking course. I keep imagining the worst, but I did it anyway.",
        }),
      }),
    );
    expect(journalRes.status).toBe(201);
    await waitForDistillations();

    // The auto claim applied immediately; the Pattern Claim waits as proposed.
    const auto = db
      .select()
      .from(profileClaims)
      .where(eq(profileClaims.text, "Signed up for a public speaking course."))
      .get()!;
    expect(auto.status).toBe("approved");

    const proposed = db
      .select()
      .from(profileClaims)
      .where(eq(profileClaims.text, "Pushes through avoidance despite catastrophizing."))
      .get()!;
    expect(proposed.status).toBe("proposed");

    // ---- Phase 3: approve the proposed Pattern Claim ----------------------
    const { PATCH: patchClaim } = await import("@/app/api/claims/[id]/route");
    const patchRes = await patchClaim(
      new Request(`http://localhost/api/claims/${proposed.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: String(proposed.id) }) },
    );
    expect(patchRes.status).toBe(200);

    // ---- Phase 4: Chat with the Companion --------------------------------
    // It searches the Corpus for the imported memory, reads the hit, and answers.
    const { client, calls } = scriptedCompanion([
      { text: "", toolUses: [{ id: "t1", name: "search_corpus", input: { query: "Rothko stillness" } }] },
      { text: "", toolUses: [{ id: "t2", name: "read_document", input: { id: rothko.id } }] },
      {
        text:
          "You found stillness at the Rothko chapel (Rothko chapel, 2023-11-04), and you're now " +
          "pushing through your avoidance by signing up for public speaking.",
        toolUses: [],
      },
    ]);
    setLLMClient(client);

    const { POST: postChat } = await import("@/app/api/chats/route");
    const chatRes = await postChat(new Request("http://localhost/api/chats", { method: "POST" }));
    const chatId = (await chatRes.json()).id as number;

    const { POST: postMessage } = await import("@/app/api/chats/[id]/messages/route");
    const streamRes = await postMessage(
      new Request(`http://localhost/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "Where did I find stillness, and how am I doing with avoidance?" }),
      }),
      { params: Promise.resolve({ id: String(chatId) }) },
    );
    expect(streamRes.status).toBe(200);
    const events = await readSse(streamRes);

    // The Companion's system prompt knows the Owner: the vault's engagement rules,
    // the seeded approved claim, AND the freshly-approved distilled Pattern Claim,
    // each under its Domain heading.
    const system = calls[0].system;
    expect(system).toContain("Challenge my avoidance head-on.");
    expect(system).toContain("### Psychology");
    expect(system).toContain("Struggles with chronic avoidance.");
    expect(system).toContain("### Growth");
    expect(system).toContain("Pushes through avoidance despite catastrophizing.");

    // search_corpus ran against real FTS5 over the *imported* Corpus: turn 2's
    // feedback carries the real hit, id and all.
    const searchFeedback = JSON.stringify(calls[1].params.messages);
    expect(searchFeedback).toContain("Rothko chapel");
    expect(searchFeedback).toContain(`"id":${rothko.id}`);

    // read_document ran: turn 3's feedback carries the full imported document body.
    const readFeedback = JSON.stringify(calls[2].params.messages);
    expect(readFeedback).toContain("felt a rare, complete stillness");

    // The answer streamed token-by-token and persisted as the assistant turn.
    const streamed = events
      .filter((e) => e.type === "token")
      .map((e) => e.text)
      .join("");
    expect(streamed).toContain("Rothko chapel");
    const done = events.find((e) => e.type === "done");
    expect((done!.message as { content: string }).content).toBe(streamed);
  });
});
