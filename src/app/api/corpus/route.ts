import { z } from "zod";
import { listDocuments } from "@/db/documents";
import { sourceDocumentType } from "@/db/schema";

const querySchema = z.object({
  type: z.enum(sourceDocumentType).optional(),
  q: z.string().trim().optional(),
});

/**
 * GET /api/corpus — browse the Corpus. Optional `type` filters by Source
 * Document type; optional `q` runs a full-text search over title + content via
 * the FTS5 index. Read-only: the Corpus is immutable.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: "invalid corpus query", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const documents = listDocuments({ type: parsed.data.type, query: parsed.data.q });
  return Response.json({ documents }, { status: 200 });
}
