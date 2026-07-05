"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Client-side quick-capture form. Posts to the journal route handler, then
// navigates to the new document's view page. Markdown is stored raw.
export function JournalEditor() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/journal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, content }),
      });
      if (!res.ok) {
        setError("Could not save entry. Title and content are both required.");
        return;
      }
      const doc = await res.json();
      router.push(`/documents/${doc.id}`);
    } catch {
      setError("Could not save entry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <label htmlFor="title">Title</label>
      <input
        id="title"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="What's on your mind?"
      />

      <label htmlFor="content">Entry (markdown)</label>
      <textarea
        id="content"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Write freely…"
      />

      {error && <p style={{ color: "#c0392b" }}>{error}</p>}

      <button type="submit" disabled={submitting}>
        {submitting ? "Saving…" : "Save entry"}
      </button>
    </form>
  );
}
