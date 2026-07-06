import Link from "next/link";
import { listRecentDocuments } from "@/db/documents";

// Home: entry point into the daily loop. This slice shows quick-capture access
// and recent documents; the pending-approval count arrives with the Profile slice.
export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

export default function HomePage() {
  const recent = listRecentDocuments(10);

  return (
    <>
      <h1>Better Human</h1>
      <p>
        <Link href="/journal/new">✍️ Write a Journal Entry</Link>
        {" · "}
        <Link href="/corpus">📚 Browse the Corpus</Link>
      </p>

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
