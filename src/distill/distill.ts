import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  claimCitations,
  claimTier,
  domain,
  profileClaims,
  type ProfileClaim,
  type SourceDocument,
} from "@/db/schema";
import { getLLMClient } from "@/llm/client";

/**
 * The contract the model must return: a set of proposed Profile claims, each
 * tagged with a Domain and a governance tier, and each carrying ≥1 citation
 * excerpt drawn from the Journal Entry being distilled.
 */
const proposedClaimSchema = z.object({
  domain: z.enum(domain),
  tier: z.enum(claimTier),
  text: z.string().trim().min(1),
  citations: z
    .array(z.object({ excerpt: z.string().trim().min(1) }))
    .min(1),
});

const distillationResponseSchema = z.object({
  claims: z.array(proposedClaimSchema),
});

export type ProposedClaim = z.infer<typeof proposedClaimSchema>;

const SYSTEM_PROMPT = [
  "You are the distillation agent for Better Human, a single-user personal-growth platform.",
  "You maintain a living Profile of the Owner: source-traceable claims across six Domains",
  "(Identity, Psychology, Relationships, Health, Work, Growth).",
  "",
  "Given the Owner's current approved Profile and a new Journal Entry, propose new claims.",
  "Governance is tiered:",
  "- tier 'auto': low-stakes, concrete facts. These apply immediately.",
  "- tier 'pattern': high-stakes trait-level assertions (Pattern Claims). These wait for approval.",
  "",
  "Every claim MUST carry at least one citation whose excerpt is a short verbatim quote from the",
  "Journal Entry that supports it. Do not invent excerpts.",
  "",
  'Respond with ONLY a JSON object of the form: {"claims":[{"domain":...,"tier":...,"text":...,"citations":[{"excerpt":...}]}]}.',
  "If the entry warrants no claims, return {\"claims\":[]}.",
].join("\n");

function buildPrompt(entry: SourceDocument, approved: ProfileClaim[]): string {
  const profileBlock =
    approved.length === 0
      ? "(no approved claims yet)"
      : approved.map((c) => `- [${c.domain}] ${c.text}`).join("\n");
  return [
    "## Current approved Profile",
    profileBlock,
    "",
    "## New Journal Entry",
    `Title: ${entry.title}`,
    "",
    entry.content,
  ].join("\n");
}

/** Normalize for verbatim comparison: lowercase and collapse runs of whitespace. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Extract the first JSON object from the model's text (tolerant of code fences). */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("distillation: no JSON object found in model output");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Distill a single Journal Entry into Profile updates. Loads the current
 * approved Profile, asks the LLM to propose claims, then writes them for real:
 * `auto` claims land as `approved`, `pattern` claims as `proposed`, each with its
 * citations pointing at this entry's Source Document. All writes are one
 * transaction so a claim is never persisted without its citations.
 */
export async function distillJournalEntry(entry: SourceDocument): Promise<void> {
  const db = getDb();

  const approved = db
    .select()
    .from(profileClaims)
    .where(eq(profileClaims.status, "approved"))
    .all();

  const raw = await getLLMClient().complete({
    system: SYSTEM_PROMPT,
    prompt: buildPrompt(entry, approved),
  });

  const { claims } = distillationResponseSchema.parse(extractJson(raw));

  // Enforce traceability: a citation only counts if its excerpt is a verbatim
  // quote from this entry. Drop invented excerpts, and skip any claim the model
  // proposed with no real citation left — no claim enters the Profile unless it
  // traces back to the Owner's own words.
  const entryText = normalize(entry.content);
  const grounded = claims
    .map((claim) => ({
      claim,
      citations: claim.citations.filter((cite) =>
        entryText.includes(normalize(cite.excerpt)),
      ),
    }))
    .filter(({ citations }) => citations.length > 0);
  if (grounded.length === 0) return;

  db.transaction((tx) => {
    for (const { claim, citations } of grounded) {
      const inserted = tx
        .insert(profileClaims)
        .values({
          domain: claim.domain,
          tier: claim.tier,
          status: claim.tier === "auto" ? "approved" : "proposed",
          text: claim.text,
        })
        .returning()
        .get();

      tx.insert(claimCitations)
        .values(
          citations.map((cite) => ({
            claimId: inserted.id,
            documentId: entry.id,
            excerpt: cite.excerpt,
          })),
        )
        .run();
    }
  });
}

// Fire-and-forget bookkeeping: journaling must never wait on the LLM, but tests
// (and any future flush) need a way to await in-flight distillation jobs.
const inFlight = new Set<Promise<void>>();

/**
 * Kick off distillation for a freshly-saved Journal Entry without awaiting it.
 * The caller (the journal route) returns immediately; failures are logged, not
 * surfaced, since the Owner's save already succeeded.
 */
export function triggerDistillation(entry: SourceDocument): void {
  const job = distillJournalEntry(entry)
    .catch((err) => {
      console.error(`distillation failed for document ${entry.id}:`, err);
    })
    .finally(() => {
      inFlight.delete(job);
    });
  inFlight.add(job);
}

/** Await all in-flight distillation jobs. Test seam for the fire-and-forget path. */
export async function waitForDistillations(): Promise<void> {
  await Promise.all([...inFlight]);
}
