import { listApprovedProfile, listPendingClaims } from "@/db/profile";
import { ApprovalQueue } from "./approval-queue";
import { ProfileTabs } from "./tabs";

// The Profile: six Domain tabs of approved claims, plus the approval queue where
// the Owner governs proposed Pattern Claims (approve / reject / edit-then-approve).
// Approved claims join their Domain tab; rejected claims leave the Profile for good.
export const dynamic = "force-dynamic";

export default function ProfilePage() {
  const profile = listApprovedProfile();
  const pending = listPendingClaims();

  return (
    <>
      <h1>Profile</h1>
      <p className="doc-meta">
        Approved claims across the six Domains. Expand a claim to see its citations.
      </p>
      <ProfileTabs profile={profile} />

      <h2>Approval queue ({pending.length})</h2>
      <p className="doc-meta">
        High-stakes Pattern Claims wait here until you approve, reject, or edit them.
      </p>
      <ApprovalQueue pending={pending} />
    </>
  );
}
