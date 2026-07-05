import Link from "next/link";
import { listDocuments } from "@/db/documents";
import { sourceDocumentType, type SourceDocumentType } from "@/db/schema";

// Corpus library: browse every Source Document, filter by type, full-text
// search via FTS5. Server-rendered; the filter form is a plain GET so state
// lives in the URL and needs no client JS.
export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

function parseType(value: string | string[] | undefined): SourceDocumentType | undefined {
  return typeof value === "string" && (sourceDocumentType as readonly string[]).includes(value)
    ? (value as SourceDocumentType)
    : undefined;
}

export default async function CorpusPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const type = parseType(params.type);
  const q = typeof params.q === "string" ? params.q : "";

  const documents = listDocuments({ type, query: q });

  return (
    <>
      <h1>Corpus</h1>
      <p>
        <Link href="/">← Home</Link>
      </p>

      <form className="corpus-filters" method="get" action="/corpus">
        <input type="text" name="q" defaultValue={q} placeholder="Search the Corpus…" aria-label="Search" />
        <select name="type" defaultValue={type ?? ""} aria-label="Filter by type">
          <option value="">All types</option>
          {sourceDocumentType.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <button type="submit">Search</button>
      </form>

      {documents.length === 0 ? (
        <p className="doc-meta">
          {q || type ? "No documents match your search." : "The Corpus is empty."}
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
