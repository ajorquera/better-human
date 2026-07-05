import { getDocument } from "@/db/documents";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/documents/[id] — read a single Source Document in full. Read-only;
 * the Corpus is immutable so no mutation verbs are exported here.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return Response.json({ error: "invalid document id" }, { status: 400 });
  }

  const doc = getDocument(numericId);
  if (!doc) {
    return Response.json({ error: "document not found" }, { status: 404 });
  }

  return Response.json(doc, { status: 200 });
}
