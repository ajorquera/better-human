import { z } from "zod";
import {
  appendChatMessage,
  getChat,
  getChatMessages,
  renameChat,
} from "@/db/chats";
import { runCompanion } from "@/companion/companion";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const messageSchema = z.object({
  content: z.string().trim().min(1, "message content is required"),
});

/** Derive a chat-list title from the Owner's first message. */
function titleFromMessage(content: string): string {
  const oneLine = content.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 60)}…` : oneLine;
}

/** Encode one SSE event with the standard `data: <json>\n\n` framing. */
function sse(event: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

/**
 * POST /api/chats/[id]/messages — send a message to the Companion and stream its
 * reply token-by-token over SSE. Persists the Owner's message, runs the
 * server-side agentic loop (which may call `search_corpus`/`read_document`
 * against the real Corpus), streams each text delta as a `token` event, then
 * persists the assistant turn and emits a final `done` event with the saved
 * message. Chat transcripts are NOT distilled — sending a message never triggers
 * distillation.
 */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId) || chatId <= 0) {
    return Response.json({ error: "invalid chat id" }, { status: 400 });
  }

  const chat = getChat(chatId);
  if (!chat) {
    return Response.json({ error: "chat not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = messageSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid message", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  // Persist the Owner's message; name the chat from it if this is the first turn.
  const priorCount = getChatMessages(chatId).length;
  appendChatMessage(chatId, "user", parsed.data.content);
  if (priorCount === 0) renameChat(chatId, titleFromMessage(parsed.data.content));

  // The full transcript (including the just-saved user message) drives the loop.
  const history = getChatMessages(chatId);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const answer = await runCompanion(history, (delta) => {
          controller.enqueue(sse({ type: "token", text: delta }));
        });
        const saved = appendChatMessage(chatId, "assistant", answer);
        controller.enqueue(sse({ type: "done", message: saved }));
      } catch (err) {
        console.error(`companion failed for chat ${chatId}:`, err);
        controller.enqueue(sse({ type: "error", error: "the Companion failed to respond" }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
