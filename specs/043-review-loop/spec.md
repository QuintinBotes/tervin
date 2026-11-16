# Feature Specification: The review loop, from a comment on a line to a merged pull request

**Feature Branch**: `043-review-loop`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14: every unbuilt feature as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap rows 7, 8 and 9 and the "Review lanes" row: one findings shape for specs 020, 026 and 043. Who ships each part is the plan's market survey (Claude Desktop, Warp, Conductor, vibe-kanban; Cursor Bugbot, Claude Code Review, Devin Review), not re-read here.

## Context

**What the tree has.**
- The Review surface is `ui/src/surfaces/review/` (`ReviewSurface.tsx`, `useChanges.ts`, `useVerdict.ts`, `VerdictBar.tsx`). There is no `ui/src/components/ReviewPanel.tsx` on disk; the name survives only in tests and older documents. A hunk is drawn by `DiffView` (`ReviewSurface.tsx:142`), whose props are `{ hunks, mode, attribution }` (`ui/src/design/glow/DiffView.tsx:110`), with no handler on a line.
- The only words a reviewer can send are the verdict note: one field, "Required for Send back and Reject. Only this note is sent as a next prompt." (`VerdictBar.tsx:22-23`; `useVerdict.ts:85-86`), through `task_verdict` (`crates/tervin-app/src/work.rs:1203`). A stored verdict is `VerdictRecord { id, task_id, verdict, note, actor, created_at }` (`crates/tervin-work/src/model.rs:399`) and names no commit.
- `git-service` parses a unified diff into `FileDiff`, `Hunk { old_start, old_lines, new_start, new_lines, section, lines }` and `DiffLine { kind, content, old_lineno, new_lineno }` (`crates/git-service/src/model.rs:127-155`; `parse_unified_diff`, `diff.rs:10`), so a line has an address.
- A Thread takes `send_input(content, attachments)` (`crates/agent-runtime/src/runtime.rs:737`); `Attachment` has `Block`, `File`, `Diff { path, patch }`, `Selection` and `Image` (`:163-185`).
- No crate spawns `gh`. The one mention is the classifier, which treats `gh … release` as publishing (`crates/rules-engine/src/classify.rs:1485`). `tervin_core::binaries::locate` (`crates/tervin-core/src/binaries.rs:232`) is the single PATH resolver, with `Located`'s four arms (`:87`).
- Tervin is not an MCP client: `mcp.json` is handed to ACP agents (`crates/agent-runtime/src/mcp.rs:30-41`). A reviewer that is an MCP tool is therefore reached through an agent, not called by Tervin.

**Three finding shapes exist today, and they disagree.**

| Source | Shape |
|---|---|
| stack-partner (`../claude-stack/plugins/stack/partner/findings.schema.json`) | `findings[{severity: critical/high/medium/low, file, line, failing_case ≤ 400, evidence ≤ 600}]`, at most 10 |
| review-voice (`specs/020-review-voice/spec.md:17-21`) | `findings[{findingId, severity, path, line, text}]`, severity in its own tiers `blocking`, `important`, `minor` (`:90`) |
| spec 026 lanes, as written before its 2026-11-14 revision | `findings[{path, line, text, failing_case}]`, stored as `lane_findings` with `state` and `verified_by`. The revision withdrew that shape in favour of this spec's (`specs/026-stack/spec.md`, User Story 3) |

**What spec 013 owns, and what this adds.** `specs/013-review-in-full/spec.md` owns overlap and conflicts (US1), the merge queue (US2), graph and blame (US3), rebase and stashes (US4), and in US5 `pr_compose` (the title, body and destination of a pull request, shown before Create) and Launchpad, with the send left to spec 015 US1's token adapter. This spec does not restate any of that. It adds three things 013 does not have: a comment addressed to a line and sent to the Thread; findings from outside reviewers in one shape; and everything after a pull request exists (checks, review threads, sending failures back, and the rule on merging). It also proposes `gh` as a second transport for 013's Create, which is a decision below.

## User Scenarios & Testing

### User Story 1 - A comment on a diff line goes to the Thread that wrote the change (Priority: P1)

A line in `DiffView` takes a comment. Comments collect in a tray on the Review surface. Send delivers them to the Task's Thread as one prompt, each as an `Attachment::Diff` holding the hunk it sits on, with the comment text beside its `path:line`. The person wrote each comment and pressed Send, so each is an attachment the person made.

**Independent Test**: `ui/src/surfaces/review/review.comments.dom.test.tsx`: `a_comment_is_addressed_to_the_line_it_was_written_on`, `send_delivers_exactly_the_comments_in_the_tray_and_only_their_hunks`, `a_comment_whose_line_moved_is_marked_and_not_sent_as_if_it_still_applied`. Host, with a real temporary repository and a recording runtime: `a_line_comment_reaches_the_thread_as_a_diff_attachment_of_its_hunk`, `with_no_thread_to_prompt_the_comments_are_attached_to_the_task_and_said_to_be_waiting`.

**Acceptance Scenarios**:

1. **Given** a comment on an added line, **Then** it stores `path`, `side: new`, the new line number, and the hunk header it was written against.
2. **Given** three comments and Send, **Then** the Thread receives one input whose attachments are the three hunks and nothing else from the diff, and the tray says "Sent to <runtime> at 09:41".
3. **Given** the worktree changed and the hunk header no longer matches, **Then** the comment reads "written against an earlier diff" and Send asks before including it.
4. **Given** no Thread is running in this window, **Then** the comments are kept on the Task and the tray says so, as Send back does today (`useVerdict.ts:109-110`).
5. **Given** Send back with a note and comments in the tray, **Then** both go in one prompt; the note is no longer the only thing sent, and the field's sentence is corrected.

### User Story 2 - Outside reviewers return findings in one shape, drawn on hunks as theirs (Priority: P1)

A reviewer is a command the person configures in Tervin's config directory (`reviewers.toml`, beside `agents.toml`): a name, a command line, and nothing else. "Review with <name>" writes the Run's diff to the command's stdin, in the Task's worktree, and reads one JSON object from its stdout.

**The one shape, `tervin.findings/v1`.** The reviewer's fields:

- `schema`: the literal string.
- `reviewer`: `{ name, version?, run_id? }`, as the reviewer names itself.
- `head`: the commit the reviewer says it read.
- `findings[]`: `id?`, `path`, `line`, `end_line?`, `side?` (`new` by default), `severity?`, `text`, `failing_case?`, `evidence?`.

Tervin's fields, never read from the reviewer: `state` (`candidate`, `verified`, `dropped`), `verified_by` (`person`, `block <id>` or `check <name>`), `at`, and the configured reviewer name the row is filed under. `severity` is the reviewer's own word and is drawn verbatim: stack-partner's four and review-voice's three are different scales, and mapping one onto the other would be Tervin's claim. The three sources map without loss: stack-partner's `file` becomes `path` and its `failing_case` doubles as `text`; review-voice's `findingId` becomes `id`; spec 026's lane shape is already a subset.

**Independent Test**: `crates/tervin-app/tests/review_findings.rs`, with `/bin/sh` reviewers: `the_reviewer_receives_the_runs_diff_on_stdin_and_nothing_else`, `each_of_the_three_existing_shapes_reads_into_the_one_shape_without_losing_a_field`, `output_that_is_not_the_shape_is_one_raw_row_pointing_at_the_run`, `a_finding_is_candidate_until_a_person_or_a_check_verifies_it`, `a_finding_on_a_line_outside_the_diff_is_listed_under_the_file_and_not_on_a_hunk`. UI: `review.findings.dom.test.tsx`: `a_finding_row_names_its_reviewer_in_tervins_words`, `a_candidate_finding_is_never_offered_to_send_back`.

**Acceptance Scenarios**:

1. **Given** a reviewer returns two findings, **Then** each is drawn under its hunk as "per <name>, run <id>", `candidate`, with the reviewer's `text` verbatim.
2. **Given** Verify is pressed, or a Block whose command equals the finding's `failing_case` ended non-zero after the review (spec 026's join), **Then** the row is `verified` and says by whom or by which Block.
3. **Given** the reviewer exits non-zero, **Then** the row says "exit N" with its stderr tail and no finding is drawn from partial output.
4. **Given** the head moved since the review, **Then** every finding from it reads "reviewed at <sha8>, the diff has changed since".
5. **Given** a reviewer that is an MCP tool, **Then** it runs as spec 026's lane does, through an agent, and its last message is read into the same shape; Tervin calls no MCP server itself.

### User Story 3 - The pull request loop: open, checks, review threads, back to the agent (Priority: P2)

All GitHub access is the `gh` binary the person already signed in, located by `tervin_core::binaries`. Tervin holds no GitHub token for this story.

**Independent Test**: `crates/tervin-app/tests/pr_loop.rs`, with a `/bin/sh` script named `gh` on a temporary PATH replaying captured JSON and recording its arguments: `opening_a_pull_request_runs_one_gh_command_the_sheet_showed_in_full`, `a_failed_check_is_drawn_failed_with_ghs_own_words_and_its_link`, `an_unresolved_review_thread_is_listed_with_its_author_as_github_reports_them`, `sending_failures_back_attaches_what_the_person_ticked_and_nothing_else`, `merge_is_absent_without_an_approve_verdict_on_the_current_head`, `a_gh_that_is_not_signed_in_says_so_and_sends_nothing`. Live behind `TERVIN_LIVE_GITHUB=1`.

**Acceptance Scenarios**:

1. **Given** a Task in Review with a pushed branch, **When** Create is confirmed on 013's sheet, **Then** `gh pr create` runs once with the title and body shown, the Ledger row is `Actor::Human` and names the host and repository and not the body, and the Task shows the pull request's number and URL as `gh` printed them.
2. **Given** an open pull request, **When** the Task is opened or Refresh is pressed, **Then** checks are listed by name with `gh`'s state, and review threads with author, `path:line` and whether GitHub says they are resolved, under "read through gh at 09:41".
3. **Given** two failed checks and three unresolved threads, **When** the person ticks some and presses Send to agent, **Then** the Thread receives those as attachments: for a check its name, link and the failing log tail `gh` returned; for a thread its text and hunk.
4. **Given** no verdict, or an `approve` recorded against an earlier head, **Then** there is no Merge control and the sentence says which; `gh pr merge --auto` is never run.
5. **Given** `approve` on the current head and checks GitHub reports as passing, **Then** Merge is offered and runs through Tervin Rules as a publishing action by the person.

### Edge Cases

- `gh` is absent, or the login shell did not answer: "not installed" only in the first case; otherwise "Tervin could not check".
- A pull request from a fork, or a repository with no `origin`: Create is absent with the reason.
- A finding or thread on a file the diff renamed: matched by `old_path`, or listed under the file.
- A reviewer returns more findings than the bound: the first are drawn and one line says how many were not.
- Checks still running: drawn as `gh` reports them, with elapsed time and no bar.
- A review thread written by a bot: the author is drawn as GitHub names it; Tervin does not classify authors.

## Requirements

### Functional Requirements

- **FR-001**: `DiffView` gains an optional line handler; the surfaces that do not pass it are unchanged. Comments live on the Task, keyed by `path`, `side`, `line` and the hunk header.
- **FR-002**: Nothing is sent to a Thread or a reviewer that the person did not tick or write. A reviewer's sheet says "Sends this diff (N files) to `<command>`. That program may send it elsewhere."
- **FR-003**: One findings shape and one table. Spec 026's `lane_findings` becomes `findings` with `reviewer` in place of `lane`, opened in the board schema step 013 FR-002 already plans. Specs 020 and 026 read and write this shape; where either still names its own, this spec is the authority (the plan's "Review lanes" row).
- **FR-004**: A reviewer's output is read up to 1 MiB, the socket's own request bound (`ctl.rs:127`) and far past any report a person reads. At most 100 findings per run are drawn: ten times stack-partner's own cap of 10. `text` and `evidence` are capped at 600 characters and `failing_case` at 400, stack-partner's own limits.
- **FR-005**: A reviewer has no timeout. It shows elapsed time and a Stop control; a duration nobody measured would be a claim about when the work ends.
- **FR-006**: Only `verified` findings can be sent to the agent, placed in a verdict note, or posted anywhere. No finding blocks a merge through this spec; spec 020 US3 owns that for review-voice.
- **FR-007**: `gh` is spawned by absolute path with `GH_PROMPT_DISABLED=1` and `GIT_TERMINAL_PROMPT=0`, so a missing sign-in fails instead of waiting on a prompt nobody sees.
- **FR-008**: `locate("gh")` is added to `OUTBOUND_CONSTRUCTS` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` with its site: "reaches github.com or the host `gh` is configured for; carries the pull request's title and body, and read queries for one repository; through gh, with gh's own credential". Tervin's process makes no network call of its own here. `SECURITY.md` says the same.
- **FR-009**: Pull request state is read when the Task opens, when the window regains focus and on Refresh. There is no timer in this spec.
- **FR-010**: A verdict records the head commit it was given on. Merge requires `approve` on the current head. No path merges without a verdict, including one started by an agent or a routine.
- **FR-011**: The capability rows for line comments, outside reviewers and the pull request loop are each `Partial` until observed against a real Thread, a real reviewer and a real repository, and say what was not.
- **FR-012**: This changes the IPC command surface (comments, reviewers, findings, the `gh` reads and writes), the board's schema in `tervin-work` (comments, findings, the verdict's head), and what the classifier says about `gh pr create` and `gh pr merge`. A plan and an adversarial review are on record before any of them is edited.

### Key Entities

- **Line comment**: Task, path, side, line, hunk header, text, sent at.
- **Reviewer**: name, command.
- **Finding**: the shape above, plus Tervin's state.
- **Pull request view**: number, URL, head, checks, threads, read at.

## Success Criteria

- **SC-001**: In the recording runtime, the bytes a Thread receives from Send equal the ticked comments and their hunks, and no other part of the diff.
- **SC-002**: Fixtures in all three existing shapes round-trip through `tervin.findings/v1` with every field accounted for.
- **SC-003**: With no verdict on the current head, no sequence of presses in the tests reaches a `gh pr merge`.
- **SC-004**: The recording `gh` sees no argument and no stdin that the sheet did not show.

## Assumptions

- `gh pr checks --json`, `gh pr view --json` and `gh run view --log-failed` return what US3 needs. Whether a thread is resolved is not in `gh pr view --json` as far as is known and may need `gh api graphql` on `reviewThreads`. None of this was run against an installed `gh` (unverified).
- A reviewer command reading a diff on stdin fits review-voice's local mode (020 US5) and stack-partner; neither was run.
- Spec 013 FR-002's schema step is still unopened when this lands.

## Decisions for the owner

- **Create through `gh` or through spec 015's token adapter.** 013 US5 names the adapter. `gh` needs no token in Tervin and is what this spec's reads use. Proposed: `gh` first, the adapter when 015 lands.
- Whether a reviewer may also be declared in `.tervin/`, which arrives with a clone and would need the directory's consent. Left out here.
- A refresh timer for an open pull request (60 s would be 60 reads an hour against `gh`'s 5,000). Proposed: none.
- Whether findings from a sidecar (spec 041) and from a reviewer share the "From reviewers" grouping or are listed apart.
