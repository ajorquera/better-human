import Link from "next/link";
import { listChats } from "@/db/chats";
import { NewChatButton } from "./new-chat";

// The Chat list: past Companion conversations, newest first, plus a button to
// start a new one. Reopening a Chat shows its persisted transcript.
export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export default function ChatListPage() {
  const chats = listChats();

  return (
    <>
      <h1>Companion</h1>
      <nav className="home-nav">
        <Link href="/">← Home</Link>
      </nav>

      <NewChatButton />

      <h2>Past chats</h2>
      {chats.length === 0 ? (
        <p className="doc-meta">No chats yet. Start a conversation with the Companion.</p>
      ) : (
        <ul className="chat-list">
          {chats.map((chat) => (
            <li key={chat.id}>
              <Link href={`/chat/${chat.id}`}>{chat.title}</Link>
              <span className="doc-meta">{formatDate(chat.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
