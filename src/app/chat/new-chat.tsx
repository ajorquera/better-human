"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Start a new Companion conversation, then navigate into it. The chat is titled
// from its first message, so it enters the list untitled until then.
export function NewChatButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    try {
      const res = await fetch("/api/chats", { method: "POST" });
      if (res.ok) {
        const chat = await res.json();
        router.push(`/chat/${chat.id}`);
        return;
      }
    } catch {
      // fall through
    }
    setBusy(false);
  }

  return (
    <button className="new-chat" disabled={busy} onClick={start}>
      + New chat
    </button>
  );
}
