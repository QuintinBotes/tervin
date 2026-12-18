# Feature Specification: Agent Skills are found, listed with where each came from, named on a Task or a Role, and consented to by their bytes

**Feature Branch**: `038-agent-skills`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14: every unbuilt feature captured as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md`, gap 2 and the "Files" row of its ways-in table: "Reads `SKILL.md` folders ... lists, diffs, records consent over the bytes. The agent's host executes."

## Context

**What a skill is.** The open format at agentskills.io: a folder holding `SKILL.md`, whose YAML frontmatter carries `name` and `description`, with optional `scripts/`, `references/` and `assets/` beside it. The frontmatter's further optional fields and its length limits were not re-read for this spec and are unverified; the plan reads the specification before a parser is written.

**What the tree has.** Nothing reads a `SKILL.md`. `grep -ri skill` over `crates/*/src` finds three things, none of them this:

- `skill_profile`, an optional string in a Spec's frontmatter (`crates/block-engine/src/spec_file.rs:103`), stored on the Spec (`crates/tervin-work/src/model.rs:85-86`, column at `store.rs:733`) and copied to a Task at `crates/tervin-app/src/work.rs:2107-2111`. In `ui/src` it appears as a type field (`lib/api.ts:4518`) and in test fixtures only; no launch reads it that this spec found.
- One Codex warning string in a test (`crates/agent-runtime/src/codex/normalize.rs:1380`).
- Claude Code's stream init carries a `skills` array, empty in the one fixture (`crates/agent-runtime/tests/fixtures/claude_stream_sample.jsonl`). No adapter reads it.

**The two precedents this follows.**

- *Reading what the ecosystem already writes, where it is.* `crates/agent-runtime/src/instructions.rs` discovers `AGENTS.md`, `CLAUDE.md` and six other kinds (`InstructionKind`, `:108`) under a project root and a home passed as arguments (`discover`, `:420`), and `readership` (`:231`) says which runtime obeys which file. `block-engine` does not depend on `agent-runtime`, and `workspace_dir.rs:64-69` says the surface that shows both composes them.
- *Consent over bytes.* `Workspace::digest` is a SHA-256 over the file contents the listing was read from, taken in the same read (`crates/block-engine/src/workspace_dir.rs:168-184`, `:494`). `state::record_consent` stores the digest beside the answer (`crates/tervin-app/src/state.rs:2092`), and `Consent` is `Unasked`, `Given` or `Stale` with no `Declined` (`:2027-2045`). `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1785`) fails the build if a write or a process route appears in the parsers.

**What a launch is made of.** A `Role` carries `instructions`, `handoff_rules` and `subagent_policy` (`crates/tervin-work/src/model.rs:342-390`) and names no skills. `LaunchConfig` (`crates/agent-runtime/src/runtime.rs:223`) has `prompt`, `attachments`, `model`, `effort`, `permission_mode`. `task_launch` is at `crates/tervin-app/src/work.rs:4050`.

**Unverified, and the plan settles each before code.** Which directories each host loads skills from. This spec assumes `~/.claude/skills/`, `<project>/.claude/skills/` and skills inside installed Claude Code plugins for Claude Code, and a Codex location not confirmed here; none was checked against vendor documentation on 2026-11-14. Whether any host reports, in its event stream, that a skill was loaded.

**Related.** Spec 004 (plugin bundles inspected and consented, never run) shares the consent shape. Spec 026 (stack) names skill-carrying plugins.

## User Scenarios & Testing

### User Story 1 - Every skill on this machine and in this project is listed with where it came from (Priority: P1)

A person opens Settings and sees one row per skill: its name, its description, the folder it was read from, and its origin in words (the user's own directory for a named host, a named plugin, or this project). A folder that could not be parsed is a row that says why.

**Independent Test**: `crates/agent-runtime/tests/skill_discovery.rs` against a temporary home and project: `a_skill_is_listed_with_the_directory_it_was_read_from`, `a_skill_md_without_a_name_is_reported_and_not_listed_as_a_skill`, `two_skills_with_one_name_are_both_listed_and_neither_wins`. A Settings DOM test: `each_skill_row_says_which_host_or_project_it_came_from`.

**Acceptance Scenarios**:

1. **Given** `SKILL.md` folders under the user's directory for one host and under the project, **When** Settings opens, **Then** each is a row with name, description, path and origin, and nothing was written or run to produce the list.
2. **Given** a `SKILL.md` with no frontmatter or no `name`, **Then** it appears under problems with the file's path and the missing field, and is offered nowhere a skill can be named.
3. **Given** the same name in the user's directory and in the project, **Then** both rows are drawn and each says the other exists. Tervin does not say which one a host will pick unless the host's documented precedence was confirmed in the plan.
4. **Given** a skill folder containing `scripts/`, **Then** the row says how many files are under `scripts/` and that Tervin runs none of them.
5. **Given** no skill anywhere, **Then** the list says "No skill found" and names the directories it looked in.

### User Story 2 - A Thread's host says which skills it can load, and Tervin says how it knows (Priority: P1)

The same list, filtered to one host. The claim is the weaker of two: "in a directory this host is documented to read" is `Partial` with that note; "the host reported loading it" is said only where an event carried it.

**Independent Test**: `crates/agent-runtime/tests/skill_discovery.rs`: `a_skill_in_one_hosts_directory_is_not_claimed_loadable_by_another`. `crates/tervin-app/tests/capability_surface.rs`: the new capability row passes `every_capability_a_runtime_declares_absent_says_why`.

**Acceptance Scenarios**:

1. **Given** a skill under one host's directory only, **When** a Thread on a different host is inspected, **Then** the skill is listed as not loadable by that host with the reason "not in a directory this host reads".
2. **Given** a host whose skill directories were not confirmed, **Then** its row reads "Tervin has not confirmed where this host loads skills from" and no skill is claimed for it.
3. **Given** a host whose stream names the skills it loaded, **Then** those are marked "reported by the host"; all others stay "found on disk".

### User Story 3 - A Task or a Role names skills, and the launch says what became of each name (Priority: P2)

A Role or a Task carries a list of skill names. At launch Tervin checks each against the chosen host's list and writes one sentence into the composed prompt naming the skills the Role asks for. It copies no file and changes no host configuration.

**Independent Test**: `crates/tervin-work` store test: `a_role_keeps_the_skills_it_names_across_a_reopen`. `crates/tervin-app/tests/`: `a_launch_naming_a_skill_the_host_cannot_load_says_so_before_it_starts`, `attaching_a_skill_writes_nothing_under_any_host_directory`.

**Acceptance Scenarios**:

1. **Given** a Role naming two skills the host can load, **When** a Task launches as that Role, **Then** the composed prompt carries one line naming both, and the launch sheet lists them.
2. **Given** a Role naming a skill the host cannot load, **Then** the launch sheet says which and why before launch; the person may launch anyway, and the Run records that the name was unresolved.
3. **Given** a launch, **Then** no file under any host's skill directory was created, changed or linked.

### User Story 4 - A project's skills are off until their bytes are consented to, and asked again when they change (Priority: P2)

Skills that arrive with `git clone` are another author's instructions and scripts. Tervin cannot stop a host from loading them from the project directory, so the consent governs what Tervin does: naming them in a prompt and offering them on a Role.

**Independent Test**: `crates/agent-runtime/tests/skill_discovery.rs`: `a_changed_byte_in_a_script_changes_the_digest`. `crates/tervin-app/tests/`: `a_project_skill_is_not_named_in_a_prompt_until_its_bytes_are_consented`, `a_pull_that_rewrites_a_skill_makes_its_consent_stale`.

**Acceptance Scenarios**:

1. **Given** a project skill with no consent, **Then** its row reads "not consented" and it cannot be attached; the consent sheet lists every file in the folder with its size.
2. **Given** consent was given and one byte of `scripts/run.sh` changes, **Then** the state is `Stale`, the row says the bytes differ from the ones consented to, and attaching is off again.
3. **Given** the host can load the project skill regardless of consent, **Then** the row says so in words: "This host may load it from the project whatever is decided here."

### Edge Cases

- A skill folder that is a symbolic link out of its root: reported by name and not read, as `.tervin/` does (`workspace_dir.rs:51-62`).
- A `SKILL.md` over the size bound, or a folder over the file bound: named as over it and not read; the digest covers that it was skipped.
- A plugin directory with hundreds of skills: the walk stops at its bound and the list says it is partial.
- The home directory is unreadable: the user-scope section says so; project skills still list.
- A skill deleted between listing and launch: the launch sheet reports it as unresolved.

## Requirements

### Functional Requirements

- **FR-001**: Discovery is one module, `agent_runtime::skills`, beside `instructions.rs`, taking `project_root` and `home` as arguments. It is named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`).
- **FR-002**: The module reads and parses only. A test of the shape of `no_route_here_writes_or_runs_anything` scans its source and fails on a write route or a process route.
- **FR-003**: Each discovered skill carries name, description, folder path, origin (`User { host }`, `Plugin { host, plugin }`, `Project`), the count of files under `scripts/`, and a SHA-256 over every file read in the folder, taken in the same read as the listing and keyed by paths relative to the folder.
- **FR-004**: Bounds, each a constant with its reason in the plan: files read per skill folder, bytes per file, skills per root, depth. The spec proposes reusing `MAX_MEMBER_BYTES` (256 KiB, `workspace_dir.rs:96`) for `SKILL.md` because it is the same kind of hand-written document; the others are unproposed.
- **FR-005**: Per-host loadability is a table in the module, one row per host, each row citing the vendor page it was read from and the date, in the form of `VERIFIED_AGAINST` (`instructions.rs:61`). A host with no confirmed row claims no skill.
- **FR-006**: A capability row for skills per runtime: `Supported` only where the host was observed reporting a loaded skill; `Partial` with a note where Tervin found files in a documented directory; `Unsupported` with what to do instead otherwise.
- **FR-007**: `Role` and `Task` gain a list of skill names. This changes the board's SQLite schema in `tervin-work` (schema 5 today); a plan and an adversarial review are required before the migration is written.
- **FR-008**: Consent for project skills is recorded per project against the digest, using the `Consent` states already in `state.rs`. Whether it shares the `.tervin/` record or has its own key is the plan's to decide; if it adds a column or table to `block-engine`'s SQLite schema, a plan and an adversarial review are required first.
- **FR-009**: New IPC commands (list skills, record and withdraw consent) are a change to the command surface in `tervin-app`; a plan and an adversarial review are required first, and each has an `invoke()` caller (`ipc.registered.test.ts`).
- **FR-010**: Tervin never executes a file in a skill folder, never copies or links a skill into a host's directory, and never sends a skill's contents anywhere. A launch names skills; the host loads them.
- **FR-011**: `skill_profile` is left as it is. Whether it is retired, or resolves to a named set of skills, is a decision below.
- **FR-012**: No surface is added. The list is a section of Settings, so `SURFACES` stays at twelve.

### Key Entities

- **Skill**: name, description, folder, origin, script count, digest, problems.
- **Skill origin**: user directory of a named host, a named plugin of a named host, or the project.
- **Loadability**: per host and skill, one of reported by the host, found in a directory the host is documented to read, not in such a directory, or not confirmed.
- **Skill consent**: project root, digest, when; `Unasked`, `Given`, `Stale`.

## Success Criteria

- **SC-001**: Discovery over a fixture home and project of 50 skills creates, modifies and executes nothing, checked by comparing the tree before and after.
- **SC-002**: Changing any one byte of any file in a consented project skill makes its consent `Stale`.
- **SC-003**: No row says a host can load a skill unless the module's table cites where that was read.
- **SC-004**: A launch with attached skills leaves every host skill directory byte-identical.

## Assumptions

- The agentskills.io format is stable enough to parse `name` and `description`; other frontmatter fields are kept as unparsed text and shown, not interpreted.
- Hosts load skills from their own directories without Tervin's help. If a host needs a flag or a setting to enable a skill, passing it is a later spec.
- Naming a skill in the composed prompt is enough for a host that has it; this has not been observed and the first task of the plan is to observe it on one host.

## Decisions for the owner

- Whether consent that cannot stop the host from loading a project skill is worth asking for. This spec says yes, because it governs what Tervin itself writes into a prompt, and the row states the limit.
- `skill_profile`: retire it, or make it the name of a saved set of skills.
- Whether a Task may name skills of its own or only inherit its Role's.
- Settings section or a panel beside the Thread. This spec says Settings first, with the per-Thread filter in the Thread inspector.
