import { asc, count, eq, inArray } from "drizzle-orm";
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
 * Load the approved Profile: every `approved` claim with its citations, grouped
 * by Domain in canonical order. All six Domains are always present (possibly with
 * an empty claim list) so the Profile page can render a tab per Domain. Proposed
 * and rejected claims are intentionally excluded — the read-only Profile shows
 * only what has been accepted.
 */
export function listApprovedProfile(): ProfileByDomain[] {
  const db = getDb();

  const claims = db
    .select()
    .from(profileClaims)
    .where(eq(profileClaims.status, "approved"))
    .orderBy(asc(profileClaims.createdAt), asc(profileClaims.id))
    .all();

  const citationsByClaim = new Map<number, ClaimCitation[]>();
  if (claims.length > 0) {
    const citations = db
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
    for (const cite of citations) {
      const list = citationsByClaim.get(cite.claimId) ?? [];
      list.push(cite);
      citationsByClaim.set(cite.claimId, list);
    }
  }

  return domain.map((d) => ({
    domain: d,
    claims: claims
      .filter((c) => c.domain === d)
      .map((c) => ({ ...c, citations: citationsByClaim.get(c.id) ?? [] })),
  }));
}
