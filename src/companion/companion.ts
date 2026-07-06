import { getDocument, listDocuments } from "@/db/documents";
import { getEngagementRules } from "@/db/engagement";
import { listApprovedProfile } from "@/db/profile";
import {
  getLLMClient,
  type LLMContentBlock,
  type LLMMessage,
  type LLMTool,
} from "@/llm/client";
import type { ChatMessage } from "@/db/schema";

/**
 * The Companion persona — one consistent voice across every Chat: direct,
 * honest, CBT-aligned, no sugar-coating. This is the fixed part of the system
 * prompt; the engagement rules and the Owner's Profile are appended below it.
 */
const PERSONA = [
  "You are the Companion in Better Human, the Owner's single, consistent AI presence.",
  "Speak in one voice: direct, honest, and CBT-aligned. No sugar-coating, no hedging,",
  "no generic-chatbot cheerfulness. You are a continuation of one ongoing relationship,",
  "not a fresh assistant each time.",
  "",
  "You already know the Owner through the Profile below. When the Profile is not enough,",
  "use the search_corpus tool to recall specifics from any past Journal Entry or therapy",
  "note, and read_document to read a hit in full. When you draw on a document, cite it by",
  "its title and date so the Owner can check your claim against their own writing.",
].join("\n");

/**
 * Build the Companion's system prompt: the fixed persona, the vault's engagement
 * rules, and the full approved Profile grouped by Domain. Only `approved` claims
 * are read (via `listApprovedProfile`), so rejected and still-proposed claims
 * never enter the Companion's context.
 */
export function buildSystemPrompt(): string {
  const rules = getEngagementRules();
  const profile = listApprovedProfile();

  const profileBlock = profile
    .map((group) => {
      const body =
        group.claims.length === 0
          ? "- (nothing recorded yet)"
          : group.claims.map((c) => `- ${c.text}`).join("\n");
      return `### ${group.domain}\n${body}`;
    })
    .join("\n\n");

  const sections = [PERSONA];
  if (rules.trim()) {
    sections.push(["## Engagement rules", rules].join("\n"));
  }
  sections.push(["## The Owner's Profile (approved claims by Domain)", profileBlock].join("\n"));
  return sections.join("\n\n");
}

/** The tools the Companion may call during its agentic loop. */
export const COMPANION_TOOLS: LLMTool[] = [
  {
    name: "search_corpus",
    description:
      "Full-text search the Owner's Corpus (all Journal Entries and therapy notes). " +
      "Returns the top matching documents with a snippet, title, type, date, and id. " +
      "Use this to recall specifics the Profile does not cover.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search query." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_document",
    description:
      "Read the full text of one Source Document by its id (as returned by search_corpus). " +
      "Use this when a search snippet is not enough context.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number", description: "The document id." },
      },
      required: ["id"],
    },
  },
];

/** Cap the number of model turns so a misbehaving tool loop can't run forever. */
const MAX_TURNS = 8;

/** Build a short snippet of a document's body for search results. */
function snippet(content: string, max = 280): string {
  const collapsed = content.replace(/\s+/g, " ").trim();
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed;
}

/**
 * Execute a Companion tool call against the real Corpus and return the result as
 * a JSON string to feed back to the model. `search_corpus` runs real FTS5;
 * `read_document` returns the full Source Document text.
 */
export function executeTool(name: string, input: unknown): string {
  const args = (input ?? {}) as Record<string, unknown>;

  if (name === "search_corpus") {
    const query = typeof args.query === "string" ? args.query : "";
    const hits = listDocuments({ query, limit: 5 }).map((d) => ({
      id: d.id,
      title: d.title,
      type: d.type,
      authoredAt: d.authoredAt,
      snippet: snippet(d.content),
    }));
    return JSON.stringify({ results: hits });
  }

  if (name === "read_document") {
    const id = Number(args.id);
    const doc = Number.isFinite(id) ? getDocument(id) : undefined;
    if (!doc) return JSON.stringify({ error: `no document with id ${args.id}` });
    return JSON.stringify({
      id: doc.id,
      title: doc.title,
      type: doc.type,
      authoredAt: doc.authoredAt,
      content: doc.content,
    });
  }

  return JSON.stringify({ error: `unknown tool ${name}` });
}

/**
 * Run the Companion's agentic loop over a Chat's transcript, streaming the visible
 * answer token-by-token through `onToken`. Drives Anthropic tool use: each turn
 * that requests tools has them executed against the real Corpus and their results
 * fed back, until the model returns a plain answer (or the turn cap is hit).
 * Returns the full streamed text, which the caller persists as the assistant turn.
 */
export async function runCompanion(
  history: ChatMessage[],
  onToken: (delta: string) => void,
): Promise<string> {
  const system = buildSystemPrompt();
  const client = getLLMClient();
  if (!client.streamTurn) {
    throw new Error("the active LLM client does not support streaming tool use");
  }

  const messages: LLMMessage[] = history.map((m) => ({
    role: m.role,
    content: [{ type: "text", text: m.content }],
  }));

  // Accumulate every streamed delta so what we persist is exactly what the Owner
  // saw stream by.
  let answer = "";
  const emit = (delta: string) => {
    answer += delta;
    onToken(delta);
  };

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const result = await client.streamTurn!({ system, messages, tools: COMPANION_TOOLS }, emit);

    const assistantContent: LLMContentBlock[] = [];
    if (result.text) assistantContent.push({ type: "text", text: result.text });
    for (const tu of result.toolUses) {
      assistantContent.push({ type: "tool_use", id: tu.id, name: tu.name, input: tu.input });
    }
    messages.push({ role: "assistant", content: assistantContent });

    if (result.toolUses.length === 0) break;

    const toolResults: LLMContentBlock[] = result.toolUses.map((tu) => ({
      type: "tool_result",
      tool_use_id: tu.id,
      content: executeTool(tu.name, tu.input),
    }));
    messages.push({ role: "user", content: toolResults });
  }

  return answer;
}
