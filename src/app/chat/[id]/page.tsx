import Link from "next/link";
import { notFound } from "next/navigation";
import { getChat, getChatMessages } from "@/db/chats";
import { Conversation } from "./conversation";

// A single Chat: its persisted transcript, plus the live streaming composer. The
// transcript is loaded server-side so reopening a Chat shows its past messages.
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ChatPage({ params }: PageProps) {
  const { id } = await params;
  const chatId = Number(id);
  if (!Number.isInteger(chatId) || chatId <= 0) notFound();

  const chat = getChat(chatId);
  if (!chat) notFound();

  const messages = getChatMessages(chatId);

  return (
    <>
      <nav className="home-nav">
        <Link href="/chat">← All chats</Link>
      </nav>
      <h1>{chat.title}</h1>
      <Conversation
        chatId={chatId}
        initialMessages={messages.map((m) => ({ role: m.role, content: m.content }))}
      />
    </>
  );
}
