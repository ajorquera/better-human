import { z } from "zod";
import { createJournalEntry } from "@/db/documents";
import { triggerDistillation } from "@/distill/distill";

const journalEntrySchema = z.object({
  title: z.string().trim().min(1, "title is required"),
  content: z.string().trim().min(1, "content is required"),
  // Optional ISO timestamp; falls back to now in the repository layer.
  authoredAt: z.string().datetime().optional(),
});

/**
 * POST /api/journal — quick-capture a Journal Entry. Creates an immutable
 * Source Document of type `journal`. There is deliberately no PUT/PATCH/DELETE:
 * the Corpus is append-only.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = journalEntrySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid journal entry", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const doc = createJournalEntry(parsed.data);

  // Fire-and-forget: distill the entry into Profile updates in the background.
  // The save response below does not wait on the LLM call.
  triggerDistillation(doc);

  return Response.json(doc, { status: 201 });
}
