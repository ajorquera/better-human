import { listApprovedProfile } from "@/db/profile";
import { ProfileTabs } from "./tabs";

// Read-only Profile: the living, distilled understanding of the Owner, shown as
// six Domain tabs of approved claims. Approve/reject of proposed claims is a
// later slice; this page never mutates.
export const dynamic = "force-dynamic";

export default function ProfilePage() {
  const profile = listApprovedProfile();

  return (
    <>
      <h1>Profile</h1>
      <p className="doc-meta">
        Approved claims across the six Domains. Expand a claim to see its citations.
      </p>
      <ProfileTabs profile={profile} />
    </>
  );
}
