# Implementation Plan: Agent Skills

**Branch**: `wave-6-038-agent-skills` | **Date**: 2026-11-19 (first written 2026-11-15) | **Spec**: [spec.md](spec.md)

**Input**: `specs/038-agent-skills/spec.md`, checked against the tree at `4ee9e946`
(`origin/v3-p4-models`), after spec 048 (the redesign) finished and specs 012, 005, 001, 002, 030
and 054 merged. Research is in [research.md](research.md); the protected parts are planned in
[review-gate.md](review-gate.md) and their verdicts are in `reviews/`.

## Summary

A read-only module, `crates/agent-runtime/src/skills.rs`, beside `instructions.rs`, walks the
home and the project for skill folders in the directories its host table names, parses `name` and
`description`, keeps the rest of the frontmatter as text, counts `scripts/`, and takes a SHA-256
over every file in the same read (US1). The host table, `HOST_SKILL_DIRS`, is one row per host and
directory, each citing the vendor page read on 2026-11-19 or the observation taken that day; a
runtime with no row claims nothing (US2). A `skills` capability on every runtime is `Unsupported`
while no surface lists a skill, its reason naming the directories the table cites for that host;
it can rise to `Partial` only with a listing a person can see, and to `Supported` only once Tervin
reads a host's own report of its skills.

The protected half is three parts, reviewed in `review-gate.md`: **A**, `roles.skills` as one
column joining spec 012's unnumbered `tools` and `board_rules` under the development stamp;
**B**, a read-only `skills_list` command for a Settings group; **C**, consent to a project's
skills recorded in the workspace `kv` table against `Discovered::project_digest`, through one
`skills_consent` command. Each is built only under a GO. **Part C was taken out after round 2**
(below, "Review rounds"): no project skill is offered anywhere until it is revisited. **Parts A
and B were taken out after round 3**, at the cap: nothing protected is built.

**The launch half is blocked, not deferred here.** The line naming a Role's skills in the composed
prompt (US3, T019 to T021) joins spec 005's composition of the Role into `launch_prompt`, and 005
deferred that composition (its T004 and T005) at its review cap until issue #254 is closed, because
a task launch's whole prompt reaches the MCP and `ctl` readers through `disclosure::run_row`. A
skill line in the same prompt would ride the same channel. Nothing here composes a prompt.

Tervin runs, copies, links and sends nothing from a skill folder.

## What research settled (T001, T002)

- **The format**: `name` (1 to 64 Unicode lowercase alphanumeric characters and hyphens; no
  leading, trailing or doubled hyphen; equal to the folder's name) and `description` (1 to 1024
  characters) are required; `license`, `compatibility`, `metadata` and `allowed-tools` are
  optional. **Tervin's own rule is narrower**: a name it offers is `a-z`, `0-9` and single
  hyphens, because a name is what a launch would write into a prompt line; a folder outside that
  is a problem whose sentence says the rule is Tervin's (review round 1, A2; round 2, A-2).
- **The directories**: Claude Code reads `~/.claude/skills` and the project's `.claude/skills`;
  Codex reads `.agents/skills` in both places and, observed rather than documented, `~/.codex/skills`;
  Gemini CLI reads `.gemini/skills` and `.agents/skills` in both; Copilot CLI reads `~/.copilot/skills`,
  `~/.agents/skills` and the project's `.github/skills`, `.claude/skills` and `.agents/skills`.
  Muse, model endpoints and the generic terminal agents: not confirmed.
- **Precedence is not one rule**: Claude Code runs a personal skill over a project one; Gemini CLI
  the reverse; Codex lists both. Tervin draws both rows and states no winner.
- **Reports**: Claude Code's `init` event names the skills it found (observed on 2.1.328, with the
  project skill in `.claude/skills` and not the one in `.agents/skills`); Codex's app-server answers
  `skills/list` (observed on 0.169.0, reading `.agents/skills` and not `.claude/skills`). Tervin
  reads neither yet (T014, T035).
- **One prompt naming a skill made Claude Code load it**, once, on `haiku`. Not observed for any
  launch Tervin composes.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings.

**Primary Dependencies**: none new to the lockfile. `agent-runtime` gains `serde_norway` 0.9.42,
`sha2` 0.11.0 and `rustix` 1.1.4 (`fs`), each at the version `block-engine` pins. `serde_norway`'s
C-translated parser is the gap `SECURITY.md` already names, and its reach grows by the skill folders
it now reads (T026).

**Storage**: board (part A): `roles.skills TEXT NOT NULL DEFAULT '[]'` in the batch with no step,
the stamp left at the development 5 with 012's `tools` and `board_rules`; the landing commit that
numbers 012's step adds `skills` to the same `Upgrade::Shaped` step. Consent (part C): a workspace
`kv` row keyed `skills.consent:<canonical root>` holding `{ digest, at }`. No `block-engine`
schema change.

**Testing**: `crates/agent-runtime/tests/skill_discovery.rs` and `skills.rs`'s unit tests against
temporary directories (real files, real links, a real unreadable directory), one live observation
on a real `claude` behind `TERVIN_LIVE_CLAUDE=1`; part A on a real board file; part C against a
real git repository and a real `block_engine::Store`; DOM tests for the Settings group.

**Constraints**: `skills.rs` has no write, process or network route (its own scan test); nothing
from a skill folder is sent, copied, linked or run; a host row with no citation claims nothing;
a project's skill is offered nowhere until consented.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Loadability is "found in a directory this host is documented to read" or less; no capability is `Supported`; a problem row says a host may still load the folder; the consent row says a host may load a project skill whatever is decided. |
| II Real-thing testing | Pass | Real directories, links and modes; a real `claude` and a real `codex app-server` observed; a real board file; a real `git pull`. |
| III Consent | Pass | Consent is over a digest of every byte read, taken in the listing's read; a changed byte makes it `Stale`. |
| IV Gate integrity | Pass with required review | Parts A, B and C reviewed before they are built; the launch reshape is not built. |
| VII One list | Pass | `HOST_SKILL_DIRS` is the one list: the searched directories and every runtime's answer come from it. |
| VIII Smallest change | Pass | Consent reuses `Consent` and `kv`; one consent command, not two; the column joins 012's stamp rather than spending a number. |

## Spec claims checked against the tree

Verified by symbol at `4ee9e946`: `skill_profile` in `crates/block-engine/src/spec_file.rs:103`,
still stored and read by no launch; `instructions::discover` (`instructions.rs:420`), `readership`
(`:231`), `InstructionKind` (`:108`), `VERIFIED_AGAINST` (`:61`); `Consent` and
`WORKSPACE_CONSENT_PREFIX` (`crates/tervin-app/src/state.rs:2061-2100`), `consent_key` (`:2105`),
`read_consent` (`:2116`), `record_consent` (`:2136`), `forget_consent` (`:2154`);
`workspace_dir_consent` (`commands.rs:9555`); `project_instructions` (`commands.rs:3680`);
`MAX_MEMBER_BYTES` and `no_route_here_writes_or_runs_anything`
(`crates/block-engine/src/workspace_dir.rs:96`, `:2222`); board `SCHEMA_VERSION` 5
(`crates/tervin-work/src/store.rs:56`) with `roles.tools` and `board_rules` in the batch and no
step; `Role` (`crates/tervin-work/src/model.rs:333`) with no skills; `RoleDraft` and `save_role`
(`crates/tervin-app/src/work.rs:724`, `:3286`); `LaunchPreview` (`work.rs:4008`), `launch_prompt`
(`:4508`, still "Role path: unavailable"), `task_launch` (`:5290`); `Capabilities`
(`crates/tervin-core/src/capability.rs:99`).

### Already built

- Before this branch, nothing of US1 to US4.
- On this branch: discovery, the host table and loadability (T004 to T008, T012, T013), and the
  `skills` capability (T015).

### Where the spec is wrong or stale

1. **`skill_profile` is not copied to a Task.** It reaches the Specs list row only. No launch reads it.
2. **A skill's origin is a scope and a directory, not a host.** `~/.agents/skills` is read by Codex,
   Gemini CLI and Copilot CLI alike, so "the user's directory for a named host" cannot be said of
   it. A skill carries `scope`, `dir` and `read_by`, the runtimes whose rows cover the directory.
3. **Plugin skills are not discovered.** Claude Code's plugin skills sit wherever a plugin is
   installed, a manifest can add or replace a plugin's skill directories, and whether a plugin is
   enabled is a setting Tervin would have to interpret. That is spec 004's ground (plugin bundles);
   T036 is deferred to it. `SkillOrigin::Plugin` is not built.
4. **FR-008 is settled without a schema change**: consent is a `kv` row, as `.tervin/`'s is, under
   its own key, so a pull that changes a workflow does not make a skill stale, nor the reverse.
5. **FR-007 changes one table**: a Task names no skills of its own (Q3's default), so only `roles`.
6. **The prompt line depends on spec 005 T005, which is deferred** at 005's review cap until issue
   #254 is closed. T019 to T021 are blocked on it.
7. **FR-012 says `SURFACES` is twelve**; it is nine since spec 048. No surface is added either way.
8. **US2.3's "reported by the host" is a discovery report**, not a use: Claude Code's `init` array
   lists the skills it found, and a use is a `Skill` tool call. The capability cannot be
   `Supported` until Tervin reads one of them.
9. **Spec 048 is finished**, so every `[UI: after 048 phase N]` gate is open. The list is a
   "Skills" group in Settings, Agent tools; the Role picker is in Settings, Advanced, Roles
   (`ui/src/surfaces/settings/roles.tsx`); the per-Thread filter is in `ThreadPanel.tsx`.

## Where each interface task lands

| Slot | File | State |
|---|---|---|
| Skill list, problems, searched directories | `ui/src/surfaces/settings/skills.tsx`, a group under Agent tools | Deferred: part B taken out at round 3 |
| Consent sheet | the same group | Deferred: part C taken out at round 2 |
| Role skill picker | `ui/src/surfaces/settings/roles.tsx` | Deferred: part A taken out at round 3 |
| Skill lines and unresolved names in the launch | `ui/src/components/LaunchModal.tsx` | Blocked (T021) |
| Per-Thread loadability | `ui/src/components/ThreadPanel.tsx` | Deferred with part B |

## Open questions

Spec decisions, each with this plan's default, all `BLOCKED: owner` in tasks.md:

- **Q1** Is consent that cannot stop a host loading a project skill worth asking for? Default: yes;
  it governs what Tervin offers and names, and the row states the limit. T028.
- **Q2** `skill_profile`: retire it, or make it a named set of skills? Default: leave it stored and
  unread. T029.
- **Q3** May a Task name skills of its own? Default: no; a Task inherits its Role's. T030.
- **Q4** Settings group or a panel beside the Thread? Default: Settings, with the per-Thread filter
  in the Thread inspector. T031.

## Project Structure

```text
specs/038-agent-skills/
├── spec.md
├── plan.md          # this file
├── research.md      # T001, T002
├── review-gate.md   # T003
├── reviews/         # one file per round
└── tasks.md

crates/agent-runtime/src/skills.rs              # discovery, digest, host table, loadability, capability
crates/agent-runtime/tests/skill_discovery.rs   # real directories; one live claude observation
crates/tervin-core/src/capability.rs            # `skills: CapabilityLevel`
crates/agent-runtime/src/{claude,codex,acp,local,muse}/  # each adapter declares `skills`
crates/tervin-work/src/{model,store}.rs         # part A
crates/tervin-app/src/{commands,state,work,lib}.rs        # parts A, B, C
crates/tervin-app/tests/skills_consent.rs       # part C
ui/src/surfaces/settings/{skills,roles}.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A research step before any parser | Host directories, frontmatter limits and prompt effect were unverified | A table written from memory would be a capability claimed on configuration |
| A project's links refused, the user's followed | A project arrives with a clone; skill installers link into the home as a matter of course | Following both reads outside a clone; refusing both hides the skills most people install |

## Review rounds

Recorded per round under `reviews/`, with what each part's findings changed in `review-gate.md`.

- **Round 1**: A, B and C NO-GO. Every finding answered in the gate; the discovery findings
  built, each with a test.
- **Round 2**: A, B and C NO-GO. A and B go to round 3 with their findings answered.
- **Round 3**: A and B NO-GO, at the cap. **Both taken out.** Their open findings, recorded here
  as the cap asks:
  - *A, round 2's A-1 (P2), still open in the task order*: the required draft field and the
    editor's support for it have to land in one commit; tasks.md had them in T018 and T022. A
    revisit plans them as one task.
  - *A (P1), an older editor overwrites a newer save*: true of every Role field today, issue #292.
    A revisit needs the save to refuse a draft written against an older row before a list of
    skills is worth storing.
  - *B, B-2 (P2), a read error before the budget is debited*; *B-3 (P1), a user directory inside
    the project listed with user scope*; *the home link (P1), a user directory that resolves into
    the project listed a second time as the user's*; *B-5 (P2), a relative home*: discovery's, and
    answered in the built module, each with a test
    (`a_home_link_into_the_project_does_not_list_a_project_skill_as_the_users`, the scope
    assertions in `a_committed_link_at_a_users_directory_inside_the_project_is_not_followed`).
  - *B (P2), the listing's byte bound is per scope while the gate said per listing*: the module
    says per scope; a revisit's gate says so.
  - *B (P2), the window drops the `inside_project` state, and keeps the previous project's skills
    after a project switch*: both in the Settings group, which was drafted and not committed. A
    revisit draws every state and reads again when the project changes.
- **What is built, therefore**: discovery, loadability and the `skills` capability, which is
  `Unsupported` on every runtime because no surface lists a skill; its reason names the
  directories the table cites for that host.
- **Part C taken out after round 2.** Its findings, recorded here as the cap asks:
  - *C-1 (P1), consent to bytes not shown.* The sheet listed a script by path and size and the
    grant covered its bytes; the `SKILL.md` body after the fence was not shown at all. Before
    consent is revisited, someone has to decide what a sheet must show of a script, a reference
    and a binary asset, and whether a folder holding something that cannot be shown can be
    consented to at all. That is put to the owner beside Q1 (T028).
  - *C-2 (P1), a folder Tervin cannot look into read as absent*; *C-3 (P1), a `SKILL.md` directly
    in a skills directory skipped*; *C-5 (P2), one budget shared by both scopes*: answered in
    discovery, which is built (`a_folder_tervin_cannot_look_into_is_named_and_the_listing_is_not_whole`,
    `a_skill_md_directly_in_a_skills_directory_is_named`,
    `the_users_files_cannot_push_a_projects_out_of_the_listing`).
  - *C-4 (P1), a lossy canonical key*: true of `.tervin/`'s `consent_key` today; issue #289.
  - *C-6 (P2), a picker offering after consent lapsed*: no project skill is offered (part A).
  - *C-7 (P2), a grant finishing after a withdrawal*: true of `workspace_dir_consent` today;
    issue #290.
  - Round 1's C1 to C6 are answered in the gate as round 2 read it; that text is kept there for
    the revisit.
