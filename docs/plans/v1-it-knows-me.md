# Better Human — v1 "It knows me"

## Context

Greenfield project at `/Users/andres/personal/better-human`. Design was settled in a grilling session; vocabulary lives in `CONTEXT.md`, the vault-import decision in `docs/adr/0001-one-time-vault-import.md`.

The product: a single-user local web app for psychological self-improvement. It ingests Andres's writings and therapy material into an immutable **Corpus**, distills a living **Profile** (source-traceable claims across six Domains: Identity, Psychology, Relationships, Health, Work, Growth), and offers a single AI **Companion** persona (CBT-aligned, direct/no-sugar-coating) for chat. High-stakes profile assertions ("Pattern Claims") require Owner approval before applying.

**V1 slice**: one-time vault import → Profile distillation with approval queue → streaming Chat with a Companion that demonstrably knows the corpus → quick-capture journaling so the Corpus keeps growing. AI Sessions, Homework, Progression, Prep Briefs are explicitly out of v1.

Source vault: `github.com/ajorquera/my-vault` (private, `gh` has access). Structure verified: `journal/*.md` + `inbox/journal/**/*.md` are plain markdown (no frontmatter; dates in some filenames), `profile/*.md` are prose files with Summary / Key Facts / Patterns sections including dated evidence lines. `inbox/medical/*.pdf` skipped in v1.

## Stack

- Next.js (App Router, TypeScript), single process on localhost
- SQLite via Drizzle ORM; DB + raw file copies under `./data/` (gitignored)
- Anthropic SDK, model `claude-sonnet-5` (configurable via env); `ANTHROPIC_API_KEY` in `.env.local`
- Retrieval: SQLite FTS5 + agentic search (Companion has a `search_corpus` tool) — no embeddings vendor in v1
- No auth (single user, localhost)

## Data model (`src/db/schema.ts`)

- `source_documents`: id, type (`journal` | `therapy` | `upload` | `import`), title, content (markdown), authored_at, source_path (vault path if imported), created_at. Immutable — no update path.
- `source_documents_fts`: FTS5 virtual table over title+content, kept in sync by triggers.
- `profile_claims`: id, domain (6-value enum), tier (`auto` | `pattern`), status (`proposed` | `approved` | `rejected`), text, created_at, updated_at.
- `claim_citations`: claim_id, source_document_id, excerpt.
- `chats`: id, title, created_at. `chat_messages`: id, chat_id, role, content, created_at.

Sessions/homework/goals tables deferred to v2.

## Build phases

### 1. Scaffold
`create-next-app` + Drizzle + better-sqlite3 + Anthropic SDK. `data/` gitignored. `git init` the repo (CONTEXT.md and ADR already exist and get committed).

### 2. Schema + migrations
Tables above via drizzle-kit; FTS5 triggers in a custom migration.

### 3. Vault importer (`scripts/import-vault.ts`)
One-time CLI, idempotent (keyed on source_path):
- Clone vault to a temp dir via `gh repo clone`.
- `journal/**/*.md` and `inbox/journal/*.md` → `source_documents` type `journal`; `**/therapy/*.md` and `*session*` files → type `therapy`. Skip attachments, medical PDFs, `.claude/`, `processed.md`.
- `authored_at`: parse from filename (`YYYY-MM-DD*`), else first git commit date of the file (`git log --follow --format=%aI`).
- `profile/*.md` → seed `profile_claims`: LLM pass per domain file splits prose into discrete claims (Key Facts → tier `auto`, Patterns → tier `pattern`), all seeded as `approved` (Owner hand-curated them), with citations matched to imported documents where the evidence lines reference dates. `identity/psychology/relationships/health/work/growth` map 1:1 to Domains; `index.md` engagement rules feed the Companion system prompt, not claims.
- Print import report (counts per type/domain).

### 4. Journaling + Corpus UI
- `/journal/new`: quick-capture markdown editor → creates `source_document` (type `journal`) → enqueues distillation.
- `/corpus`: document library (filter by type, search via FTS), document view page.
- Home `/`: quick capture box + recent documents + pending-approval count.

### 5. Distillation pipeline + approval queue
- `src/lib/distill.ts`: given a new document, load current approved Profile → LLM proposes changes: tier `auto` claims apply immediately (status `approved`), tier `pattern` claims created as `proposed`. Every claim gets ≥1 citation (document + excerpt). Runs as fire-and-forget async job in-process after ingestion (single-user scale; no queue infra).
- `/profile`: six Domain tabs listing approved claims with expandable citations; approval queue section for `proposed` Pattern Claims with approve/reject/edit.

### 6. Companion chat
- `/chat`: chat list + streaming conversation UI (SSE via route handler).
- System prompt: Companion persona (direct, honest, CBT-aligned, defers nothing — per Q14 "no boundaries") + engagement rules imported from vault `index.md` + full approved Profile grouped by Domain.
- Tools (Anthropic tool use, agentic loop server-side): `search_corpus(query)` → FTS5 top hits with snippets; `read_document(id)` → full text. Companion cites documents by title/date when drawing on them.
- Chat transcripts are NOT distilled in v1 (only Journal Entries and uploads feed the Profile).

### 7. Verification
- Run importer against the real vault; report should show ~170+ journal docs, ~6 therapy docs, claims across all six domains; spot-check `authored_at` dates and citations.
- `npm run dev`; write a test Journal Entry containing a clear pattern statement → confirm distillation creates a `proposed` Pattern Claim with citation → approve it → appears in `/profile`.
- Chat: ask "what's my main psychological battle?" → answer must reflect the Profile (external validation addiction / love void) and cite sources; ask something only in an old journal entry → Companion must find it via `search_corpus`.

## Out of scope (v2+)
AI Sessions, Homework (Thought Records / Behavioral Experiments), Goals/Progression, Prep Briefs, whisper.cpp audio ingestion, PDF/DOCX ingestion, phone access.
