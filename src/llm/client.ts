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

export interface LLMClient {
  /** Run a single-turn completion and return the model's text output. */
  complete(params: LLMCompleteParams): Promise<string>;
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
