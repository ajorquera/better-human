"use client";

import { useState } from "react";
import type { ProfileByDomain } from "@/db/profile";

// Read-only Profile view: one tab per Domain. Selecting a tab lists that Domain's
// approved claims; each claim is a <details> that expands to its citations.
export function ProfileTabs({ profile }: { profile: ProfileByDomain[] }) {
  const [active, setActive] = useState(0);
  const current = profile[active];

  return (
    <div>
      <div className="tabs" role="tablist">
        {profile.map((group, i) => (
          <button
            key={group.domain}
            role="tab"
            aria-selected={i === active}
            className={i === active ? "tab active" : "tab"}
            onClick={() => setActive(i)}
          >
            {group.domain} ({group.claims.length})
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {current.claims.length === 0 ? (
          <p className="doc-meta">No approved claims in {current.domain} yet.</p>
        ) : (
          <ul className="claims">
            {current.claims.map((claim) => (
              <li key={claim.id}>
                <details>
                  <summary>{claim.text}</summary>
                  <ul className="citations">
                    {claim.citations.map((cite) => (
                      <li key={cite.id}>
                        <blockquote>“{cite.excerpt}”</blockquote>
                        <a href={`/documents/${cite.documentId}`}>Source document</a>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
