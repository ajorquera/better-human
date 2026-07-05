# One-time vault import, no ongoing sync

The Owner's pre-existing vault (github.com/ajorquera/my-vault) contains 4+ years of journals, therapy notes, and a hand-maintained profile — a manual version of this platform. We import it once to seed the Corpus and Profile, then the platform becomes the sole home of new writing (in-app Journal Entries); the vault is deprecated. We chose this over continuous git sync to avoid two competing sources of truth about the Owner and a permanent sync pipeline; the cost is that the vault's Supernote/Obsidian capture workflow must be replaced by the platform's editor, and once diverged there is no cheap re-merge.

## Considered Options

- **Continuous sync** — vault stays source of truth, platform pulls via git. Rejected: keeps writing outside the platform, prevents journaling from linking to Homework/Sessions, and maintains two profile representations forever.
- **No import** — start empty. Rejected: the corpus is the product's fuel; 4 years of it exists.
