import { and, asc, count, eq, inArray } from "drizzle-orm";
import { getDb } from "./index";
import {
  claimCitations,
  domain,
  profileClaims,
  type ClaimCitation,
  type Domain,
  type ProfileClaim,
} from "./schema";

/** A Profile claim together with the citations that make it traceable. */
export interface ClaimWithCitations extends ProfileClaim {
  citations: ClaimCitation[];
}

/** The approved Profile grouped into the six Domains, in canonical Domain order. */
export interface ProfileByDomain {
  domain: Domain;
  claims: ClaimWithCitations[];
}

/**
 * Count claims awaiting a decision — the high-stakes Pattern Claims created
 * `proposed` by distillation that the Owner still needs to approve or reject.
 * Feeds the home page's pending-approval indicator.
 */
export function countPendingApprovals(): number {
  const db = getDb();
  const [row] = db
    .select({ value: count() })
    .from(profileClaims)
    .where(eq(profileClaims.status, "proposed"))
    .all();
  return row?.value ?? 0;
}

/**
 * Attach each claim's citations, ordered by id. One query for the whole set, so
 * both the Profile and the approval queue load citations the same way.
 */
function withCitations(claims: ProfileClaim[]): ClaimWithCitations[] {
  if (claims.length === 0) return [];
  const citations = getDb()
    .select()
    .from(claimCitations)
    .where(
      inArray(
        claimCitations.claimId,
        claims.map((c) => c.id),
      ),
    )
    .orderBy(asc(claimCitations.id))
    .all();

  const byClaim = new Map<number, ClaimCitation[]>();
  for (const cite of citations) {
    const list = byClaim.get(cite.claimId) ?? [];
    list.push(cite);
    byClaim.set(cite.claimId, list);
  }
  return claims.map((c) => ({ ...c, citations: byClaim.get(c.id) ?? [] }));
}

/**
 * Load the approved Profile: every `approved` claim with its citations, grouped
 * by Domain in canonical order. All six Domains are always present (possibly with
 * an empty claim list) so the Profile page can render a tab per Domain. Proposed
 * and rejected claims are intentionally excluded — the read-only Profile shows
 * only what has been accepted.
 */
export function listApprovedProfile(): ProfileByDomain[] {
  const claims = getDb()
    .select()
    .from(profileClaims)
    .where(eq(profileClaims.status, "approved"))
    .orderBy(asc(profileClaims.createdAt), asc(profileClaims.id))
    .all();

  const withCites = withCitations(claims);
  return domain.map((d) => ({
    domain: d,
    claims: withCites.filter((c) => c.domain === d),
  }));
}

/**
 * The approval queue: every `proposed` Pattern Claim with its citations, oldest
 * first, so the Owner can approve, reject, or edit-then-approve each one.
 */
export function listPendingClaims(): ClaimWithCitations[] {
  const claims = getDb()
    .select()
    .from(profileClaims)
    .where(eq(profileClaims.status, "proposed"))
    .orderBy(asc(profileClaims.createdAt), asc(profileClaims.id))
    .all();
  return withCitations(claims);
}

/**
 * Approve a proposed claim, optionally replacing its text (edit-then-approve).
 * The update is guarded on the current `proposed` status so an approve only ever
 * acts on a queued claim; returns the updated claim, or undefined if no proposed
 * claim with that id exists (already decided, or never existed).
 */
export function approveClaim(id: number, editedText?: string): ProfileClaim | undefined {
  const values: Partial<Pick<ProfileClaim, "status" | "text">> = { status: "approved" };
  const trimmed = editedText?.trim();
  if (trimmed) values.text = trimmed;
  return getDb()
    .update(profileClaims)
    .set(values)
    .where(and(eq(profileClaims.id, id), eq(profileClaims.status, "proposed")))
    .returning()
    .get();
}

/**
 * Reject a proposed claim so it never appears in any Profile read again. Guarded
 * on `proposed` status; returns the updated claim, or undefined if no proposed
 * claim with that id exists.
 */
export function rejectClaim(id: number): ProfileClaim | undefined {
  return getDb()
    .update(profileClaims)
    .set({ status: "rejected" })
    .where(and(eq(profileClaims.id, id), eq(profileClaims.status, "proposed")))
    .returning()
    .get();
}
