import { countPendingApprovals, listApprovedProfile, listPendingClaims } from "@/db/profile";

/**
 * GET /api/profile — the Profile as the Owner governs it: the approved claims
 * grouped into the six Domains, plus the approval queue of `proposed` Pattern
 * Claims and the pending count that feeds the home page. Rejected claims appear
 * in neither list. The single read the approval-queue integration tests assert
 * against after each approve/reject/edit.
 */
export async function GET(): Promise<Response> {
  return Response.json(
    {
      profile: listApprovedProfile(),
      pending: listPendingClaims(),
      pendingCount: countPendingApprovals(),
    },
    { status: 200 },
  );
}
