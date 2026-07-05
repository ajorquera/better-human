import Link from "next/link";
import { listRecentDocuments } from "@/db/documents";
import { countPendingApprovals } from "@/db/profile";
import { JournalEditor } from "./journal/new/editor";

// Home: entry point into the daily loop (write, review, approve). Shows an
// inline quick-capture box, recent documents, and a pending-approval count.
export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

export default function HomePage() {
  const recent = listRecentDocuments(10);
  const pending = countPendingApprovals();

  return (
    <>
      <h1>Better Human</h1>
      <nav className="home-nav">
        <Link href="/corpus">📚 Browse the Corpus</Link>
        {/* The approval queue slice lands later; the count reads 0 until then. */}
        <span className="pending">Pending approvals: {pending}</span>
      </nav>

      <h2>Quick capture</h2>
      <JournalEditor />

      <h2>Recent documents</h2>
      {recent.length === 0 ? (
        <p className="doc-meta">No documents yet. Capture your first Journal Entry.</p>
      ) : (
        <ul className="recent">
          {recent.map((doc) => (
            <li key={doc.id}>
              <Link href={`/documents/${doc.id}`}>{doc.title}</Link>
              <div className="date">
                {doc.type} · {formatDate(doc.authoredAt)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
