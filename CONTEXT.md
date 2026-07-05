# Better Human

A single-user personal-growth platform. It ingests documents about the owner (own writings, therapy transcripts), maintains a living understanding of them, and runs AI-led sessions that produce insights, homework, and a sense of progression.

## Language

### People

**Owner**:
The single human the platform serves. There are no other users.
_Avoid_: User, customer, patient, client

**Psychologist**:
The Owner's real human therapist. Exists outside the platform; the platform only prepares for and captures the aftermath of their sessions.
_Avoid_: Therapist (when referring to an AI), doctor

### Knowledge

**Corpus**:
The immutable collection of Source Documents the Owner has uploaded. Nothing in the Corpus is ever rewritten or summarized in place.
_Avoid_: Knowledge base, library

**Source Document**:
A single artifact in the Corpus: a Journal Entry, a therapy transcript, uploaded notes, etc. The Corpus is seeded by a one-time import of the Owner's pre-existing vault.
_Avoid_: File, upload

**Journal Entry**:
A Source Document written by the Owner directly in the platform's quick-capture editor. The primary ongoing feed of the Corpus.
_Avoid_: Note, post

**Profile**:
The living, distilled understanding of the Owner — themes, patterns, values, goals — maintained by agents from the Corpus and from Sessions. Every claim in the Profile must be traceable to sources. Governance is tiered: low-stakes updates apply automatically; Pattern Claims require Owner approval.
_Avoid_: Model of the user, memory, dossier

**Pattern Claim**:
A high-stakes Profile assertion about the Owner (a recurring pattern, trait-level assessment, or inferred belief). Proposed by agents, applied only after Owner approval.
_Avoid_: Diagnosis, label

**Domain**:
One of six top-level areas organizing the Profile: Identity, Psychology, Relationships, Health, Work, Growth. Inherited from the Owner's pre-platform vault. Every Profile claim is tagged with a Domain.
_Avoid_: Category, area, topic

**Companion**:
The single user-facing AI persona the Owner talks to. One consistent voice across AI Sessions, Chat, and Prep Briefs, operating in different modes per context. Backend agents (ingestion, distillation, pattern detection) are invisible plumbing, not personas.
_Avoid_: Bot, assistant, therapist, coach (as a distinct persona)

### Sessions

**AI Session**:
A scheduled (weekly-cadence) structured conversation between the Owner and an agent: reviews the period, surfaces insights, assigns and reviews Homework.
_Avoid_: Meeting, appointment

**Chat**:
An unscheduled, free-form conversation with an agent that knows the Profile and Corpus. No required structure or outcomes.
_Avoid_: Session (reserved for structured conversations)

**Psychologist Session**:
A real-world session between the Owner and the Psychologist. The platform produces a Prep Brief before it and ingests its transcript/notes after.

**Prep Brief**:
A generated document before a Psychologist Session: themes since last time, topics the Owner wanted to raise, Homework status.

### Work products

**Insight**:
A specific, source-traceable observation about the Owner surfaced by an agent (e.g., a recurring pattern across documents or sessions).

**Homework**:
A concrete task assigned to the Owner during an AI Session (or by the Psychologist and recorded), reviewed at a later Session. Comes in three types: Thought Record, Behavioral Experiment, or free-text.
_Avoid_: Task, todo

**Thought Record**:
A structured CBT worksheet: situation → automatic thought → cognitive distortion → evidence → reframe. The primary structured Homework type.
_Avoid_: Journal entry

**Behavioral Experiment**:
A structured CBT exercise: prediction → experiment → outcome → learning.

**Cognitive Distortion**:
A named CBT thinking-error category (e.g., catastrophizing, mind-reading) tagged on Thought Records; a key input to Progression.

**Goal**:
An Owner-defined objective that AI Sessions review movement against. Goals give Progression its definition.
_Avoid_: Target, OKR

**Progression**:
The Owner's tracked change over time, measured by: structural metrics derived from Homework artifacts (completion rate, Cognitive Distortion frequency, disconfirmed predictions), movement against Goals, and a periodic source-cited narrative assessment.
_Avoid_: Progress score, streak
