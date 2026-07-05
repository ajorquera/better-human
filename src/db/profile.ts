/**
 * Profile — the living set of distilled claims about the Owner. The
 * `profile_claims` table and the approval queue arrive in a later slice (PRD
 * #1, distillation + approval). Until then the home page's pending-approval
 * indicator has a real seam to read from that simply reports zero.
 */
export function countPendingApprovals(): number {
  return 0;
}
