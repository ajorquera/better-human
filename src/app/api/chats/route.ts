import { z } from "zod";
import { createChat, listChats } from "@/db/chats";

const newChatSchema = z.object({
  title: z.string().trim().min(1).optional(),
});

/** GET /api/chats — the chat list, newest first, for revisiting past Chats. */
export async function GET(): Promise<Response> {
  return Response.json({ chats: listChats() }, { status: 200 });
}

/**
 * POST /api/chats — start a new Companion conversation. An optional `title` seeds
 * the chat-list label; otherwise it defaults until the first message renames it.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown = {};
  try {
    // A body is optional — an empty POST starts an untitled chat.
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = newChatSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid chat", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const chat = createChat(parsed.data.title);
  return Response.json(chat, { status: 201 });
}
