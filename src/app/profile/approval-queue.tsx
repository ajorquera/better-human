"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClaimWithCitations } from "@/db/profile";

// The approval queue: proposed Pattern Claims awaiting the Owner's sign-off. Each
// row can be approved, rejected, or edited-then-approved via PATCH /api/claims/[id].
// After a decision the server data is re-fetched so the claim leaves the queue and
// (if approved) joins its Domain tab above.
export function ApprovalQueue({ pending }: { pending: ClaimWithCitations[] }) {
  if (pending.length === 0) {
    return (
      <p className="doc-meta">
        No Pattern Claims awaiting review. New high-stakes claims from distillation
        will appear here.
      </p>
    );
  }

  return (
    <ul className="claims queue">
      {pending.map((claim) => (
        <PendingClaim key={claim.id} claim={claim} />
      ))}
    </ul>
  );
}

function PendingClaim({ claim }: { claim: ClaimWithCitations }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(claim.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(body: { action: "approve" | "reject"; text?: string }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/claims/${claim.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        // Refresh the server component so the queue and Domain tabs reflect the
        // change. Leave `busy` set: this row is about to leave the queue.
        router.refresh();
        return;
      }
    } catch {
      // Fall through to the shared error handling below.
    }
    setError("Could not save that decision. Try again.");
    setBusy(false);
  }

  return (
    <li>
      <p className="claim-domain">{claim.domain}</p>
      {editing ? (
        <textarea
          className="claim-edit"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          disabled={busy}
        />
      ) : (
        <p className="claim-text">{claim.text}</p>
      )}

      <ul className="citations">
        {claim.citations.map((cite) => (
          <li key={cite.id}>
            <blockquote>“{cite.excerpt}”</blockquote>
            <a href={`/documents/${cite.documentId}`}>Source document</a>
          </li>
        ))}
      </ul>

      <div className="claim-actions">
        {editing ? (
          <>
            <button
              disabled={busy || text.trim().length === 0}
              onClick={() => decide({ action: "approve", text })}
            >
              Save &amp; approve
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setText(claim.text);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button disabled={busy} onClick={() => decide({ action: "approve" })}>
              Approve
            </button>
            <button disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button disabled={busy} onClick={() => decide({ action: "reject" })}>
              Reject
            </button>
          </>
        )}
      </div>
      {error && <p className="claim-error">{error}</p>}
    </li>
  );
}
