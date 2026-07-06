import Link from "next/link";
import { listCorpus } from "@/db/documents";
import { sourceDocumentType, type SourceDocumentType } from "@/db/schema";

// The Corpus library: the full immutable collection of Source Documents,
// including everything seeded by the one-time vault import. A type filter
// narrows the view; the whole Corpus is shown by default.
export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

function isType(value: string | undefined): value is SourceDocumentType {
  return value !== undefined && (sourceDocumentType as readonly string[]).includes(value);
}

export default async function CorpusPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const { type } = await searchParams;
  const active = isType(type) ? type : undefined;
  const documents = listCorpus(active ? { type: active } : {});

  return (
    <>
      <h1>Corpus</h1>
      <p className="doc-meta">The immutable collection of your Source Documents.</p>

      <p className="filters">
        <Link href="/corpus" className={active ? undefined : "active"}>
          All
        </Link>
        {sourceDocumentType.map((t) => (
          <Link
            key={t}
            href={`/corpus?type=${t}`}
            className={active === t ? "active" : undefined}
          >
            {t}
          </Link>
        ))}
      </p>

      {documents.length === 0 ? (
        <p className="doc-meta">
          No documents{active ? ` of type “${active}”` : ""} yet. Import your vault or write a
          Journal Entry.
        </p>
      ) : (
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
      )}
    </>
  );
}
