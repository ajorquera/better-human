import { notFound } from "next/navigation";
import { marked } from "marked";
import { getDocument } from "@/db/documents";

export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

// Document view: renders any Source Document's title, date, and full markdown.
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) notFound();

  const doc = getDocument(numericId);
  if (!doc) notFound();

  const html = await marked.parse(doc.content);

  return (
    <article>
      <h1>{doc.title}</h1>
      <div className="doc-meta">
        {doc.type} · {formatDate(doc.authoredAt)}
      </div>
      {/* Single-user localhost tool over the Owner's own markdown. */}
      <div className="doc-content" dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}
