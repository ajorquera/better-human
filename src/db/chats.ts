import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "./index";
import {
  chatMessages,
  chats,
  type Chat,
  type ChatMessage,
  type ChatMessageRole,
} from "./schema";

/** Start a new Companion conversation. The title defaults until the first message. */
export function createChat(title = "New chat"): Chat {
  return getDb().insert(chats).values({ title }).returning().get();
}

/** Every Chat, newest first, for the chat-list view. */
export function listChats(): Chat[] {
  return getDb()
    .select()
    .from(chats)
    .orderBy(desc(chats.createdAt), desc(chats.id))
    .all();
}

/** Fetch a single Chat by id, or undefined if it does not exist. */
export function getChat(id: number): Chat | undefined {
  return getDb().select().from(chats).where(eq(chats.id, id)).get();
}

/** A Chat's transcript in order (oldest message first). */
export function getChatMessages(chatId: number): ChatMessage[] {
  return getDb()
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.chatId, chatId))
    .orderBy(asc(chatMessages.id))
    .all();
}

/** Append one turn to a Chat's transcript and return the persisted row. */
export function appendChatMessage(
  chatId: number,
  role: ChatMessageRole,
  content: string,
): ChatMessage {
  return getDb()
    .insert(chatMessages)
    .values({ chatId, role, content })
    .returning()
    .get();
}

/** Rename a Chat — used to derive its title from the Owner's first message. */
export function renameChat(id: number, title: string): void {
  getDb().update(chats).set({ title }).where(eq(chats.id, id)).run();
}
