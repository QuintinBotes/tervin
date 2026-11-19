# Implementation Plan: The review loop

**Branch**: `043-review-loop` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/043-review-loop/spec.md`, checked against the tree at `5049452` (`plans-018-022`).

## Summary

Three additions to Review, each on top of what spec 013 owns. US1: a comment addressed to a diff
line, stored on the Task, sent to the Task's Thread as one `send_input` whose attachments are
`Attachment::Diff` of each commented hunk. US2: outside reviewers declared in `reviewers.toml`
beside `agents.toml`, spawned with the Run's diff on stdin, their stdout read into one findings
shape, `tervin.findings/v1`, parsed by a pure module in `tervin-work` and stored in one board table
that specs 020 and 026 also write. US3: the pull request loop through the `gh` the person already
signed in: create (on 013's sheet), read checks and review threads, send ticked failures to the
agent, and merge only with `approve` on the current head.

The pure parts come first: the shape reader with its caps, the hunk-header match that marks a
comment stale, and the verdict-on-head rule. Then three board schema steps (line comments, findings,
the verdict's head), the commands, the classifier's reading of `gh pr create` and `gh pr merge`, and
the one outbound construct, `locate("gh")`.

Protected, each covered by one `review-gate.md` (T002): three board schema steps; about fourteen new
IPC commands and a reshaped `task_verdict`; the classifier change for `gh pr`; a new outbound
construct; a new `append_run` call site per `gh` write; and the change to `give_verdict` so an
approve on a Task with an open pull request records and does not squash locally (Q1).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Review and Settings.

**Primary Dependencies**: none new. `gh` is the person's own binary, resolved by
`tervin_core::binaries::locate`.

**Storage**: board schema, three steps, each taking the next free `SCHEMA_VERSION` (5 today,
`crates/tervin-work/src/store.rs:53`) when it lands: `line_comments`, `findings`, and `verdicts.head`.
Specs 001, 012, 013, 014, 015 and 030 also want steps; a shipped step is never edited. `reviewers.toml`
in `tervin_core::paths::config_dir()`, read only; Tervin writes no reviewer file.

**Testing**: unit tests in `crates/tervin-work/src/findings.rs`; `crates/tervin-app/tests/review_comments.rs`
with a real temporary repository and the ACP fixture peer (`crates/agent-runtime/tests/acp_session.rs`)
over a real pipe recording the prompt bytes; `review_findings.rs` with `/bin/sh` reviewers;
`pr_loop.rs` with a `/bin/sh` script named `gh` on a temporary PATH replaying JSON and recording
argv and stdin; the live test behind `TERVIN_LIVE_GITHUB=1` against the repository named in
`TERVIN_LIVE_GITHUB_REPO`, never the project's own `origin`.

**Constraints**: nothing reaches a Thread or a reviewer the person did not write or tick (SC-001,
SC-004); a candidate finding is never sent, put in a note or posted; no reviewer timeout, elapsed
time and Stop instead; `gh` with `GH_PROMPT_DISABLED=1` and `GIT_TERMINAL_PROMPT=0`; no path to
`gh pr merge` without `approve` on the current head (SC-003); `--auto` never.

**Scale/Scope**: one new module in `tervin-work`, two in `tervin-app` (`reviewers.rs`,
`pull_request.rs`), edits to `work.rs`, `store.rs`, `model.rs`, `classify.rs`, the Review surface on
048's `DiffView`, Settings, `SECURITY.md`, `docs/ARCHITECTURE.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Findings are "per <name>, run <id>" and `candidate` until a person or a Block verifies; severity is the reviewer's word, never mapped; checks are `gh`'s words; "read through gh at 09:41"; three capability rows `Partial` until observed. |
| II Real-thing testing | Pass | Real repository and worktree; the ACP fixture peer over a real pipe; real spawns of `/bin/sh` reviewers and a `gh` script; a real `gh` only behind `TERVIN_LIVE_GITHUB=1`. |
| III Consent | Pass | Each comment is written and Send pressed; the reviewer sheet says what goes to which command and that it may send it on; `gh pr create` runs only what the sheet showed. |
| IV Gate integrity | Pass with required review | Three schema steps, the commands, the classifier change, the outbound construct, the verdict change: T002 before every `[REVIEW]` task. Merge goes through Rules as a publishing action by the person. |
| VII One list | Pass | One findings shape and one table for 020, 026, 041 and 043; one PATH resolver. |
| VIII Smallest change | Pass | `send_input` and `Attachment::Diff` carry comments as they are; `task_verdict`'s Thread-or-attach path is reused; 013's `pr_compose` is the sheet. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `ui/src/surfaces/review/` holds `ReviewSurface.tsx`, `useChanges.ts`,
`useVerdict.ts`, `VerdictBar.tsx` and no `ReviewPanel.tsx`; `DiffViewProps { hunks, mode, attribution }`
and `DiffView` (`ui/src/design/glow/DiffView.tsx:73`, `:110`) with no line handler; the note's sentence
(`VerdictBar.tsx:23`); `task_verdict` (`crates/tervin-app/src/work.rs:1203`) and `give_verdict`
(`:1325`), which on `approve` calls `squash_for_verdict` (`:1412`, `:1545`) and `cleanup_approved`
(`:1418`, `:1620`); `VerdictRecord { id, task_id, verdict, note, actor, created_at }` with no head
(`crates/tervin-work/src/model.rs:399`); `Attachment::Diff { path, patch }`
(`crates/agent-runtime/src/runtime.rs:206`); `send_input` (`:776`); no crate spawns `gh`, and the
classifier names it once, `"gh" => seg.args.iter().any(|a| a == "release")`
(`crates/rules-engine/src/classify.rs:1870`); `locate` (`binaries.rs:232`); `MAX_LINE_BYTES = 1024 * 1024`
(`ctl.rs:127`); git-service's `checkpoint.rs` exists and is not needed here.

### Already built

- None of US1 to US3. Reused as they are: `parse_unified_diff` and `Hunk`/`DiffLine` addresses, the
  verdict's Thread-or-attach path (`useVerdict.ts:109-110`), the ACP fixture peer, `locate`.

### Where the spec is wrong or stale

1. **Approve already merges, locally.** `give_verdict` on `approve` squash-merges the worktree into
   its base and deletes the worktree and branch. The spec's US3 assumes a pushed branch stays open
   for a pull request and that Merge comes later. For a Task with an open pull request the two
   collide. Q1 asks the owner; the default is that `approve` on such a Task records the verdict and
   its head and does not squash, so the merge is `gh pr merge`.
2. **"Opened in the board schema step 013 FR-002 already plans" is not so.** 013's planned step is
   `merge_queue` (013 plan, T002); no step holds `findings`. This plan takes its own steps.
3. **A name collision.** `work.rs` already has `Finding` and `findings_for` for a Spec's findings
   (`:486`, `:3263`). The reviewer's type is `ReviewFinding` and the table `findings` keeps a
   `reviewer` column so the two are never read as one.
4. **Spec 026 has a spec only**, so "spec 026's join" (verifying by a Block whose command equals
   `failing_case`) is built here as the rule, and 026's lanes write into it when 026 lands.
5. **Line numbers moved**: the `gh` mention is `classify.rs:1870`, `send_input` is `runtime.rs:776`,
   `Attachment` is `:195-219`.
6. **Under spec 048** the glow `DiffView` is replaced by `ui/src/design/tervin/DiffView.tsx` (048 T071)
   and Review is redrawn (048 T073); the line handler goes on the new component, not the old.
7. **013 T040 asks the same question as this spec's first decision** (gh as a transport for Create).
   One answer serves both.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Line comments, the tray, Send | Review, on 048's `DiffView` (T071, T073) | 5 |
| Findings on hunks, Verify, "From reviewers" | Review (T073) | 5 |
| Pull request: checks, threads, Send to agent, Merge or its absence | Review, 013's Pull requests view (013 T031) | 5 |
| Reviewers listed from `reviewers.toml` | Settings, Advanced (T091) | 6 |

## Open questions

- **Q1 (new)** On a Task with an open pull request, does `approve` still squash-merge locally?
  Default: no; it records the verdict and its head, and the merge is `gh pr merge` from Review. T025, built by T026.
- **Q2** Create through `gh` or through spec 015's token adapter (also 013 T040). Default: `gh` first,
  the adapter when 015 lands. T031.
- **Q3** May a reviewer be declared in `.tervin/`? Default: no. T032.
- **Q4** A refresh timer for an open pull request. Default: none; open, focus, Refresh. T033.
- **Q5** Sidecar findings (spec 041) and reviewer findings in one "From reviewers" group? Default:
  one group, each row naming its source. T034.

## Project Structure

### Documentation (this feature)

```text
specs/043-review-loop/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-work/src/findings.rs        # NEW: tervin.findings/v1 reader, caps, comment staleness, head rule
crates/tervin-work/src/{lib,model,store}.rs   # line_comments, findings, verdicts.head
crates/tervin-app/src/reviewers.rs        # NEW: reviewers.toml, spawn, stop, verify
crates/tervin-app/src/pull_request.rs     # NEW: gh create, status, send, merge; the outbound construct
crates/tervin-app/src/work.rs             # comments on task_verdict; approve with an open pull request
crates/rules-engine/src/classify.rs       # gh pr create and gh pr merge as publishing
crates/tervin-app/tests/{review_comments,review_findings,pr_loop,task_verdict,nothing_leaves_this_machine}.rs
ui/src/surfaces/review/, ui/src/design/tervin/DiffView.tsx, ui/src/surfaces/settings/, ui/src/lib/api.ts
SECURITY.md, docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Three schema steps rather than one | Comments, findings and the verdict's head land with different stories | One step for all three would hold US1 behind US3's review; each step is small and reviewed once in T002 |
| An MCP-tool reviewer blocked on 026 | Tervin is not an MCP client; the route is an agent, which is 026's lane | Calling an MCP server from Tervin is a separate decision with its own outbound rows |

## Protected surfaces, as built from 2026-11-19

Read against `23f7faab` (`origin/v3-p4-models`). Spec 048 has merged, so the `[UI: after 048 phase
N]` tasks no longer wait on it. Spec 013 is being merged beside this branch (`wave-5-013-review`):
it built `pr_compose` (an offline draft) and Create as an absence naming spec 015, and left `gh` as a
transport to the owner (013 T040). Nothing in this branch calls GitHub: the owner's 2026-11-14
decisions cover pushing this project's own branches, not a `gh` route inside the product, so US3 is
blocked on Q2 (T031) and nothing of it is built.

**Built with no protected change.** US1's comment, tray and Send need no new command and no schema:
`thread_send(thread_id, content, attachments)` already takes `Attachment::Diff { path, patch }` from
the window and passes it through `rebase_attachments` unchanged, as the Specs surface's revision
already sends text to a running Thread. A comment is held in the window for the visit (path, side,
line, the hunk it was written on and its text); Send is one `thread_send` whose attachments are the
commented hunks, each once. A comment is not stored on the Task, so with no running Thread Send is
absent with that sentence, and comments do not travel with a verdict (AS4 and AS5 are deferred, with
the `line_comments` step and `task_verdict`'s `comment_ids`, which this branch does not attempt). The
findings shape is a pure module, `tervin-work/src/findings.rs`, with no store and no command.

Two surfaces are reviewed, each on its own, with a verdict asked per piece.

### Surface 1: the IPC command surface, outside reviewers (T013, T014)

Three commands, registered in `crates/tervin-app/src/lib.rs`'s `generate_handler!` in the same
commit as their `api.ts` wrappers and first `invoke()` callers. Nothing is persisted: a run, its
findings and their state (candidate, or verified by the person) live in the window for the visit,
so there is no board schema step (FR-003's table is deferred with it). A verified finding reaches an
agent only by being added to the comment tray and sent through `thread_send`, unchanged.

- **R1. `reviewer_list()` → `{ file, reviewers: [{ name, command: [string] }], problem? }`.** Reads
  `tervin_core::paths::config_dir()/reviewers.toml` on every call (no watcher, no cache), refusing a
  file past 64 KiB. The format is `[[reviewer]]` tables with `name` and `command`, an argv array
  (no shell, so no word splitting); unknown keys are refused. A name is 1 to 64 characters and
  unique; a command is non-empty, with no empty element and no NUL, and its first element an
  absolute path (R2 step 2, added after round 1). Any error empties the list and
  says why in `problem`; an absent file is an empty list with no problem. Tervin never writes the
  file, and a reviewer cannot be declared in `.tervin/` (Q3's default).
- **R2. `reviewer_run(run_id, name, command, root?, input)` → `ReviewerRun`.** Revised after round 1
  (`reviews/ipc-round1.md`): Tervin no longer runs git for a reviewer, no longer resolves a name on
  a PATH, and no longer hands on its environment.
  1. `run_id` is the window's (1 to 64 of `[A-Za-z0-9-]`), so Stop can name a run before this
     answers; an id already running is refused.
  2. `reviewers.toml` is read again through R1's loader, and the run is refused unless an entry
     named `name` exists and its `command` equals `command` exactly. R1 gains one rule:
     `command[0]` must be an absolute path to an executable file, so the sheet shows the program
     that runs, there is no PATH lookup (no login-shell probe), and `argv[0]` is that path, as the
     file wrote it.
  3. `input` is the change set as the window drew it, written as unified diff text by the window
     from the `FileDiff`s Review already holds (`git_diff`'s answer, untracked files included under
     its existing bound): per file a `diff --git` header and its hunks, a binary file as git's
     "Binary files differ" line. The host writes `input` and nothing else; it reads no file and runs
     no git for a reviewer, so a textconv, a filter, a submodule, a FIFO, a nested checkout or a
     lazy fetch is reached only by the `git_diff` read Review already makes to draw the change set,
     unchanged by this spec. The sheet says "Sends the N files drawn here to `<path> <args>`. That
     program runs as you and may read other files or send what it is given elsewhere." `files_sent`
     is N, the count of files the window wrote.
  4. `root` goes through `confined_to_project` and is only the working directory.
  5. The environment is cleared, then `HOME` (as Tervin has it) and `PATH=/usr/bin:/bin:/usr/sbin:
     /sbin` (launchd's, stated as such) are set; nothing else of Tervin's environment reaches the
     program. A reviewer that needs a key or a longer PATH sets it itself, in its own script.
  6. Spawned by the absolute path with `command[1..]`, no shell, cwd from (4), stdin, stdout and
     stderr piped, `kill_on_drop`. No process group of its own: Stop ends the process Tervin
     started, and the sheet says a process it starts in the background is not stopped by Stop.
  7. Concurrently: `input` is written to stdin and stdin closed; stdout is read in chunks into a
     buffer that refuses to grow past 1 MiB (one byte more ends the run as `overflow`, the process
     killed, nothing read); stderr is read keeping the last 4 KiB; the exit is waited for. A read
     error on stdout ends the run as failed. There is no timeout (FR-005).
  8. One `select!` in the run's task decides the outcome, once: completed (exit observed and stdout
     at EOF), overflow, failed, or stopped (R3). The answer: `{ run_id, reviewer, command,
     files_sent, input_written: { complete, bytes }, exit: { code?, signal? }, outcome,
     stderr_tail, read? }`. `read` (`tervin_work::findings::read_findings` over stdout) is present
     only for `completed` with exit code 0 and the whole of `input` written: a reviewer that closed
     its input early answered about part of the change set, and nothing is drawn from it. Nothing
     else is sent anywhere and nothing is written.
  9. The reviewer's `head` is the reviewer's claim and is drawn as "per <name>". Whether the change
     set has moved since is the window's comparison of the `FileDiff`s it sent with the ones it
     holds now, drawn as "the diff has changed since this review".
- **R3. `reviewer_stop(run_id)` → `bool`.** Sends a request carrying a reply channel to the run's
  task and awaits the reply. The task replies `true` only from the `select!` arm that chose
  `stopped`, where it kills the process through tokio's `Child::start_kill` (the pid tokio holds
  until it reaps it, so it cannot have been reused) and stops reading. If the run's outcome was
  already decided, the request is never read, the reply channel is dropped, and Stop answers
  `false`: a run that published findings was not stopped, and a stopped run publishes none. A
  process the reviewer started that keeps stdout open after its parent exits keeps the run
  `running`, with Stop available; Stop then ends the run without signalling anything, since the
  process Tervin started has already been reaped, and the answer says the output was held open by
  a process Tervin did not start and did not stop. Quitting Tervin is not Stop; the sheet says so.

`docs/ARCHITECTURE.md` names `reviewers.rs`; `SECURITY.md`'s "Two things that enumeration does not
cover" gains a reviewer beside an agent: a separate program the person named by its path, run as
them, handed the change set drawn in Review on stdin, `HOME` and a fixed `PATH`, and nothing else;
it can read files and reach the network on its own. No `OUTBOUND_CONSTRUCTS` row: Tervin's process
opens no connection.

### Surface 2: the rules engine's classifier, `gh pr create` and `gh pr merge` (T020, T021)

- **C1.** Revised after round 1 (`reviews/classifier-round1.md`): read by position, not by scanning
  every word. In `crates/rules-engine/src/classify.rs`'s publishing section, beside the unchanged
  `gh … release` arm, `gh`'s words (the segment's `args` after wrappers are looked through) are read
  as gh reads them: the first word not starting with `-` is the command. When it is `pr`, the words
  after it are read skipping `-R`/`--repo` and its value (`-R x`, `-Rx`, `--repo x`, `--repo=x`)
  and `--help`, and the next word is the verb.
  - Verb `create` or `new` (create's alias): rule `publishing.pull_request`, `High`, Publishing and
    Network, reason "Can push a branch and open a pull request on the remote with `gh`.", side
    effect "Tervin cannot take back a push or an opened pull request."
  - Verb `merge`: the same rule, reason "Can merge a pull request, or change how it merges, on the
    remote with `gh`.", side effect "Tervin cannot undo a merge on the remote." (`--disable-auto`
    changes how it merges; `--dry-run` belongs to create, which says "can".)
  - A command word or a `pr` verb that is not plain text (any character outside letters, digits,
    `-` and `_`, as in `merge</dev/null` or `"$verb"`), or a `pr` with no verb word Tervin can
    read: rule `gh.unread`, `Moderate`, reason "Tervin could not read which `gh` command this
    runs." This is the floor an unreadable line already gets, so a spelling the reader cannot settle
    is asked about rather than rated Low.
  - Every other `pr` verb (`view`, `checks`, `list`, `diff`, `status`, and the writes `close`,
    `comment`, `edit`, `review` that stay as they are today), and every word after the verb, is not
    read by this rule, so `gh pr view merge` is not a merge.
  - `exec -la name gh …` is read by the existing `exec` wrapper as running `name`; that is a defect
    of the wrapper for every program, not of this rule, and is filed as #269 rather than fixed
    here. A `gh` alias (`gh alias set`) is not read and nothing claims it is. `explain.rs` is
    unchanged: Guided mode says the classifier's reason, one sentence.

Today both lines rate Low, so an agent's `gh pr merge` is not asked about; this only raises
ratings: the two verbs to High and an unreadable `gh` command to Moderate.
