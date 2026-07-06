import Anthropic from "@anthropic-ai/sdk";

/**
 * The single injected LLM boundary for the whole platform. Everything that needs
 * the model — distillation now, the Companion later — goes through an `LLMClient`
 * obtained from `getLLMClient()`. Production wires the real Anthropic-backed
 * client; tests call `setLLMClient()` with a scripted fake. Everything downstream
 * of this seam (claim writes, citations) runs for real.
 */
export interface LLMCompleteParams {
  /** System prompt: the model's role and output contract. */
  system: string;
  /** User prompt: the concrete task and its inputs. */
  prompt: string;
}

/** A tool the Companion may call, in Anthropic's tool-definition shape. */
export interface LLMTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** One content block of a conversation turn — text, a tool call, or its result. */
export type LLMContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string };

/** A single conversation turn fed to the model. */
export interface LLMMessage {
  role: "user" | "assistant";
  content: LLMContentBlock[];
}

export interface LLMStreamParams {
  /** System prompt: Companion persona + engagement rules + approved Profile. */
  system: string;
  /** The running transcript, including prior tool calls and their results. */
  messages: LLMMessage[];
  /** Tools the model may call to search or read the Corpus. */
  tools: LLMTool[];
}

/** The completed assistant turn: its text plus any tool calls it wants to make. */
export interface AssistantTurn {
  text: string;
  toolUses: Array<{ id: string; name: string; input: unknown }>;
}

export interface LLMClient {
  /** Run a single-turn completion and return the model's text output. */
  complete(params: LLMCompleteParams): Promise<string>;
  /**
   * Stream one assistant turn, invoking `onText` with each text delta as it
   * arrives (token-by-token), and resolving with the completed turn once done.
   * The caller drives the agentic loop: if the turn contains tool calls, it
   * executes them, appends the results, and calls `streamTurn` again. Optional so
   * that fakes exercising only the single-turn `complete` seam (distillation,
   * seeding) need not implement it; the Companion requires it.
   */
  streamTurn?(params: LLMStreamParams, onText: (delta: string) => void): Promise<AssistantTurn>;
}

/** Default model id, used when `ANTHROPIC_MODEL` is not set; the PRD's default. */
const DEFAULT_MODEL = "claude-sonnet-5";

/**
 * The real Anthropic-backed client. Model is configurable via `ANTHROPIC_MODEL`
 * so it can be upgraded without code changes; the API key is read by the SDK
 * from `ANTHROPIC_API_KEY`.
 */
export function createAnthropicClient(): LLMClient {
  const anthropic = new Anthropic();
  const model = process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL;
  return {
    async complete({ system, prompt }) {
      const res = await anthropic.messages.create({
        model,
        max_tokens: 2048,
        system,
        messages: [{ role: "user", content: prompt }],
      });
      return res.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
    },
    async streamTurn({ system, messages, tools }, onText) {
      const stream = anthropic.messages.stream({
        model,
        max_tokens: 2048,
        system,
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.input_schema as Anthropic.Tool.InputSchema,
        })),
        messages: messages as Anthropic.MessageParam[],
      });
      // Forward each text delta to the caller for token-by-token streaming.
      stream.on("text", (delta) => onText(delta));
      const final = await stream.finalMessage();

      const text = final.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
      const toolUses = final.content
        .filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use")
        .map((block) => ({ id: block.id, name: block.name, input: block.input }));
      return { text, toolUses };
    },
  };
}

// The injection point: a test-settable override plus a lazily-created real client.
let override: LLMClient | null = null;
let defaultClient: LLMClient | null = null;

/** Replace the LLM client (tests) or clear the override by passing `null`. */
export function setLLMClient(client: LLMClient | null): void {
  override = client;
}

/** The active LLM client: the test override if set, else the real Anthropic one. */
export function getLLMClient(): LLMClient {
  if (override) return override;
  defaultClient ??= createAnthropicClient();
  return defaultClient;
}
