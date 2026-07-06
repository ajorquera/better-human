import { z } from "zod";
import { approveClaim, rejectClaim } from "@/db/profile";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// Approve carries optional replacement text (edit-then-approve); reject carries
// no text. A discriminated union so "reject" with text is a validation error.
const decisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), text: z.string().trim().min(1).optional() }),
  z.object({ action: z.literal("reject") }),
]);

/**
 * PATCH /api/claims/[id] — govern a proposed Pattern Claim. `action: "approve"`
 * moves it to `approved` (optionally replacing its text with `text`, for
 * edit-then-approve); `action: "reject"` moves it to `rejected` so it never
 * surfaces in any Profile read again. Only claims still in the queue (`proposed`)
 * can be decided — an already-decided or unknown id is a 404.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return Response.json({ error: "invalid claim id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid claim decision", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const updated =
    parsed.data.action === "approve"
      ? approveClaim(numericId, parsed.data.text)
      : rejectClaim(numericId);

  if (!updated) {
    return Response.json({ error: "no proposed claim with that id" }, { status: 404 });
  }

  return Response.json(updated, { status: 200 });
}
