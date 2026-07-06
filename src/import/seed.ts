import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { like } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { saveEngagementRules } from "@/db/engagement";
import {
  claimCitations,
  claimTier,
  domain,
  profileClaims,
  sourceDocuments,
  type Domain,
} from "@/db/schema";
import { getLLMClient } from "@/llm/client";
import { extractJsonObject } from "@/llm/json";

/**
 * Profile seeding: the second half of the one-time vault import. The Owner's
 * hand-maintained vault profile files (one per Domain) become discrete, already
 * `approved` Profile claims — Key Facts split into `auto` claims, Patterns into
 * `pattern` claims — via one LLM pass per file. Where a claim's evidence lines
 * reference dates, citations are matched to the documents imported from those
 * dates. The vault's `index.md` is stored as engagement rules for the Companion,
 * not turned into claims. Idempotent: a profile file already represented in
 * `profile_claims` is never re-seeded.
 */

/** Per-Domain claim counts plus how many already-seeded files were skipped. */
export interface SeedReport {
  claims: number;
  claimDuplicates: number;
  byDomain: Record<Domain, number>;
}

/** A zeroed per-Domain counter, derived from the schema so new Domains flow in. */
export function emptyDomainCounts(): Record<Domain, number> {
  return Object.fromEntries(domain.map((d) => [d, 0])) as Record<Domain, number>;
}

/** Map a lowercased Domain name back to its canonical form. */
const DOMAIN_BY_NAME = new Map(domain.map((d) => [d.toLowerCase(), d] as const));

/**
 * A vault profile file maps 1:1 to a Domain: it lives under a `profile/`
 * directory and is named after the Domain (e.g. `profile/psychology.md`).
 * Returns the Domain, or null if the path is not a Domain profile file.
 */
export function classifyProfile(relPath: string): Domain | null {
  const segs = relPath.split(/[\\/]/).map((s) => s.toLowerCase());
  if (!segs.includes("profile")) return null;
  const name = segs[segs.length - 1];
  if (!name.endsWith(".md")) return null;
  return DOMAIN_BY_NAME.get(name.slice(0, -3)) ?? null;
}

/** The vault's engagement-rules file, wherever it sits. */
function isIndexFile(relPath: string): boolean {
  return basename(relPath).toLowerCase() === "index.md";
}

const seedClaimSchema = z.object({
  tier: z.enum(claimTier),
  text: z.string().trim().min(1),
  evidence: z.array(z.string()).default([]),
});

const seedResponseSchema = z.object({ claims: z.array(seedClaimSchema) });

const SEED_SYSTEM_PROMPT = [
  "You are the seeding agent for Better Human, a single-user personal-growth platform.",
  "You are given one Domain's page from the Owner's hand-maintained vault profile.",
  "Split its prose into discrete, self-contained Profile claims about the Owner.",
  "",
  "Tier each claim:",
  "- 'Key Facts' (concrete, low-stakes facts) -> tier 'auto'.",
  "- 'Patterns' (trait-level assertions about the Owner) -> tier 'pattern'.",
  "",
  "For each claim, copy any evidence lines that reference dates into its `evidence`",
  "array verbatim, so those dates can be matched to imported documents. Do not invent dates.",
  "",
  'Respond with ONLY a JSON object: {"claims":[{"tier":...,"text":...,"evidence":[...]}]}.',
  'If the page warrants no claims, return {"claims":[]}.',
].join("\n");

function buildSeedPrompt(dom: Domain, content: string): string {
  return [`Domain: ${dom}`, "", "## Vault profile page", content].join("\n");
}

const DATE = /\d{4}-\d{2}-\d{2}/g;

/** Ids of documents authored on `date` (a YYYY-MM-DD day), for citation matching. */
function documentsAuthoredOn(date: string): number[] {
  return getDb()
    .select({ id: sourceDocuments.id })
    .from(sourceDocuments)
    .where(like(sourceDocuments.authoredAt, `${date}%`))
    .all()
    .map((r) => r.id);
}

/**
 * Seed the Profile from the vault's Domain profile files, and store `index.md`
 * as engagement rules. `relPaths` are the vault-relative paths already walked by
 * the document importer; seeding runs after documents are imported so citations
 * can point at them.
 */
export async function seedProfile(vaultDir: string, relPaths: string[]): Promise<SeedReport> {
  const db = getDb();
  const report: SeedReport = {
    claims: 0,
    claimDuplicates: 0,
    byDomain: emptyDomainCounts(),
  };

  // Idempotency: profile files already represented as seeded claims are skipped.
  const seeded = new Set(
    db
      .select({ sourcePath: profileClaims.sourcePath })
      .from(profileClaims)
      .all()
      .map((r) => r.sourcePath)
      .filter((p): p is string => p !== null),
  );

  for (const relPath of relPaths) {
    if (isIndexFile(relPath)) {
      saveEngagementRules(relPath, readFileSync(join(vaultDir, relPath), "utf8"));
      continue;
    }

    const dom = classifyProfile(relPath);
    if (!dom) continue;
    if (seeded.has(relPath)) {
      report.claimDuplicates += 1;
      continue;
    }

    const content = readFileSync(join(vaultDir, relPath), "utf8");
    const raw = await getLLMClient().complete({
      system: SEED_SYSTEM_PROMPT,
      prompt: buildSeedPrompt(dom, content),
    });
    const { claims } = seedResponseSchema.parse(extractJsonObject(raw));

    db.transaction((tx) => {
      for (const claim of claims) {
        const inserted = tx
          .insert(profileClaims)
          .values({
            domain: dom,
            tier: claim.tier,
            status: "approved",
            text: claim.text,
            sourcePath: relPath,
          })
          .returning()
          .get();

        // Match every date referenced in the evidence to that day's documents.
        const seenDocs = new Set<number>();
        for (const line of claim.evidence) {
          for (const date of line.match(DATE) ?? []) {
            for (const docId of documentsAuthoredOn(date)) {
              if (seenDocs.has(docId)) continue;
              seenDocs.add(docId);
              tx.insert(claimCitations)
                .values({ claimId: inserted.id, documentId: docId, excerpt: line.trim() })
                .run();
            }
          }
        }

        report.claims += 1;
        report.byDomain[dom] += 1;
      }
    });

    seeded.add(relPath);
  }

  return report;
}
