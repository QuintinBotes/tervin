# Review gate: Agent Skills (T003)

**Written**: 2026-11-19, against `4ee9e946` (`origin/v3-p4-models`) plus this branch's
`agent_runtime::skills` (`crates/agent-runtime/src/skills.rs`, tested in
`crates/agent-runtime/tests/skill_discovery.rs`).

`CLAUDE.md` requires a written plan and a Codex review before the board's SQLite schema or the
IPC command surface changes. This file is that plan. The read-only discovery module is not a
protected surface and is built; the review reads it because two of the parts below serve it.

Three parts, each answered GO or NO-GO on its own. At most three rounds per part; a part with no
GO after round 3 is taken out and its tasks are deferred with the findings. The launch half
(the prompt line and the `LaunchPreview` reshape, T019 to T021) is **not** in this review: it
rides on spec 005's composition of the Role into the launch prompt, which 005 deferred at its
own review cap until issue #254 is closed, so there is no prompt line to review yet.

## Part A. The board schema: `roles.skills` (T017, T018, T022)

**What changes.** A Role names the skills it asks for. One column on `roles` in the board's own
file (`crates/tervin-work/src/store.rs`), beside spec 012's `tools`:

```sql
skills TEXT NOT NULL DEFAULT '[]'   -- a JSON array of skill names, in the order the person chose
```

**How it relates to spec 012's unnumbered additions.** 012 put `roles.tools` and the
`board_rules` table into the `CREATE` batch with no `UPGRADES` entry and kept `SCHEMA_VERSION` at
5, the development stamp, because the next number is fixed when the first of the specs that want
one lands (012 plan.md, part A, "Round 3, at the cap"). This column joins them under the same
stamp and the same rule, and adds no number of its own:

1. The batch's `CREATE TABLE IF NOT EXISTS roles` gains `skills` after `tools`. A fresh file is
   created holding it.
2. A file an earlier build stamped 5 returns from `migrate` before the batch and has no
   `skills` column. `role_from_row` reads a missing column as an empty list (the arm 012 wrote
   for `tools`: `rusqlite::Error::InvalidColumnName`), and `save_role` adds the column with
   `add_column_if_missing(&tx, "roles", "skills", "TEXT NOT NULL DEFAULT '[]'")` inside its
   immediate transaction, after `refuse_a_later_stamp` and beside the `tools` call, before it
   writes. Both are `shortcut:` comments naming the landing step.
3. **The landing step.** Whichever commit raises the stamp to the next free number writes the
   `Upgrade::Shaped` step 012 planned (repeat `CREATE TABLE IF NOT EXISTS roles` at its schema-5
   shape, then `add_column_if_missing` for `tools`), and adds the same call for `skills`. It then
   deletes both shortcuts in both places. `add_column_if_missing` finds the column already there
   on a file a development build saved a Role to, so the step is correct on all three shapes a
   file stamped 5 can have: no `tools` and no `skills`; `tools` only (a 012 build saved a Role);
   both. This plan writes that sentence into the comment above `SCHEMA_VERSION` so the landing
   commit cannot miss it.
4. An older build at 5 meets the column the way 012's item 4 says a pre-tools build meets
   `tools`: its `save_role` upsert names no `skills`, so it leaves the column as it found it, and
   a Role it inserts takes `'[]'`, which is that build's own meaning of a Role (it names none).
5. Every read and write of `roles` already reads the stamp first in its own transaction (012,
   part A1, item 4). Nothing here changes that.

**The model.** `Role.skills: Vec<String>` and `RoleDraft.skills: Vec<String>`. **Required on
the draft, with no `#[serde(default)]`** (round 1, A1): an omitted field and an empty list mean
different things for an existing Role, and a default would let a draft that never mentioned
skills erase them. `tools` is required for the same reason. A draft without `skills` fails to
deserialize and saves nothing. `save_role` in `crates/tervin-app/src/work.rs` checks the draft's
list before it builds the Role, and refuses the save naming the first offender:

- each name passes `agent_runtime::skills::name_rule`, public for this, the rule a folder is held
  to: 1 to 64 characters of `a-z`, `0-9` and `-`, no leading or trailing hyphen, no `--`.
  **This is Tervin's rule and narrower than the specification**, which allows Unicode lowercase
  letters (round 1, A2); every sentence that applies it says so. A name is what a launch would
  write into a prompt line, and a line is no place for whatever characters a stranger typed;
- no name twice;
- at most 32 names, a constant with its reason (a Role naming more than a host's whole catalog
  budget holds is a list nobody chose by hand; Codex's budget is "8,000 characters" and a skill's
  listing is about 100 tokens).

A name is **not** checked against the skills on disk at save. A skill can be deleted after a
Role names it, so the launch has to report an unresolved name anyway (spec US3.2), and a save
refused because a folder moved would lose what the person typed.

**The editor reads and writes it in the same change** (round 2, A-1). `RoleDraft.skills` is
required, so the existing form has to send it from the commit the field lands in, or every
ordinary save of a Role (a colour change) would fail to deserialize. `roleFromForm`
(`ui/src/surfaces/settings/useSettings.ts`) carries the Role's stored list through unchanged, and
a new Role starts with none. `api.Role` and `api.RoleDraft` gain `skills: string[]`.

**What reads it.** Only the Roles editor (T022): a picker over `skills_list` offering parsed
skills **from the user's own directories only**. Part C, consent to a project's skills, is taken
out of this review (below), so no project skill is offered anywhere; the picker says "A project's
skills are not offered: consent to their bytes is not built." A stored name not on disk now is
drawn as "not found". No launch reads the list: the line in the prompt is T020, blocked with
spec 005's composition. The editor says so: "Named on this Role. Not written into a launch prompt
yet."

**A name on a Role is not consent** (round 1, C5; round 2, C-6). The picker offers from the
`skills_list` it read when it opened, and `role_save` checks syntax only. With no project skill
offered, nothing a picker stores can stand for a consent. T020, when it is unblocked, re-reads
discovery at launch and writes a name into the prompt only for a skill it can resolve then; a
project skill needs part C, revisited, before it can be one of those.

**Tests first, against a real board file** (`crates/tervin-work/src/store.rs`):
`a_role_keeps_the_skills_it_names_across_a_reopen`;
`a_board_file_before_the_skills_column_reads_every_role_as_naming_none` (a real file built at the
schema-5 shape without `tools` or `skills`, stamped 5, a Role row inserted by hand: `roles` reads
it with `skills: []` and `tools` all six; then a save adds the column, and a reopen reads the
saved list); `a_file_a_012_build_saved_to_gains_skills_at_its_next_save` (the shape with `tools`
and without `skills`). In `crates/tervin-app/src/work.rs`'s tests:
`a_role_naming_a_skill_outside_tervins_rule_is_refused_by_name`,
`a_role_naming_one_skill_twice_is_refused`, `a_draft_without_skills_is_refused_and_erases_nothing`.
In `ui/src/surfaces/settings/settings.roles.dom.test.tsx`:
`saving_a_roles_colour_keeps_the_skills_it_names` and
`the_picker_offers_the_users_own_skills_and_no_project_skill`.

**Same commit**: ARCHITECTURE.md's paragraph on a Role's `tools` gains `skills`; CLAUDE.md's "at
schema 5" is unchanged, because the stamp is.

## Part B. IPC: `skills_list` (T009, T011)

**The command.** `#[tauri::command] pub async fn skills_list(state) -> Result<SkillsView>` in
`crates/tervin-app/src/commands.rs`, beside `project_instructions`, which it copies in shape:
`blocking`, the open project's root from `state.project_root()`, `dirs::home_dir()` with `/` as
the fallback `project_instructions` already uses. Registered in `generate_handler!` in
`crates/tervin-app/src/lib.rs`; its first caller, `skillsList()` in `ui/src/lib/api.ts` read by the
Settings section, lands in the same commit.

```rust
pub struct SkillsView {
    pub discovered: agent_runtime::skills::Discovered,   // skills, problems, searched, project_digest
    pub hosts: &'static [agent_runtime::skills::HostDir], // the table, with its citations
    pub project_root: String,                              // abbreviated, as project_instructions
}
// Part C adds `consent: Consent` and `project_key: String` (the canonical absolute root).
// Part B is built without them if B has a GO and C does not.
```

**What crosses to the window**, and nothing else: for each skill, its name, description,
absolute folder, scope, skills directory, the runtimes whose rows cover that directory, every
file's relative path and size, the count under `scripts/`, the frontmatter text between its
fences (at most the 256 KiB a `SKILL.md` may be), and the digest; for each problem, the folder
and the sentence; for each searched directory, its absolute path and state. **No file's contents
beyond the frontmatter**: not the `SKILL.md` body, not a script, not a reference.

**What it does not do.** It writes nothing, runs nothing and sends nothing: discovery has no
write or process route (`no_route_here_writes_or_runs_anything`), and the command adds none. The
view is not on any path to the MCP server or `tervin ctl`: neither reads `skills_list`, and
`disclosure.rs` is unchanged. Nothing about it leaves the machine.

**Bounds** are discovery's, each a constant with its reason in `skills.rs`: 256 KiB per
`SKILL.md`, 8 MiB per other file (hashed while read, never held), 512 files and 6 levels per
folder, 256 skill folders and 2,000 entries of any kind per directory, and **64 MiB read across
the whole listing** (round 1, B1). Past an entry bound the directory is `Partial`; past the byte
budget each folder left is a problem saying so.

**Links and hidden entries.** A project's links are refused and named, at `.claude`, at
`.claude/skills`, at a folder, at `SKILL.md` and at any entry inside; the user's own are followed
(module header). A hidden entry is skipped only in the user's directories, where `.system` and
`.trash` are a host's; in a project a hidden link is named like any other (round 1, B2). **A user
directory that resolves inside the open project** (a home opened as a project) is not read as the
user's at all: its state is `inside_project`, and the project's pass reads it by the project's
rules, so a committed link is never followed by the user pass (round 1, B2).

**Names that are not UTF-8.** A folder or file name that is not UTF-8 makes the folder a problem
(round 1, C1: two such names can read as one), and every path in the view serialises lossily, so
one such path cannot fail the whole answer (round 1, B3).

**Host claims.** The table no longer has a Codex row for `~/.codex/skills`: it was observed, is
undocumented, and moves with `CODEX_HOME`, which the row could not follow (round 1, B4). A folder
named `synced`, or one starting `anthropic-skills`, is not claimed for Claude Code, which
documents both as reserved in its personal and project locations (round 1, B4).

**Round 2's answers, in discovery.** B-1: a skill folder's walk counts every entry,
directories included, against 2,000, so a folder of empty directories is a problem before it is
queued whole. B-2: every byte read is taken from the budget, including a read then refused for
growing past its bound. B-3: whether a user directory lies inside the project is decided on its
path *before* any link in it is followed (the canonical home joined with the relative directory);
such a directory is read by the project's rules, so a committed link at `.claude/skills` is
refused by the user pass too, and a user-only directory inside the project (`.copilot/skills` in
a home opened as a project) is read rather than passed over; only a directory that is also one of
the project's own is not read twice. B-4: only `synced` and `anthropic-skills` exactly are
withheld from Claude Code's claim; `anthropic-skills-x` is Claude Code's. B-5: the command passes
`std::path::absolute(project_root)`, so every path it returns is absolute even for a project root
stored relative. And from part C's findings, because they are discovery's: each scope has its own
byte budget, so the user's files cannot push a project skill out (C-5); a folder whose `SKILL.md`
cannot be looked at is a problem, not an absence (C-2); a `SKILL.md` lying directly in a skills
directory, which Gemini CLI loads, is a problem naming it (C-3).

**The frontmatter** is parsed and shown exactly as written between the fences, trailing lines
included, and a description is counted as written: 1 to 1,024 characters, not all blank (round
1, B5).

**Also crossing** (round 1, B6, P3): each problem's and each searched directory's `scope`, an
unreadable directory's `detail` (an error kind, or the refused link named relative to the
project), and `project_whole` (part C).

**Tests**: the discovery tests above, against real directories; in `commands.rs`'s tests,
`the_skills_view_carries_no_file_body` (a `SKILL.md` body and a script holding a marker string:
the serialised view does not contain it); a DOM test of the section (T010).

## Part C. IPC and storage: consent to a project's skills (T023, T024, T025)

**Taken out after round 2, not sent to round 3.** Round 2 found four P1s in it (`reviews/round2.md`,
C-1 to C-4), and C-1 is a question of design rather than of mechanism: the sheet showed a file's
path and size, the grant covered its bytes, and a consent to bytes the person was not shown is not
consent to bytes. Answering it means deciding what a consent sheet must show of a script, a
reference and a binary asset, which is the owner's question as much as the plan's, and a third
round spent on more mechanism around an unsettled answer is the round the cap exists to save.
C-2, C-3 and C-5 were discovery's and are answered there (part B). C-4 (a lossy canonical key)
and C-7 (a grant finishing after a withdrawal) are true of `.tervin/`'s consent as it stands and
are filed as issues #289 and #290. C-6 is answered in part A by offering no project skill. Its tasks are
deferred in tasks.md with these findings, and plan.md records them. What follows is the plan as
round 2 read it, kept for the revisit.

**The record.** A `kv` row in the workspace store (no table, no column, no `block-engine` schema
change), keyed `skills.consent:<canonical project root>` and holding `{ digest, at }`, the shape
`ConsentRecord` already has. Its own key rather than `.tervin/`'s, because the bytes are
different: a pull that rewrites a workflow must not make a skill stale, nor the reverse.

`state.rs` generalises rather than copies: `consent_key`, `read_consent`, `record_consent` and
`forget_consent` gain a `prefix` through `*_under(prefix, ...)` functions, and the four existing
functions keep their signatures and call those with `WORKSPACE_CONSENT_PREFIX`, so no existing
caller changes. `SKILLS_CONSENT_PREFIX = "skills.consent:"` sits beside it.

**The command.** `#[tauri::command] pub async fn skills_consent(state, project: String,
granted: bool, digest: String) -> Result<SkillsView>`, the shape of `workspace_dir_consent` with
one more argument. `project` is `SkillsView::project_key`, the canonical absolute root the list
was read from; the command refuses with `project_changed`, granting or withdrawing nothing, when
the window's project is not that one now (round 1, C3). To grant, it runs discovery again and
refuses with `skills_changed` ("A skill in this project changed while you were reading it.
Nothing was consented to; the list has been read again.") when the project digest is not the one
the person was shown, and with `skills_incomplete` when `project_whole` is false (below); it
records the digest from that same read. To withdraw, it deletes the record whatever the files
say. One command rather than two, as `.tervin/` has (round 1, C6: tasks.md now says one).

`SkillsView` gains `consent: Consent` and `project_key: String`.

**The rules.** `Stale` acts as `Unasked` for anything that acts on it. The digest is
`Discovered::project_digest`: every project directory's state, every project skill's digest and
every project problem, keyed by path relative to the project root, and nothing of the user's
(`a_users_skill_does_not_move_the_project_digest`). A refused link's `detail` names it relative
to the project, so two paths to one checkout read one digest (round 1, C4).

**Consent can be given only to a whole listing** (round 1, C2). `Discovered::project_whole` is
true when no project directory is `Partial` or `Unreadable` and the project has no problem at
all; only then does the digest cover every byte of every skill folder in the project
(`a_changed_byte_in_a_script_changes_the_digest`). While it is false the grant is refused with
`skills_incomplete` and the sheet says which folders stop it, so a 257th skill, a folder over a
bound or a file Tervin could not read can never sit outside a grant. A listing that becomes
partial after a grant changes the digest (its state word or its problems are in it), so the
grant reads `Stale`.

**What consent enables in this build.** One thing: the Roles editor offers a project skill only
under `Given` (Part A). The launch line that would also read it is blocked (T020). The row says
the limit in words: "This host may load it from the project whatever is decided here." Consent
governs what Tervin offers and, later, what it names in a prompt; it cannot stop a host.

**Tests first**, in a new `crates/tervin-app/tests/skills_consent.rs` against a real temporary git
repository and a real `block_engine::Store`:
`a_project_skill_consent_is_given_for_the_bytes_it_was_shown`,
`a_changed_byte_in_a_script_makes_consent_stale`,
`a_pull_that_rewrites_a_skill_makes_its_consent_stale` (a real `git pull` from a second clone),
`consent_to_skills_and_consent_to_tervin_dir_are_independent`,
`a_consent_recorded_against_a_digest_no_longer_on_disk_is_refused`,
`forgetting_consent_returns_to_unasked`.

## Findings and resolutions

**Round 3** (`reviews/round3.md`): A and B NO-GO, at the cap. **Both are taken out**, as part C was
after round 2; plan.md, "Review rounds", records every open finding, and tasks.md defers their
tasks. Nothing under A or B is built: no `skills_list`, no Settings group, no `roles.skills`. The
findings that were discovery's are answered in the built module (a home link into the project, a
user directory inside the project listed as the project's, a read that fails still paying the
budget, absolute paths), each with a test. The P1 against part A, an editor holding an older copy
of a Role overwriting a newer save, is true of every Role field today and is issue #292.

**Round 2** (`reviews/round2.md`): A, B and C NO-GO. A-1 (the editor sends `skills` from the
same change) and A-2 (plan.md and research.md now call the name rule Tervin's) are answered in
part A and the two documents. B-1 to B-5, and C-2, C-3 and C-5, are answered in discovery, each
with a test in `skill_discovery.rs` (part B, "Round 2's answers"). Part C is taken out (its own
section says why). Round 3 reviews A and B only.

**Round 1** (`reviews/round1.md`): A, B and C NO-GO. Every finding is answered above, at the
place it changed: A1 (the draft's `skills` is required), A2 (the name rule is Tervin's and says
so), B1 (an entry bound and a listing byte budget), B2 (a user directory inside the project; a
hidden link in a project), B3 and C1 (names that are not UTF-8), B4 (no `~/.codex/skills` row;
Claude Code's reserved names), B5 (frontmatter as written; description counted as written), B6
(the crossing list), C2 (consent only to a whole listing), C3 (the project named in the call),
C4 (a link named relative to the project), C5 (a name on a Role is not consent; the launch
re-reads), C6 (one command, in tasks.md too). Built in discovery, which is not protected, with a
test per finding in `crates/agent-runtime/tests/skill_discovery.rs` and `skills.rs`.

## Revisit, 2026-12-17 (branch `feat-skills`, against `3d75f993`)

The owner's rule of 2026-12-10 replaces the three-round cap with one review of the built diff,
and an earlier NO-GO no longer stops a part: its real findings are fixed and it is built. What
held each part out has moved since round 3:

- **Part A's P1** (an older editor overwrites a newer save) is closed by #292:
  `Board::save_role_over` merges field by field against the Role as the editor opened it and
  refuses `role_changed` when both changed one field. `skills` joins that merge like `tools`.
- **Part A's A-1** (the draft field and the editor's support in one commit) is planned as one
  commit here.
- **The board is at schema 9 with numbered steps**, so the development-stamp shortcut above is
  gone: `roles.skills` is **step 10**, `Upgrade::Shaped(roles_skills_step)`, one
  `add_column_if_missing(conn, "roles", "skills", "TEXT NOT NULL DEFAULT '[]'")`, written into the
  batch's `CREATE TABLE roles` too, and `SCHEMA_VERSION` rises to 10 in the same commit. No
  `shortcut:` comments and no `InvalidColumnName` arm: every file this build opens has run the
  step. An older build meets a file stamped 10 with its `FutureSchema` refusal, as at every step.
- **The launch line's block** (spec 005's composition of the Role, and #254, a task launch's
  prompt reaching MCP and `ctl` readers) is closed: 005 T004 and T005 are built and #254's fix
  withholds a task launch's intent whole from those readers. So part D below is planned here.
- **Part C stays out.** T028 was decided as its default: no consent sheet is built, so no
  project skill is offered on a Role or named in a prompt.

### Part B, as built now (T009 to T011)

As planned above, with round 3's open findings answered:

- **The byte bound is per scope** (round 3, P2): 64 MiB for the user's directories and 64 MiB for
  the project's, so one listing reads at most 128 MiB. The module already says so; this gate now
  says the same.
- **`inside_project` is drawn** (round 3, P2): the TypeScript union carries every `DirState` and
  the group draws a sentence for each, held by a DOM test with all five.
- **A project switch reads again** (round 3, P2): the group is keyed by the project root, as
  Roles, Board rules and Checks are in `GroupBody`, and the view carries `project_key`, compared
  with the window's `environment.project_key` (not the abbreviated `project_root`) before it is
  drawn, so the previous project's skills are never labelled this project's.
- **The `skills` capability rises to `Partial`** for a runtime the table cites (FR-006), its note
  naming the directories and the Settings group that lists them. A runtime with no row stays
  `Unsupported`. `Supported` still waits on a host's report of a *use*.

### Part A, as built now (T017, T018, T022, one commit)

`Role.skills: Vec<String>`, `RoleDraft.skills: Vec<String>` **required** (no serde default),
checked in `save_role` by `agent_runtime::skills::name_rule`, no name twice, at most 32
(`MAX_ROLE_SKILLS`, with its reason), refused naming the first offender with
`role_skills_refused`. Not checked against disk. `save_role_over` merges `skills` as it merges
`tools`. `role_from_row` reads it with `serde_json`. The editor carries the stored list through
`roleFromForm` and `opened`, a new Role starts with none, and a picker offers parsed skills from
the user's own directories only; a stored name not found on disk is drawn "not found"; the note
says a project's skills are not offered because consent to their bytes is not built.

### Part D. The launch line and `LaunchPreview.skills` (T019 to T021)

**What changes.** `LaunchPreview` gains `skills: Vec<LaunchSkill>`, one per name the launched
Role names, in its order: `{ name, resolved: bool, reason: Option<String> }`. A name resolves
when discovery, read for this preview, holds a **user-scope** skill of that name in a directory
the launched profile's runtime is documented to read (`loadability == FoundInDocumentedDir`).
Otherwise it is unresolved, with the first reason that holds: not found on this machine; found
only in the project (a project's skills are not named until consent to their bytes is built);
not in a directory this host reads; Tervin has not confirmed where this host loads skills from.

`launch_prompt` gains one line, before the Role's instructions (which stay last), only when at
least one name resolved: `Skills: ["pdf","review"]`, each name a JSON string as the Role's name
is. No unresolved name is written into the prompt.

**Launch anyway.** An unresolved name does not refuse the launch: the sheet says which and why,
and the Run's intent gains `"unresolved_skills": [...]` beside `prompt`, a key written only when
the list is not empty, so every other launch's row is the string it was. #254 withholds a task
launch's intent whole from MCP and `ctl` readers, so the key reaches neither.

**Stale.** `attempt_launch` reads discovery again before the claim, as it reads the approved
notes again, and refuses `stale_preview` ("A skill this Role names changed since the preview.
Preview again.") when the resolution differs from the preview's. A skill deleted after the
preview is therefore never named, and the next preview reports it unresolved.

**Where home comes from.** `LaunchIsolation` gains `skills_home: Option<PathBuf>`, set by
`launch_isolation` from `dirs::home_dir()`; `None` (its default, which every test literal takes)
reads no user directory, so every name is unresolved as not found. Tests pass a temporary home.

**What it does not do.** Nothing is written, copied or linked under any host directory
(`attaching_a_skill_writes_nothing_under_any_host_directory` compares the bytes and mtimes of a
temporary home's skill directories before and after a real launch). No skill's contents enter the
prompt; only names that pass `name_rule`, which a Role's save already enforced.

**Tests first**: in `crates/tervin-app/tests/task_launch.rs`,
`a_launch_naming_two_loadable_skills_carries_one_line_naming_both`,
`a_launch_naming_a_skill_the_host_cannot_load_says_so_before_it_starts`,
`a_launch_anyway_records_the_unresolved_name_in_the_run`,
`a_skill_deleted_between_preview_and_launch_is_reported_unresolved`,
`attaching_a_skill_writes_nothing_under_any_host_directory`; in the launch modal's DOM tests,
`the_launch_lists_named_skills_and_each_unresolved_one_with_its_reason`.

### T014, a host's own report (Claude Code's `init` `skills`)

`SessionMetadata` gains `skills: Vec<String>` with `#[serde(default)]`, filled from Claude Code's
`init` event's `skills` array (observed filled on 2.1.328, research.md), as `plugins` is. It
crosses to the window with the rest of the metadata. The Thread inspector (T016) marks a listed
skill of that name "reported by the host" and every other "found on disk". The report is of
skills the host *found*, not used, so it does not raise the capability to `Supported`.

### Revisit findings (`reviews/revisit-gate.md`) and what was done

- **B-1 (P1)**, a user's skill folder, or a file in one, linked into the project listed as the
  user's: a user skill whose folder or any file read resolves inside the project is labelled the
  project's (`a_users_skill_folder_or_file_linked_into_the_project_is_never_the_users`).
- **B-2 (P2)**, readership lost when ownership is corrected: `read_by` comes from the directory's
  documented scope, ownership from where it lies
  (`a_users_directory_inside_the_project_keeps_the_hosts_documented_to_read_it`).
- **B-3 (P2)**, an entry that cannot be enumerated or looked at passed over silently: the
  directory is `Partial`, or the entry a problem
  (`an_entry_that_cannot_be_looked_at_makes_the_listing_not_whole`).
- **B-4 (P3)**: the gate now names `project_key`. The one byte a growth check may read past a
  scope's budget is left as it is.
- **T014-1 (P2)**: the skills are read with `string_array`, not the plugin parser
  (`init_skills_are_read_into_the_session_metadata_as_names_the_host_reported`).
- **T014-2 (P2)**: the Thread's line says a report at the level of the name, and when two
  folders hold it says the host did not say which
  (`a_threads_inspector_lists_skills_its_host_can_load_and_says_how_tervin_knows`).
- **A-1 (P2)**, an edit sent without `opened` writes every field whole, so it can erase a newer
  skill list: **pre-existing, not introduced here.** #292 left `opened` optional, and the same
  draft erases a newer `instructions`, `tools` or colour today; the window always sends
  `opened`. Left as it is and reported.
- **A-2**: answered by B-1.
- **D-1 (P1)**, a Role's skills changed after the preview: the board's claim compares `skills`
  with the rest of the Role (`a_role_whose_skills_changed_after_the_preview_is_a_stale_preview`).
- **D-2 (P1)**, a personal name selecting a project's folder: any folder of that name in a project
  directory the host reads, from the project to the repository's top, leaves the name unresolved;
  the launch checks the checkout too, just before the agent starts
  (`a_project_skill_of_the_same_name_leaves_the_name_unresolved`,
  `a_project_skill_in_the_launch_base_refuses_the_name_before_the_agent_starts`).
- **D-3 (P2)**, a launch with a different home: a container launch, or a profile setting `HOME`,
  `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, resolves no name
  (`a_profile_that_moves_the_hosts_home_resolves_no_personal_skill`; the container arm is the
  same branch, not driven by a test here).
- **D-4 (P2)**, freshness: the preview keeps each resolved folder's digest privately and the
  launch compares the whole resolution twice, before the claim and in the checkout as the last
  step before `start` (`a_skill_replaced_between_preview_and_launch_is_a_stale_preview`). What is
  left: a folder changed between that last read and the host's own read, which no check here can
  close.

## Diff review findings, 2026-12-17, and what was done

One review of the built diff (`reviews/revisit-diff.md`): NO-GO, two P1 and six P2. Each fix has a test seen failing first.

- **1 (P1) a loose `.gemini/skills/SKILL.md` in the project.** Fixed in b93814c9: a `SKILL.md` directly in a project directory the host reads, at the project or any ancestor up to the repository, shadows every name. `a_root_level_skill_file_in_a_project_directory_the_host_reads_shadows_every_name`.
- **2 (P1) a personal link into the clone above a nested project.** Fixed in b93814c9 at the launch: a personal skill whose folder or a file resolves inside the repository is not named. `a_users_skill_linked_into_the_repository_above_a_nested_project_is_not_named`. Settings still judges ownership against the opened project, so the picker may offer such a skill; the launch is where it would be named, and refuses it.
- **3 (P2) a base that differs from the working tree.** Fixed in b93814c9: the checkout check refuses only a name the prompt carries, and says what the base holds and what to do, rather than asking for a preview that would show the same. `an_untracked_project_skill_left_unresolved_in_the_preview_does_not_block_the_launch`, and the base test now asserts the reason.
- **4 (P2) a pass-through `CLAUDE_CONFIG_DIR`.** Fixed in b93814c9: the check reads the profile's resolved environment, a removal included, and a variable it does not name as inherited. `a_home_moving_variable_passed_through_from_tervins_environment_moves_the_home` (unit test; the helper is new, so it was seen failing only against a stub).
- **5 (P2) a project folder only another host reads.** Fixed in b93814c9: only a project skill this host reads shadows the name. `a_project_skill_only_another_host_reads_leaves_this_hosts_name_resolved`.
- **6 (P2) a Thread in a worktree matched to the open project's folders.** Fixed in a52b1c7b: a Thread whose folder is outside the open project is matched only to the user's own skills and says why, and the list is keyed by Thread. `a_thread_outside_the_open_project_is_not_matched_against_its_project_skills`. Reading the Thread's own checkout would need the command to take a Thread; left for when that is wanted.
- **7 (P2) frontmatter not shown.** Fixed in a52b1c7b: each row has a disclosure with its folder and frontmatter as written. `a_rows_frontmatter_and_folder_are_shown_as_written`.
- **8 (P2) the last check precedes the checkpoint.** Not fixed. No check closes the window: the host reads the folder after it starts, whenever it loads the skill, so moving the check past the checkpoint narrows a gap that stays open. The digest says what the preview showed, not what the host will read.
- **P3s.** A failed Thread read is now asked again on the next open (a52b1c7b, `a_failed_read_is_asked_again_on_the_next_open`). A relabelled skill's folder is now shown (finding 7). A Partial listing caused by an entry error still uses the bound's wording: left.
