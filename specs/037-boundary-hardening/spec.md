# Feature Specification: The gate holds against a disguised command, and nothing a repository or a link carries writes outside the project

**Feature Branch**: `037-boundary-hardening`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, converged with the code on 2026-11-16 at `e5e12e4`. US1 (but US1.2's policy half), US2, US3, US4.1, US6.1, US7, US8.2, US9.3, US9.5 and US9.4's selectors have landed; "State on 2026-11-16" at the foot says where, and plan.md says what each open story waits on. Review round 1 of the seven open designs is on record (`b0b8d36`); the five that said NO-GO were narrowed or amended for round 2 the same day, and plan.md "Deferred" lists what was taken out and why. Round 2 is on record (`b9de217`): the shell hooks, approvals part A, the MCP server, the stores' parts A and B and the narrowed US5.2 are built on its answers (`0e92d3c`, `16ff66f`, `2cbef79`, `f6e8b53`, `7a2073f`, `6cba94a`) and wait on one code review; US9.4's newest page is deferred (plan.md D8); US4.2 is amended for round 3. "Not claimed", below the success criteria, lists what this spec leaves as it is
**Input**: A whole-repository audit on 2026-11-14 (five parallel readers over the IPC boundary, the rules engine and agent gates, `terminal-core` and the shell hooks, the stores and file writes, and the UI), each top finding re-read on its lines. Findings 3 to 5 below were proven by calling `rules_engine::classify` with `default_rules()`; the daemon write block was measured on a real PTY; the rest are read from the code and not reproduced.

## Context

The line numbers in this section are `c1a352a`'s, where the audit read them. The scenarios below
cite `e5e12e4`'s for every story still open.

Tervin's claim is a gate that holds and a product that stays inside the project and on this machine. Each story is a place where the tree does less than that.

**The classifier** (`crates/rules-engine/src/classify.rs`). The program is the first word as written (`parse_segment`, `:262-271`); `CONTROL_WORDS` (`:405`) has no `(`, `{` or `!`; only `$(` is lifted (`:154`); `subcommand()` is the first non-flag word (`:66-71`); `has_flag(["-f"])` matches `-f` alone (`:1067`); `runs_inline_code` knows lowercase `c`, `e`, `p` (`:605-616`); the shell and interpreter lists (`:407-422`) lack `awk`, `csh`, `tcsh`; `env -P` is not given its value (`:466-492`); the git config keys that run a program (`:581-590`) lack `core.fsmonitor` and others. `policy.rs:837` matches force-push by `git\s+push`.

**Writes** (`crates/tervin-app/src/commands.rs`). `write_project_text` (`:6843`) and `plan_save` (`:4181`) write `<target>.tervin-tmp` with `std::fs::write`, which follows a symlink; `work::replace_file` (`work.rs:2358`) already does this safely for specs. `notebook_save` (`:9159-9204`) checks its path as text (`notebook_file`, `:9257-9284`) and then follows links; the reader refuses them (`block-engine/src/workspace_dir.rs:717`). `navigation_for` (`:7842-7856`) accepts the home directory itself as a project root. `write_private` (`tervin-core/src/paths.rs:202-219`) truncates then writes.

**Submitting** (`ui/src`). `writeToPane` (`components/TerminalPane.tsx:1515`) writes whatever it is given; two of its nine callers refuse a newline, each with its own copy. `steprunner.ts` counts lines by `\n` only (`:711`, `:864`); `workflow.rs` does not normalise `\r`, `notebook.rs:300` does.

**Agent routes** (`crates/agent-runtime/src/acp/mod.rs`). `handle_write` (`:1960`) and `handle_terminal_create` (`:2060`) stop only on `ArbiterDecision::Deny`; `handle_permission` (`:1677`) and `claude/mod.rs:1177` refuse on `Unanswered`.

## User Scenarios & Testing

### User Story 1 - A command wearing a wrapper is rated as the command (Priority: P1)

**Independent Test**: `crates/rules-engine` tests, one claim per family, table-driven, each asserting the wrapped form rates at least as high as the bare form, plus must-stay-Low cases.

**Acceptance Scenarios**:

1. **Given** `(rm -rf ~)`, `{ rm -rf ~; }`, `! rm -rf ~`, `cat <(rm -rf ~)`, `RM -rf ~`, `/bin/RM -rf /`, **Then** each rates as `rm -rf ~` does.
2. **Given** `git -C ../other push --force origin main`, `git -c user.name=x push --force`, `git push -uf origin main`, `git push origin +main`, `git -C repo reset --hard`, **Then** each rates as the plain form does and the default "Force push" policy matches the pushes.
3. **Given** `perl -E 'system("rm -rf ~")'`, `php -r '…'`, `awk 'BEGIN{system("rm -rf ~")}'`, `tcsh -c 'rm -rf ~'`, `env -P /bin rm -rf ~`, `git -c core.fsmonitor='rm -rf ~' status`, **Then** none is Low.
4. **Given** `(cd build && ls)`, `git -C repo status`, `awk '{print $1}' file`, **Then** each stays Low.

### User Story 2 - A repository cannot aim a save at a file outside it (Priority: P1)

**Independent Test**: `crates/tervin-app/tests`, real temporary directories and real symlinks: `a_committed_symlink_at_the_temp_name_does_not_redirect_a_save` (both routes), `a_notebook_whose_name_is_a_committed_symlink_is_refused`, `a_link_naming_the_home_directory_is_refused`.

**Acceptance Scenarios**:

1. **Given** a repository commits `src/main.tervin-tmp -> <outside file>` and the person saves `src/main.rs`, **Then** the outside file is byte-identical and `main.rs` holds the new text.
2. **Given** `.tervin/notebooks/setup.md` is a symlink, or `.tervin` or `notebooks` is a directory symlink, **Then** saving a notebook there is refused, says why, and writes nothing.
3. **Given** `tervin://project/Users/<name>`, **Then** the project root does not change and the refusal says to open it from the palette. (A link's refusal is logged and never drawn, by design: `crates/tervin-app/src/lib.rs:625-643`.)

### User Story 3 - Filling a pane never presses Return (Priority: P1)

**Independent Test**: DOM tests through the real pane path: `inserting_a_two_line_command_writes_nothing_and_says_why`, `a_single_line_insert_writes_its_bytes_and_no_return`, `a_step_holding_a_carriage_return_or_an_escape_is_refused_before_anything_is_sent`; `block-engine`: `a_workflow_step_s_carriage_return_is_a_line_break`.

**Acceptance Scenarios**:

1. **Given** a Block whose command is `make build⏎make deploy` and "Type this command into the focused pane", **Then** nothing is written and a notice says the command holds a line break.
2. **Given** a workflow step `"echo ok\rrm -rf build"`, **Then** it is listed as two lines or refused, never sent as one.
3. **Given** a step containing `ESC [ 2 0 1 ~`, **Then** it is refused before anything is written.
4. **Given** a clean step and a `terminal.sendText` binding whose author wrote `\r`, **Then** both still submit.

### User Story 4 - An unanswered question is not permission (Priority: P1)

**Independent Test**: `crates/agent-runtime/tests/acp_session.rs` over a real pipe: `an_unanswered_write_is_refused_and_the_file_is_unchanged`, `an_unanswered_terminal_create_spawns_nothing`.

**Acceptance Scenarios**:

1. **Given** the arbiter returns `Unanswered` for `fs/write_text_file` or `terminal/create`, **Then** the agent is told it was not answered, nothing is written or spawned, and the audit row says unanswered, not approved.
2. **Given** "edit and run" on an agent's held request (`commands.rs:3029-3031`, the `ReEvaluate` arm of `resolve_request`), **Then** the held request is released as denied with "Original request denied because the user edited the command." rather than left waiting forever, the audit records `denied` for the original, and the approval sheet says, for that request and no other, that the original was denied and that the edited command was not run or sent to the agent; its button reads "Deny original request" rather than "Run edited command", and once answered the request offers no decision and claims no hold, even when the list could not be read again. Only a running workflow, notebook or trigger can run an edited line, and it must pass Tervin Rules first; nothing re-gates or runs an agent's. *Amended after review round 1 (plan.md part 1): the first wording, "edited and re-run by the user", claimed a run that does not happen. Amended after review round 2: the settled sentence is bound to the answered request, the answered request draws no live control, and the button names a denial.* *Changed 2026-12-22 (#138): an edit to a request a Thread made is refused and the request stays answerable (#153). For any other, the audit records `denied` with that sentence before the edited line is put to Tervin Rules as a new command; if the record cannot be written, the edit goes nowhere and the person is told.*

### User Story 5 - An approval covers what was looked at (Priority: P2)

**Acceptance Scenarios**:

1. **Given** `rm -rf build` approved "for this workspace" for agent A in repository X, **When** agent B in repository Y sends the same string, **Then** it is classified and asked about (`find_grant`, `policy.rs:791-807`; a `Grant` carries its place, host and actor). **And** the same runtime asking from a directory outside X while the window still names X, or with no working directory, inherits nothing and is not offered "this workspace"; and a grant covers its exact text only, so `rm -rf 'build cache'` is asked about after `rm -rf 'build  cache'` was approved. *Widened after review round 1 (plan.md part 2, A).*
2. **Given** the newest ledger rows are deleted (`DELETE FROM runs WHERE seq > 40`, after dropping the `runs_refuse_delete` trigger that otherwise refuses it, `block-engine/src/store.rs:562-566`), **Then** verification still reports a shorter, intact ledger, and every place that describes verification (`docs/ARCHITECTURE.md`, the Settings seal hint, the MCP `tervin_verify_ledger` answer) says that rows removed from the end are not detected; nothing that describes verification implies otherwise, and the Ledger's line for an empty ledger says no rows are present rather than that nothing has run. *Round 2 asked for the last two.* *Narrowed after review round 1: the first wording anchored the head outside the SQLite file so that verification would not say intact; that is deferred (plan.md D1), and this keeps the half that changes no seal code.*
3. ~~**Given** a reverted or staged hunk, **Then** it is the hunk that was shown: selection travels as header and content, and a diff that changed since it was drawn is refused (`git_apply_hunks`, `commands.rs:2239-2271`; `git-service/src/model.rs:197-230`).~~ *Deferred after review round 1 (plan.md D2): binding a hunk to what was shown needs a byte-preserving diff parser and an apply that cannot move a hunk, which is a new write path.*

### User Story 6 - What leaves this machine is listed, and a switch that is off is off (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a launch preview, **Then** no `git fetch` runs (`work.rs:3545`); the fetch belongs to the launch, and `nothing_leaves_this_machine.rs`'s constructs include git's network verbs.
2. **Given** the MCP server is switched off while a `tervin mcp` process is running, **Then** its next `tools/call` is refused (`mcp_server.rs:454`, and the switch read once at `:562`), and so are `initialize`, a legacy `ping`, `tools/list` and `server/discover`, each with Tervin's application-defined switched-off code, 1001; a notification gets no reply, and a revision or method error keeps its own answer; a refused request writes nothing to the database, not a Ledger row and not the protocol-seen record, and a switch that cannot be read is off. *Widened after review round 1 (plan.md part 3).*
3. **Given** an MCP client writes with no newline, **Then** the read is bounded as `ctl`'s is (`mcp_server.rs:507`; `ctl.rs:127`, `:531-555`): one error, and the session ends. A line that is not UTF-8 is answered with a parse error and the session carries on.

### User Story 7 - One pane cannot stop the others (Priority: P2)

**Acceptance Scenarios**:

1. **Given** 2 KB pasted into a pane whose program is not reading, **Then** input, resize and spawn for other panes continue (`daemon/server.rs:436` → `pty.rs:970`; a writer per pane).
2. **Given** a program repeating `CSI ?2026h` every 100 ms with no `l`, **Then** the pane still flushes within `MAX_SYNC_HOLD` of the first, and a chunk never passes a byte cap (`pty.rs:771-773`).
3. **Given** a `Refused` for an unacknowledged resize arrives before a `Spawn`'s answer, **Then** the spawn is not reported as refused (`daemon/client.rs:753-760`).
4. **Given** a child that outlives its PTY, **Then** reaping another pane does not block on it (`pty.rs:827-831`, `registry.rs:52-80`). **Not reachable on macOS (2026-11-15):** the child Tervin waits on is the session leader, which holds its terminal open while it runs and cannot give it up (`TIOCNOTTY` answers `EINVAL` to a leader), so the pump never waits on a live child. Pinned by `a_child_that_closes_its_descriptors_still_holds_its_terminal_open`; plan.md finding 4 has the rest.

### User Story 8 - A Block's status says where it came from (Priority: P3)

**Acceptance Scenarios**:

1. **Given** a directory named with a BEL and an OSC 133 sequence, **Then** `cd` into it emits no forged marker: the four hooks percent-encode `$PWD` (`tervin.zsh:24`, `tervin.bash:30`, `tervin.fish:23`, `tervin.ps1:33`). **Given** a host name holding the same bytes (`HOST` in zsh, `HOSTNAME` in bash), **Then** no marker either: a host outside `A-Za-z0-9._-` is written as `localhost`. A UTF-8 path round-trips exactly through the zsh, bash and fish hooks; the PowerShell hook keeps the normalization it already had, writing every `\` in its provider path as `/` before encoding (`tervin.ps1:57`), so there a name holding a literal backslash is recorded with a slash in its place (code review round 1, P3). A byte that is not UTF-8 is recorded as U+FFFD, which is what the existing decoder makes of the encoded byte (today's hook writes the raw byte, the parser rejects it, and no directory is recorded at all; corrected after review round 2). This changes the shell-integration hooks but not the OSC 7 format: plan and review first. *Widened after review round 1 (plan.md part 4).*
2. **Given** `SECURITY.md`, **Then** it says a Block's exit status is read from the pane's stream and that a program writing to that stream can forge one.

### User Story 9 - The stores stay the size and the shape they claim (Priority: P3)

**Acceptance Scenarios**:

1. ~~**Given** the retention setting, **Then** it prunes `blocks`, their `blocks_fts` rows and spill files in one transaction, and ages `audit` (`block-engine/src/store.rs`; the only `DELETE FROM blocks` today is in a test). Schema-adjacent: plan and review first.~~ **Given** the retention setting, **Then** it prunes agent transcripts and saved pane output and never a Block, and every place that describes a Block's or a notebook output's lifetime says so: `docs/ARCHITECTURE.md` (corrected in `809d0a1`) and the notebook's unresolved-run copy (`Notebook.tsx:910-913`), which stops offering retention as a reason. *Rewritten after review round 1: keeping Blocks is the code's stated policy and the document was the defect (plan.md D3); aging `audit` is deferred (D4).*
2. **Given** the app and a `tervin mcp` process open a database stamped one version behind, **Then** neither half-migrates, runs a step twice, indexes an annotation twice or stamps a newer file back; the second waits for the first under one lock and then opens the migrated file, or, if the lock outlasts its wait, fails with an error that names the update in progress and changes nothing (`tervin-work/src/store.rs:668`: an immediate transaction, the version re-read and a future version refused inside it; `block-engine/src/store.rs:251-599`, with `reindex_annotations` at `:627-634`, likewise, its maintenance kept on a current file). *Narrowed after review round 1: "both succeed" cannot be promised against a migration of unbounded length (plan.md D5).*
3. **Given** `agents.toml`, a terminal profile or a notebook is saved and the process dies mid-write, **Then** the old file or the new one is on disk, never an empty one (`paths.rs:202-219`).
4. **Given** a Thread streaming for hours, **Then** ~~its in-memory events are capped and older ones load on demand (`ui/src/lib/store.ts:7277-7326`), and~~ one agent event does not re-render every pane twice (`App.tsx:502`, `TerminalSurface.tsx:57`; landed in `6af8118`, where it measured once, not twice). ~~**Given** a recorded Thread with more events than one read returns, **Then** it opens on its newest events, in order, with its state, title and pane taken correctly, and the Thread panel says how many of the stored events it shows and how many could not be read.~~ *Narrowed after review round 1: the cap and loading older events need the 45 readers of a Thread's events decided first, and are deferred with T087 (plan.md D6). Deferred after review round 2 (plan.md D8): the newest page changes what six readers say and needs one snapshot across processes, so a recorded Thread still opens on its oldest 5000 events ("Not claimed").* *Landed 2026-12-22 (#138), both halves: `specs/feat-boundary-037/plan.md` part 3.*
5. **Given** two `plan.proposed` events, **Then** the notice appears once (`store.ts:7300-7304`; landed in `5a8bd6d`).

### Edge Cases

- A classifier change that raises a level changes what a stored "this workspace" grant was given for: a grant made before the change is honoured for the same normalised text only. *After review round 1: the same exact text only (US5 AS1); and grants end at restart while the classifier changes only with the binary, so no grant outlives a classifier change.*
- `explain.rs`'s Guided sentence stays `None` for any form the table cannot describe; a wrapper does not get a sentence written for the bare command unless it is true of the wrapped one.
- Lowercasing the program name must not lowercase arguments or paths.

## Requirements

### Functional Requirements

- **FR-001**: The classifier parses wrappers, case, git's global options and the listed interpreters at the parser, not with a case per string.
- **FR-002**: Every save of project text goes through one helper that creates its temporary file with `create_new`, syncs it and renames.
- **FR-003**: A writer under `.tervin/` refuses what the reader refuses.
- **FR-004**: The home directory is never a project root by way of a link.
- **FR-005**: The refusal of a line break lives in `writeToPane`; the two writers that submit use a second, named write.
- **FR-006**: `Unanswered` is a refusal on every agent route.
- **FR-007**: Principle IV applies to US1's `policy.rs` regex, US5 (grants, the ledger's seal), US6 (the MCP surface), US8 (the hooks) and US9.1 (the schema): each has a written plan and an adversarial review before code. *After review round 1, US5's seal work is the narrowed US5.2, which changes no seal code but is still reviewed. US9.1 deletes nothing now; US9.2's migration lock and US9.4's `thread_events` answer are reviewed with the stores.*
- **FR-008**: Each fix lands with a test that fails without it, named as the claim, against the real thing.

## Success Criteria

- **SC-001**: Every input in US1.1 to US1.3 rates at least as high as its bare form; the must-stay-Low cases stay Low.
- **SC-002**: The three planted-symlink tests leave the outside file byte-identical.
- **SC-003**: `grep` finds one test of `/[\r\n]/` on the path into `writeToPane`.
- **SC-004**: `SECURITY.md`, `docs/AGENTS.md` and `docs/ARCHITECTURE.md` say what changed, in the commit that changes it.

## Not claimed

What this spec leaves as it is, each with the entry that says why. Nothing here is a defect this spec
introduced; each is today's behaviour, said so that no document implies otherwise.

- **A Thread's events are capped by kind, not by count.** The newest 5,000 are held whole. Past them
  only what nothing but the timeline draws is left out, so a run of nothing but tool calls still
  grows in memory. A recorded Thread with more than 15,000 older tool calls and file reads opens
  without the oldest of those; Graph and the Code map say so, and the Thread panel counts them.
- **Verification does not detect rows removed from the end of the ledger.** A ledger cut at its tail
  verifies as a shorter, intact one, and every place that describes verification says so (US5 AS2;
  plan.md D1).
- **A reverted or staged hunk is not bound to the hunk that was shown.** Selection stays positional
  (plan.md D2). Staging a hunk of a CRLF working copy can write LF into the index, and a mode change
  made after the diff was drawn travels with the hunk: issue #209.
- **An agent's request cannot be edited.** The engine refuses the edit and the request stays
  answerable (#153). Editing any other request denies the original on record first (US4 AS2).
- **The Blocks store is not pruned** (plan.md D3). The `audit` table is, since 2026-12-24 (#162, `specs/audit-age-162/plan.md`).
- **A second opener of a database one version behind can fail**, by name and having changed nothing,
  when the first holds the lock past five seconds (plan.md D5).
- **nushell's own OSC 7 and its window title are nushell's** (plan.md D7).
- **The fish and PowerShell hooks were not run.** Their encoding and host check are read, not
  observed: the machine they were built on has neither shell, and their tests return early there.

## State on 2026-11-14

Built, uncommitted, each with a test that was seen failing before its fix. On the combined tree: `cargo +1.97.1 fmt --all --check` and `cargo +1.97.1 clippy --workspace --all-targets` clean; `cargo test --workspace --no-fail-fast` 92 binaries, 2529 passed, 0 failed (with specs 035 and 036 in the tree); `pnpm exec vitest run --maxWorkers=4` 5392 passed, 3 failed, two of them stale expectations in `app.background.dom.test.tsx` that were then corrected and pass, leaving 1 failed (`tests/e2e/app-launcher.test.ts`, which copies the `node` binary and fails where `node` is Homebrew's, whose binary loads `@rpath/libnode.127.dylib`); `pnpm typecheck` and `pnpm lint` clean.

| Story | State | Tests |
|---|---|---|
| US1.1, US1.3, and the classifier half of US1.2 | Built in `classify.rs` | `a_subshell_group_negation_or_process_substitution_hides_nothing`, `a_program_name_in_capitals_is_the_same_program_on_a_case_insensitive_disk`, `git_s_own_options_do_not_hide_the_subcommand_or_a_force`, `inline_code_that_starts_a_program_is_asked_about` |
| US2.1 | Built: `replace_beside` in `commands.rs`, both routes | `open_file_watch.rs::a_committed_symlink_at_the_temp_name_does_not_redirect_a_save`. `plan_save` reaches the fix through the shared helper and has no test of its own (it needs Tauri `State`) |
| US2.2 | Built: `notebook_directory_inside` | `a_notebook_save_never_writes_through_a_link_out_of_tervin`. Only the file-link case was seen failing first; the two directory cases were seen passing only |
| US2.3 | Built: refusal `home_directory` in `navigation_for` | `url_scheme.rs::a_link_to_the_home_directory_itself_does_not_make_it_the_project` |
| US3 | Built: `writeToPane` returns `written`, `noShell` or `notOneLine`; `submitToPane` has two callers; `steprunner` refuses control characters; `workflow::parse` normalises `\r` | `pane-oneline.dom.test.tsx`, three in `steprunner.test.ts`, `a_carriage_return_in_a_step_is_read_as_the_line_break_it_acts_as` |
| US4.1 | Built in `acp/mod.rs` | `acp_session.rs::an_unanswered_write_is_refused_and_the_file_is_never_made`, `an_unanswered_command_is_never_started`; both fail with the fix removed |
| US7.2 | Built: `SyncHold`, `MAX_SYNC_BYTES` in `pty.rs` | `a_synchronized_hold_is_measured_from_the_first_request_and_bounded_in_bytes`, `pty_roundtrip.rs::a_program_repeating_synchronized_output_does_not_hold_the_pane_forever` (fails with the fix removed) |
| US9.5 | Built in `store.ts` | `store.plannotice.test.ts::is_said_once_when_a_second_plan_arrives_before_the_first_is_dismissed` (not seen failing first) |
| US9.3 | Built for `write_private` (`agents.toml`, terminal profiles, `mcp.json`); the notebook save is atomic through US2.2 | `a_private_file_is_replaced_whole_and_never_emptied_in_place`, `a_private_file_kept_as_a_link_stays_a_link_and_a_link_at_the_temporary_name_is_not_followed` |

**Not reviewed.** No adversarial review has read any of this: the Codex call was declined twice on 2026-11-14. `docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md` holds the brief.

**A regression found and removed the same day.** The classifier first lower-cased `Segment.program`, and `Pattern::Program` compares exactly (`policy.rs:96`), so a user's rule naming `R` matched nothing. `Segment.program` is again the name as typed, which is what a rule and a person are shown; the classifier matches on a lowercased `Segment.name`. `policy.rs` is untouched. `crates/rules-engine/tests/program_rules.rs`: `a_rule_naming_a_program_in_capitals_still_matches_it`, `a_program_is_kept_as_it_was_typed_and_classified_as_what_it_runs`. The first was not run against the lowercased form; it fails there by reading. A default rule naming `sudo` still does not match `Sudo` as a *rule*; the classifier rates it as privilege escalation, so it is asked about by level.

**Left open inside the built stories.**
- The classifier does not parse a foreign language: a non-literal command inside perl, php or awk code is High, not Critical. Still Low: `cargo +nightly publish`, a `case … in a) rm …` arm, sed's `e`, `GIT_CONFIG_PARAMETERS`, `git PUSH`. An awk pattern holding `|` is now asked about (a recorded shortcut).
- ~~Five callers of `writeToPane` still ignore its answer~~: closed 2026-11-15 (T092 to T098). Each says why a write was refused and stays open, and `no_caller_of_write_to_pane_discards_its_answer` fails on a caller that discards the answer.
- The temporary-file logic exists twice, in `work::replace_file` and `replace_beside`.
- Whether the UI draws the new `home_directory` refusal differently from the others was not looked at.
- None of it was run in the real application.

US1.2's policy half, US4.2, US5, US6.2, US6.3, US8 and the rest of US9 are open. US6.1, US7.1 and US7.3 were built and committed on 2026-11-15; US7.4 did not reproduce on macOS and changed no code (AS4 says why).

## State on 2026-11-16

Converged with the code at `e5e12e4` on branch `wave-3-boundary-hardening`, cut from
`origin/v3-p4-models`, which holds all of `wave-0-land-what-exists`. plan.md "State on 2026-11-16"
lists every commit; this is the summary.

| Story | State on 2026-11-16 |
|---|---|
| US1.1, US1.3, US1.2's classifier half, H24 | Landed (`f9dfd89`, `e9fb098`, `cf0388c`, `446ac4b`, and six commits after round 5). Rounds 3 to 6 said NO-GO; rounds 5 and 6 found nothing rated lower than at `c1a352a`. The owner merged it on that evidence on 2026-11-16 and moved the classifier's completeness for git to spec 054 (`docs/superpowers/plans/2026-11-16-r1-review-round7.md`) |
| US1.2's policy half | Landed 2026-12-22 (`e9e2b5d7`, #138), re-planned against spec 054: `specs/feat-boundary-037/plan.md` part 1 |
| US2.1 to US2.3 | Landed (`5a8bd6d` and the answers to rounds 3 to 6); GO in round 7 (`d6a043a`). The spec save is a fourth save the rounds did not cover; it is T034, under review |
| US3 | Landed (`5a8bd6d`, `baa2418`, `359965c`). One copy of the newline test is left in `useLedger.ts` (T101, under review) |
| US4.1 | Landed (`d9d6ec7`) |
| US4.2 | Landed 2026-12-22 (#138, after #153), redesigned from the three rounds: `specs/feat-boundary-037/plan.md` part 2 |
| US5 | Round 1 NO-GO on all three parts (`b0b8d36`). Round 2 (`b9de217`): part A GO, landed (`16ff66f`); part B's three P3 applied as worded, landed (`6cba94a`, the narrowed US5.2); part C's promise removed. US5.3 and the anchored head deferred (plan.md D1, D2; issue #209) |
| US6.1 | Landed (`b76503c`) |
| US6.2, US6.3 | Round 2 NO-GO on two P3 (`b9de217`), applied as worded (the code 1001, one sentence); landed (`2cbef79`) |
| US7 | Landed (`20e96e6`, `a0feb9a`, `98a3d27`); US7.4 did not reproduce on macOS (`8d1fb38`) |
| US8.1 | Round 2 GO (`b9de217`); landed (`7a2073f`). zsh and bash observed on a real PTY; fish, PowerShell and nushell are not installed where it was built, so their tests return early and the fish and PowerShell hooks are checked by reading only |
| US8.2 | Landed (`e3fb4a1`) |
| US9.1, US9.2, US9.4's cap and cursor | Round 1 NO-GO on all three parts (`b0b8d36`); round 2 (`b9de217`) GO on parts A and B. US9.1: Blocks are kept, `docs/ARCHITECTURE.md` corrected (`809d0a1`), the notebook copy landed (`0e92d3c`), audit aging deferred (plan.md D3, D4). US9.2: landed (`f6e8b53`), "both succeed" narrowed (D5). US9.4: the newest page, the cap and the cursor landed 2026-12-22 (#138) by `specs/feat-boundary-037/plan.md` part 3, after D6 and D8 |
| US9.3, US9.5 | Landed (`1cc632c`; `5a8bd6d`) |
| US9.4's selectors | Landed (`6af8118`) |

Three owner questions are open (plan.md Q2 to Q4), and the `CLAUDE.md` half of T026. Nothing that
landed in this pass was run in the real application. *After review round 1: Q2 and Q3 went with the
parts that asked them (plan.md D1, D4), so Q4 and T026's half are what the owner is asked.*
