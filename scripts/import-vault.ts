// One-time vault import CLI (per ADR 0001).
//
//   npm run import:vault -- <local-vault-dir>     # import an existing checkout
//   npm run import:vault -- --clone <owner/repo>  # clone via gh, then import
//
// The import logic (src/import/vault.ts) is what the tests exercise; the `gh`
// clone below is a thin, untested convenience wrapper.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatReport, importVault } from "../src/import/vault";

function cloneVault(repo: string): string {
  const dest = join(mkdtempSync(join(tmpdir(), "vault-clone-")), "vault");
  execFileSync("gh", ["repo", "clone", repo, dest], { stdio: "inherit" });
  return dest;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let vaultDir: string;

  if (args[0] === "--clone") {
    const repo = args[1];
    if (!repo) throw new Error("usage: import:vault -- --clone <owner/repo>");
    vaultDir = cloneVault(repo);
  } else {
    vaultDir = args[0];
    if (!vaultDir) throw new Error("usage: import:vault -- <local-vault-dir>");
  }

  const report = await importVault(vaultDir);
  console.log(formatReport(report));
}

main();
