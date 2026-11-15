# Implementation Plan: Agent Skills

**Branch**: `038-agent-skills` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/038-agent-skills/spec.md`, checked against the tree at `5049452` (`plans-018-022`, which
contains `wave-3-gate-reach`).

## Summary

A new read-only module `crates/agent-runtime/src/skills.rs`, beside `instructions.rs`, walks a home and
a project for `SKILL.md` folders, parses `name` and `description` from the frontmatter, counts
`scripts/`, and takes a SHA-256 over every file it read in the same read (US1). A per-host table in
that module, in the form of `instructions::VERIFIED_AGAINST`, says which directories each host is
documented to read, citing the page and the date; a host with no row claims no skill (US2). A new
`skills` capability field says `Partial` per host until a host is seen reporting a loaded skill. A
Role names skills; the launch prompt carries one line naming the ones the chosen host can load, and
the preview names any it cannot (US3). A project's skills are named in a prompt only after their
bytes are consented to, recorded in the `kv` table under its own key, so no workspace schema changes
(US4). Tervin runs, copies, links and sends nothing from a skill folder.

The first two tasks are research, not code: which directories each host reads, the format's
frontmatter limits, and whether naming a skill in a prompt makes a host use it. The spec says all
three are unverified, and the parser and the host table are written from their answers.

Protected, covered by one `review-gate.md` (T003): the board schema step for `roles.skills`; three new
IPC commands (`skills_list`, `skills_consent_record`, `skills_consent_forget`) and the reshape of
`LaunchPreview` to carry the skill lines. The consent record is a `kv` row, which is not a schema
change; the review still reads its key and its stale rule.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings and the launch
modal.

**Primary Dependencies**: none new to the lockfile. `agent-runtime` has neither a YAML parser nor
`sha2` today (`crates/agent-runtime/Cargo.toml`); both are already in the workspace (`serde_norway` in
`block-engine`, `sha2` in `block-engine`), and T005 adds them to `agent-runtime` at the same versions.
`serde_norway`'s C-translated parser is the known gap `SECURITY.md` already names, and its reach grows
by the skill folders it now reads; T026 says so there.

**Storage**: board schema: `roles.skills TEXT` (a JSON array of names), one step at the next free
`SCHEMA_VERSION` (5 today, `crates/tervin-work/src/store.rs:53`; specs 002, 012 and 030 also want a
step, whichever lands first takes 6). Consent: a `kv` row keyed `skills.consent:<canonical root>`
holding `{ digest, at }`, read by the same `read_consent` logic as `state::consent_key`. No
`block-engine` schema change.

**Testing**: `crates/agent-runtime/tests/skill_discovery.rs` against temporary directories (real
files, real symlinks); `crates/tervin-work` store tests on a real board file; `crates/tervin-app/tests/task_launch.rs`
and a new `skills_consent.rs` against a real repository; `capability_surface.rs` for the new field;
one observation on a real `claude` behind `TERVIN_LIVE_CLAUDE=1`.

**Constraints**: the module has no write route and no process route (a scan test, as
`no_route_here_writes_or_runs_anything`); nothing from a skill folder is sent, copied or linked; a
host row with no citation claims nothing; a project skill is offered nowhere until consented.

**Scale/Scope**: one new module, edits to `instructions.rs` (shared bounds only if reused), `tervin-core`
capabilities, `tervin-work` model and store, `work.rs`, `commands.rs`, `lib.rs`, Settings and the
launch modal, two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Loadability is the weaker of "found in a documented directory" and "reported by the host"; an unconfirmed host claims nothing; the row says a host may load a project skill whatever Tervin decides. |
| II Real-thing testing | Pass | Real directories, real symlinks, a real board file; the prompt line observed on a real `claude` behind a variable, or written down as not observed. |
| III Consent | Pass | Consent is over a digest of every byte read, taken in the listing's read; a changed byte makes it `Stale`. |
| IV Gate integrity | Pass with required review | One board schema step, three new commands, one reshape: T003 before every `[REVIEW]` task. |
| VII One list | Pass | Host directories live in one table in `skills.rs`; Settings and the launch read it. |
| VIII Smallest change | Pass | Consent reuses the `Consent` enum and `kv`; the prompt line rides spec 005's composition in `launch_prompt`. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `skill_profile` in `crates/block-engine/src/spec_file.rs:103`, on
`Spec` (`crates/tervin-work/src/model.rs:86`), column at `store.rs:733`; `instructions::discover`
(`crates/agent-runtime/src/instructions.rs:420`), `readership` (`:231`), `InstructionKind` (`:108`),
`VERIFIED_AGAINST` (`:61`); `Consent { Unasked, Given, Stale }` (`crates/tervin-app/src/state.rs:2027`),
`consent_key` with `WORKSPACE_CONSENT_PREFIX` (`:2017`, `:2061`), `read_consent` (`:2072`),
`record_consent` (`:2092`), all over the `kv` table; `MAX_MEMBER_BYTES` (`workspace_dir.rs:96`);
`no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1903`); `Role` (`model.rs:344`) with no
skills; board `SCHEMA_VERSION` 5; `task_launch` (`work.rs:4087`) and `launch_prompt` (`work.rs:3794`);
`project_instructions` (`commands.rs:3554`) as the Settings precedent; the Claude stream init's
`skills` array in `claude_stream_sample.jsonl`, read by no adapter (`grep skills crates/agent-runtime/src/claude` is empty).

### Already built

- Nothing of US1 to US4. No module reads `SKILL.md`, no capability names skills, no Role or Task names
  one, no consent key exists for them.
- What it stands on is built: discovery's precedent (`instructions.rs`), the consent mechanism, the
  `kv` table, and the launch preview showing the whole composed prompt.

### Where the spec is wrong or stale

1. **`skill_profile` is not copied to a Task.** `work.rs:2129-2133` copies it to `SpecSummary`, the
   Specs list row, not to a `Task`. No launch reads it, as the spec says.
2. **Line numbers moved**: the Codex warning is at `codex/normalize.rs:1602`, `task_launch` at
   `work.rs:4087`, `no_route_here_writes_or_runs_anything` at `workspace_dir.rs:1903`.
3. **FR-008's choice is settled without a schema change.** Consent is already a `kv` row, not a
   column (`state::record_consent`), so project skill consent takes its own `kv` key and touches no
   `block-engine` table. A separate key, not the `.tervin/` record, because the bytes are different
   and a pull that changes a workflow must not make a skill stale, nor the reverse.
4. **FR-007 changes less than it says if a Task names no skills.** The spec leaves open whether a Task
   names its own; this plan's default is Role only (Q3), so only `roles` gains a column.
5. **The prompt line depends on spec 005.** Role instructions are not in the prompt today
   (`launch_prompt` writes "Role path: unavailable"); 005 T005 builds the composition this line joins.
6. **`.tervin/` now has six members**, `Dockerfile` added by spec 008 (`workspace_dir.rs:128-138`), and
   the route test scans four files. Neither changes this plan: `skills.rs` carries its own scan.
7. **Under spec 048**, Settings is one page; the list belongs in "Agent tools" (048 T089), and the
   per-Thread filter goes in the Thread inspector, which 048 keeps from the palette.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Skill list, problems, origin, consent sheet | Settings, Agent tools (048 T089) | 6 |
| Role skill picker | Settings, Advanced, Roles (048 T091; spec 005 T026) | 6 |
| Skill lines and unresolved names in the launch | `LaunchModal` (048 T067) | 4 |
| Per-Thread loadability | Thread inspector (`ThreadPanel.tsx`, 048 T097) | 7 |

## Open questions

Spec decisions, each with this plan's default:

- **Q1** Is consent that cannot stop a host loading a project skill worth asking for? Default: yes; it
  governs what Tervin writes into a prompt, and the row states the limit. T028.
- **Q2** `skill_profile`: retire it, or make it a named set of skills? Default: leave it as it is,
  unread, until a saved set is asked for. T029.
- **Q3** May a Task name skills of its own, or only inherit its Role's? Default: Role only; no Task
  column. T030.
- **Q4** Settings section or a panel beside the Thread? Default: Settings, with the filter in the
  Thread inspector. T031.

## Project Structure

### Documentation (this feature)

```text
specs/038-agent-skills/
├── spec.md
├── plan.md          # this file
├── research.md      # written by T001 and T002
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/src/skills.rs        # NEW: discovery, digest, host table
crates/agent-runtime/src/lib.rs           # pub mod skills
crates/agent-runtime/src/claude/          # read init's `skills` as "reported by the host"
crates/tervin-core/src/capability.rs      # `skills: CapabilityLevel`
crates/tervin-work/src/{model,store}.rs   # Role.skills, one schema step
crates/tervin-app/src/{commands,state,work,lib}.rs   # skills_list, consent, preview lines
crates/agent-runtime/tests/skill_discovery.rs   # NEW
crates/tervin-app/tests/{skills_consent,task_launch,capability_surface}.rs
ui/src/surfaces/settings/, ui/src/components/LaunchModal.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A research step before any parser | Host directories, frontmatter limits and prompt effect are all unverified | A table written from memory would be a capability claimed on configuration, which the honesty rule forbids |
