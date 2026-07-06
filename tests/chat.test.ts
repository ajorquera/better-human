import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantTurn, LLMClient, LLMStreamParams } from "@/llm/client";

// Integration tests for Companion Chat. Each drives the real chat route handlers
// against a real temp SQLite DB (real migrations + FTS5 triggers), with the
// Anthropic client replaced by a scripted fake at its single injection point.
// Everything downstream — the agentic loop, real FTS5 tool execution, transcript
// persistence, SSE streaming — runs for real.
let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "better-human-chat-"));
  process.env.DATABASE_PATH = join(tmpDir, "test.db");
});

afterEach(async () => {
  const { setLLMClient } = await import("@/llm/client");
  setLLMClient(null);
  delete process.env.DATABASE_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

/** The recorded input to each streamTurn call, so tests can inspect tool feedback. */
interface RecordedCall {
  system: string;
  params: LLMStreamParams;
}

/**
 * A scripted fake LLM client: it replays `turns` one per streamTurn call,
 * streaming each turn's text character-by-character (token-by-token) through the
 * callback, and records every call so tests can assert on the system prompt and
 * the tool_result feedback the loop supplied.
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

async function createChat(): Promise<number> {
  const { POST } = await import("@/app/api/chats/route");
  const res = await POST(new Request("http://localhost/api/chats", { method: "POST" }));
  expect(res.status).toBe(201);
  return (await res.json()).id as number;
}

async function postMessage(chatId: number, content: string): Promise<Response> {
  const { POST } = await import("@/app/api/chats/[id]/messages/route");
  return POST(
    new Request(`http://localhost/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content }),
    }),
    { params: Promise.resolve({ id: String(chatId) }) },
  );
}

describe("Companion Chat", () => {
  it("streams the reply token-by-token, runs search_corpus + read_document against real FTS5, and persists the transcript", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { createJournalEntry } = await import("@/db/documents");

    // Seed a Source Document only findable via search — a fact not in the Profile.
    const doc = createJournalEntry({
      title: "Kandinsky afternoon",
      content: "I spent the afternoon at the Kandinsky exhibit and felt unusually calm.",
      authoredAt: "2024-03-02T12:00:00.000Z",
    });

    // Scripted agentic loop: search, then read the hit, then answer with a citation.
    const { client, calls } = scriptedCompanion([
      { text: "", toolUses: [{ id: "t1", name: "search_corpus", input: { query: "Kandinsky" } }] },
      { text: "", toolUses: [{ id: "t2", name: "read_document", input: { id: doc.id } }] },
      {
        text: "You wrote about the Kandinsky exhibit (Kandinsky afternoon, 2024-03-02) and felt calm.",
        toolUses: [],
      },
    ]);
    setLLMClient(client);

    const chatId = await createChat();
    const res = await postMessage(chatId, "When did I feel calm?");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const events = await readSse(res);
    const tokens = events.filter((e) => e.type === "token");
    // Streamed character-by-character, so many token events, reconstructing the answer.
    expect(tokens.length).toBeGreaterThan(10);
    const streamed = tokens.map((e) => e.text).join("");
    expect(streamed).toContain("Kandinsky afternoon");

    // The final done event carries the persisted assistant message.
    const done = events.find((e) => e.type === "done");
    expect(done).toBeDefined();
    expect((done!.message as { content: string }).content).toBe(streamed);

    // search_corpus ran against real FTS5: turn 2's feedback contains the real hit.
    const searchFeedback = JSON.stringify(calls[1].params.messages);
    expect(searchFeedback).toContain("Kandinsky afternoon");
    expect(searchFeedback).toContain(`"id":${doc.id}`);

    // read_document ran: turn 3's feedback contains the full document body.
    const readFeedback = JSON.stringify(calls[2].params.messages);
    expect(readFeedback).toContain("felt unusually calm");

    // Transcript persisted and revisitable via the reopen route.
    const { GET } = await import("@/app/api/chats/[id]/route");
    const reopen = await GET(new Request(`http://localhost/api/chats/${chatId}`), {
      params: Promise.resolve({ id: String(chatId) }),
    });
    const { messages } = await reopen.json();
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: "user", content: "When did I feel calm?" });
    expect(messages[1]).toMatchObject({ role: "assistant", content: streamed });
  });

  it("system prompt contains persona, engagement rules, and approved claims by Domain — but never rejected claims", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { getDb } = await import("@/db");
    const { profileClaims, claimCitations, sourceDocuments } = await import("@/db/schema");
    const { saveEngagementRules } = await import("@/db/engagement");

    saveEngagementRules("index.md", "Always challenge my avoidance directly.");

    const db = getDb();
    const src = db
      .insert(sourceDocuments)
      .values({ type: "import", title: "seed", content: "seed", authoredAt: "2024-01-01" })
      .returning()
      .get();
    // One approved claim (must appear) and one rejected claim (must NOT appear).
    const approved = db
      .insert(profileClaims)
      .values({ domain: "Psychology", tier: "pattern", status: "approved", text: "Battles chronic avoidance." })
      .returning()
      .get();
    const rejected = db
      .insert(profileClaims)
      .values({ domain: "Health", tier: "pattern", status: "rejected", text: "SECRET-REJECTED-CLAIM." })
      .returning()
      .get();
    for (const c of [approved, rejected]) {
      db.insert(claimCitations).values({ claimId: c.id, documentId: src.id, excerpt: "x" }).run();
    }

    const { client, calls } = scriptedCompanion([{ text: "Understood.", toolUses: [] }]);
    setLLMClient(client);

    const chatId = await createChat();
    await readSse(await postMessage(chatId, "hi"));

    const system = calls[0].system;
    expect(system).toContain("CBT-aligned");
    expect(system).toContain("sugar-coating");
    expect(system).toContain("Always challenge my avoidance directly.");
    expect(system).toContain("### Psychology");
    expect(system).toContain("Battles chronic avoidance.");
    // The rejected claim never enters the Companion's context.
    expect(system).not.toContain("SECRET-REJECTED-CLAIM");
  });

  it("sending a chat message does not trigger distillation", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { getDb } = await import("@/db");
    const { profileClaims } = await import("@/db/schema");

    const { client } = scriptedCompanion([
      { text: "I hear that you feel anxious about the deadline.", toolUses: [] },
    ]);
    setLLMClient(client);

    const chatId = await createChat();
    // Content that would produce claims if distilled.
    await readSse(await postMessage(chatId, "I feel anxious about the deadline again."));

    // No Profile claims were created from the chat turn.
    expect(getDb().select().from(profileClaims).all()).toHaveLength(0);
  });

  it("lists past chats, newest first, titled from the first message", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { GET } = await import("@/app/api/chats/route");
    const { client } = scriptedCompanion([{ text: "ok", toolUses: [] }]);
    setLLMClient(client);

    const first = await createChat();
    await readSse(await postMessage(first, "Talking through my week"));
    const second = await createChat();
    await readSse(await postMessage(second, "A different topic entirely"));

    const { chats } = await (await GET()).json();
    expect(chats).toHaveLength(2);
    // Newest first.
    expect(chats[0].id).toBe(second);
    expect(chats[0].title).toBe("A different topic entirely");
    expect(chats[1].title).toBe("Talking through my week");
  });

  it("returns 404 when messaging a chat that does not exist", async () => {
    const { setLLMClient } = await import("@/llm/client");
    const { client } = scriptedCompanion([{ text: "ok", toolUses: [] }]);
    setLLMClient(client);
    const res = await postMessage(999, "hello");
    expect(res.status).toBe(404);
  });
});
