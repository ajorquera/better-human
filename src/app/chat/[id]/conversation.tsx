"use client";

import { useRef, useState } from "react";

interface Turn {
  role: "user" | "assistant";
  content: string;
}

/**
 * The live conversation view: renders the transcript and streams the Companion's
 * reply token-by-token by reading the SSE body of POST /api/chats/[id]/messages.
 * Each `token` event appends to the in-progress assistant turn; the final `done`
 * event marks it complete (it is already persisted server-side).
 */
export function Conversation({
  chatId,
  initialMessages,
}: {
  chatId: number;
  initialMessages: Turn[];
}) {
  const [turns, setTurns] = useState<Turn[]>(initialMessages);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  async function send() {
    const content = input.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    setInput("");
    // Optimistically show the user's turn plus an empty assistant turn to fill in.
    setTurns((t) => [...t, { role: "user", content }, { role: "assistant", content: "" }]);

    try {
      const res = await fetch(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (!res.ok || !res.body) throw new Error("request failed");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE events are separated by a blank line.
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const event = JSON.parse(line.slice("data:".length).trim());
          if (event.type === "token") {
            setTurns((t) => {
              const next = [...t];
              next[next.length - 1] = {
                role: "assistant",
                content: next[next.length - 1].content + event.text,
              };
              return next;
            });
            bottom.current?.scrollIntoView({ behavior: "smooth" });
          } else if (event.type === "error") {
            setError("The Companion failed to respond.");
          }
        }
      }
    } catch {
      setError("The Companion failed to respond.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="conversation">
      <ol className="messages">
        {turns.map((turn, i) => (
          <li key={i} className={`message ${turn.role}`}>
            <span className="role">{turn.role === "user" ? "You" : "Companion"}</span>
            <div className="bubble">{turn.content || (busy ? "…" : "")}</div>
          </li>
        ))}
        <div ref={bottom} />
      </ol>

      {error && <p className="claim-error">{error}</p>}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Talk to the Companion…"
          rows={3}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="submit" disabled={busy || input.trim().length === 0}>
          {busy ? "…" : "Send"}
        </button>
      </form>
    </div>
  );
}
