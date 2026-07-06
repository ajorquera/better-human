import { getChat, getChatMessages } from "@/db/chats";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/chats/[id] — reopen a Chat: its metadata plus the full persisted
 * transcript in order, so the Owner can revisit an earlier conversation.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return Response.json({ error: "invalid chat id" }, { status: 400 });
  }

  const chat = getChat(numericId);
  if (!chat) {
    return Response.json({ error: "chat not found" }, { status: 404 });
  }

  return Response.json({ chat, messages: getChatMessages(numericId) }, { status: 200 });
}
