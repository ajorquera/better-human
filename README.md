# Better Human

A single-user, local-only personal-growth platform. It seeds an immutable
**Corpus** from a one-time import of the Owner's vault (4+ years of journals and
therapy notes), distills a living **Profile** of source-traceable claims across
six **Domains**, and offers a **Companion** — one consistent, direct,
CBT-aligned AI persona — that demonstrably knows the Corpus and Profile in
free-form **Chat**. Quick-capture journaling keeps the Corpus growing; each new
Journal Entry is distilled into Profile updates, and high-stakes Pattern Claims
wait in an approval queue for the Owner's sign-off.

Everything runs on `localhost` with data in local files. There is no login: a
single-user local tool stays frictionless, and the most sensitive material the
Owner owns never leaves their machine.

See [`CONTEXT.md`](CONTEXT.md) for the normative vocabulary and
[`docs/adr/`](docs/adr/) for architecture decisions.

## Prerequisites

- Node.js 20+
- An [Anthropic API key](https://console.anthropic.com/)

## Setup

```bash
npm install
cp .env.example .env.local     # then fill in ANTHROPIC_API_KEY
npm run db:migrate             # create ./data/app.db and apply migrations + FTS5 triggers
```

Configuration lives in `.env.local` (gitignored):

| Variable            | Required | Default            | Purpose                                            |
| ------------------- | -------- | ------------------ | -------------------------------------------------- |
| `ANTHROPIC_API_KEY` | yes      | —                  | Read by the Anthropic SDK.                         |
| `ANTHROPIC_MODEL`   | no       | `claude-sonnet-5`  | Upgrade the model without code changes.            |
| `DATABASE_PATH`     | no       | `./data/app.db`    | SQLite file location (the `data/` dir is gitignored). |

## Run

```bash
npm run dev        # http://localhost:3000
```

The home page is the daily loop's entry point: a quick-capture box, recent
documents, and a pending-approval count, with links to the Corpus, Profile, and
Companion.

## One-time vault import

Seed the Corpus and Profile from an existing vault (per
[ADR 0001](docs/adr/0001-one-time-vault-import.md): one-time, no ongoing sync):

```bash
npm run import:vault -- <local-vault-dir>       # import a local checkout
npm run import:vault -- --clone <owner/repo>    # clone via gh, then import
```

The importer is idempotent (keyed on each file's path), so re-running after a
partial failure duplicates nothing. It prints a report with counts per document
type and per Domain. Journal paths become `journal` documents; therapy paths and
`*session*` files become `therapy`; attachments, PDFs, and vault plumbing are
skipped. Hand-maintained vault profile files are seeded into already-approved
Profile claims, and the vault's `index.md` becomes the Companion's engagement
rules.

## Test

```bash
npm run typecheck
npm run test        # vitest: route-handler integration tests over a real temp SQLite DB
```

Tests exercise external behavior only — HTTP requests / importer invocations in,
responses + DB state + SSE stream out — against real migrations and real FTS5
triggers, with the Anthropic client replaced by a scripted fake at its single
injection point. `tests/e2e-it-knows-me.test.ts` drives the whole v1 loop
(import → distill → approve → chat) end to end.
