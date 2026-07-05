import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { getDb } from "@/db";
import { sourceDocuments, type SourceDocumentType } from "@/db/schema";

/**
 * One-time vault importer (per ADR 0001: import once, no ongoing sync). Given a
 * local vault directory it seeds the Corpus with immutable Source Documents.
 * The `gh` clone is a thin, separate wrapper — this logic only touches a local
 * path so it can be tested against a fixture directory.
 *
 * Classification: journal paths -> `journal`; therapy paths and `*session*`
 * files -> `therapy`. Attachments, medical PDFs, and vault plumbing (`.claude/`,
 * `processed.md`) are skipped. Idempotency is keyed on `source_path`, so
 * re-running after a partial failure duplicates nothing.
 *
 * Vault profile files are NOT converted to claims here — that is a later slice;
 * this pass only imports documents. Profile files classify as neither journal
 * nor therapy and are therefore skipped.
 */

export interface ImportReport {
  imported: number;
  duplicates: number;
  skipped: number;
  byType: Record<SourceDocumentType, number>;
}

/** Files we never import: images/audio/video attachments and medical PDFs. */
const SKIP_EXTENSIONS = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".mp3",
  ".m4a",
  ".wav",
  ".mov",
  ".mp4",
]);

function extname(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/**
 * Decide the document type for a vault-relative path, or `null` to skip it.
 * Plumbing and non-markdown attachments are skipped; only files that classify
 * as journal or therapy are imported.
 */
export function classify(relPath: string): SourceDocumentType | null {
  const segments = relPath.split(/[\\/]/);
  const name = segments[segments.length - 1];
  const lowerSegments = segments.map((s) => s.toLowerCase());

  // Vault plumbing.
  if (lowerSegments.includes(".claude")) return null;
  if (name.toLowerCase() === "processed.md") return null;
  if (name.toLowerCase() === "index.md") return null;

  // Attachments and medical PDFs.
  if (SKIP_EXTENSIONS.has(extname(name))) return null;

  // Only markdown documents are part of the Corpus.
  if (extname(name) !== ".md") return null;

  // A *session* file is therapy regardless of its directory.
  if (name.toLowerCase().includes("session")) return "therapy";
  if (lowerSegments.some((s) => s.includes("therapy"))) return "therapy";
  if (lowerSegments.some((s) => s.includes("journal"))) return "journal";

  // Anything else (e.g. profile files) is not a document in this slice.
  return null;
}

/** All files under `dir`, as paths relative to `dir` (POSIX separators). */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const abs = join(entry.parentPath, entry.name);
    out.push(relative(dir, abs).split(sep).join("/"));
  }
  return out;
}

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

/** The author date (ISO) of the first commit that added `relPath`, or null. */
function firstGitCommitDate(vaultDir: string, relPath: string): string | null {
  try {
    const out = execFileSync(
      "git",
      ["-C", vaultDir, "log", "--diff-filter=A", "--format=%aI", "--", relPath],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const lines = out
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    // The oldest add is last; renames can produce several.
    return lines.length ? lines[lines.length - 1] : null;
  } catch {
    return null;
  }
}

/**
 * Resolve `authored_at`: prefer a `YYYY-MM-DD` filename prefix, else the first
 * git commit date, else the file's mtime as a last resort.
 */
function resolveAuthoredAt(vaultDir: string, relPath: string, absPath: string): string {
  const match = DATE_PREFIX.exec(basename(relPath));
  if (match) return new Date(`${match[1]}T00:00:00.000Z`).toISOString();

  const gitDate = firstGitCommitDate(vaultDir, relPath);
  if (gitDate) return new Date(gitDate).toISOString();

  return statSync(absPath).mtime.toISOString();
}

/** Title from the first markdown H1, else the filename with its date/ext stripped. */
function deriveTitle(content: string, relPath: string): string {
  const heading = content.split("\n").find((l) => /^#\s+/.test(l));
  if (heading) return heading.replace(/^#\s+/, "").trim();
  return basename(relPath)
    .replace(/\.md$/i, "")
    .replace(DATE_PREFIX, "")
    .replace(/^[-_\s]+/, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

export function importVault(vaultDir: string): ImportReport {
  const db = getDb();
  const report: ImportReport = {
    imported: 0,
    duplicates: 0,
    skipped: 0,
    byType: { journal: 0, therapy: 0, upload: 0, import: 0 },
  };

  // Idempotency: gather the source_paths already in the Corpus.
  const existing = new Set(
    db
      .select({ sourcePath: sourceDocuments.sourcePath })
      .from(sourceDocuments)
      .all()
      .map((r) => r.sourcePath),
  );

  for (const relPath of walk(vaultDir).sort()) {
    const type = classify(relPath);
    if (!type) {
      report.skipped += 1;
      continue;
    }
    if (existing.has(relPath)) {
      report.duplicates += 1;
      continue;
    }

    const absPath = join(vaultDir, relPath);
    const content = readFileSync(absPath, "utf8");
    db.insert(sourceDocuments)
      .values({
        type,
        title: deriveTitle(content, relPath),
        content,
        authoredAt: resolveAuthoredAt(vaultDir, relPath, absPath),
        sourcePath: relPath,
      })
      .run();

    existing.add(relPath);
    report.imported += 1;
    report.byType[type] += 1;
  }

  return report;
}

/** Human-readable import report: counts per document type plus totals. */
export function formatReport(report: ImportReport): string {
  const lines = [
    "Vault import complete.",
    `  journal:   ${report.byType.journal}`,
    `  therapy:   ${report.byType.therapy}`,
    `  imported:  ${report.imported}`,
    `  duplicates: ${report.duplicates} (already in Corpus)`,
    `  skipped:   ${report.skipped} (attachments, PDFs, plumbing)`,
  ];
  return lines.join("\n");
}
