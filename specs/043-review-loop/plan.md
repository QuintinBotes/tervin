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
