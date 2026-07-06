import Link from "next/link";
import type { SourceDocument } from "@/db/schema";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

// Shared listing of Source Documents used by the home "recent" view and the
// Corpus library: each row links to the document and shows its type and date.
export function DocumentList({ documents }: { documents: SourceDocument[] }) {
  return (
    <ul className="recent">
      {documents.map((doc) => (
        <li key={doc.id}>
          <Link href={`/documents/${doc.id}`}>{doc.title}</Link>
          <div className="date">
            {doc.type} · {formatDate(doc.authoredAt)}
          </div>
        </li>
      ))}
    </ul>
  );
}
