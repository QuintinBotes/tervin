# Codex review of the built diff, round 1 (the only one)

gpt-6.3-astra, read-only, 2026-12-22, of `caaac1ed`. The verdict was NO-GO. What was done with each
finding, in the commit after it; that commit has not itself been reviewed. The reviewer's text
follows unchanged.

| # | Done |
|---|---|
| 1 | Fixed: Save refuses `spec_too_large`, and a launch refuses a `spec.md` it cannot read. A missing `spec.md` still launches. |
| 2 | Fixed with the Spec operation lock. The race with an outside editor inside `replace_beside` predates this and is left. |
| 3 | Fixed: `expectedProject` on `question_resolve`. |
| 4 | Fixed: the answers are read again after the fetch, and a difference is `stale_preview`. |
| 5 | Fixed: Orbit and a partner's implementation refuse too. |
| 6 | Fixed: only a bullet under `## Clarifications` counts. |
| 7 | Fixed: a bullet that also holds a longer marker's text does not answer the shorter one, and a blank answer answers nothing. |
| 8 | Fixed: tilde fences are read as code by the parser and the writer. |
| 9 | Fixed: only line ends become spaces. |
| 10 | Fixed: Resolve is disabled while a Save is running. |
| 11 | Fixed: a refusal is not drawn beside a file read after it was asked. |
| 12 | Left: the detail is stale until "Check the file again", as for every other save on this surface. The host refuses a second Save. |
| 13 | Left, predates this: the button is offered and the host refuses the launch with the reason. |
| 14 | Fixed: a session ends at a heading of its own level or above. |

---

Reviewed commit `caaac1ed` against the plan, contract and architecture. **I found three P1 issues, seven P2 issues and four P3 issues.**

The ordinary Resolve → Save flow respects the owner's decision. The failures are in file handling, concurrent operations, alternative launch paths and the definition of a resolved marker.

## P1 — Release blockers

### 1. Save can make an unanswered marker disappear from every count

**Introduced by this commit.** `crates/tervin-app/src/speckit.rs:229,375–385,881–883` and `crates/tervin-app/src/work.rs:3782,5133`

**Input:** A valid 262,140-byte `spec.md` containing two unanswered markers. Resolve one with `SSO` and press Save.

The proposed text passes `parse_spec`, but the added section takes the file past `MAX_MEMBER_BYTES` (262,144 bytes). Save reports success. The next `read_snapshot` refuses the file, and `Feature::open` parses an empty string instead.

The remaining unanswered marker disappears from the count. The imported Task's card reports zero and its launch passes the new clarification check.

The same launch bypass exists for an externally oversized, unreadable or missing feature file.

Save needs to enforce the reader's size limit before replacement. Launch needs to distinguish an unreadable feature from a readable feature with zero open questions.

### 2. Two concurrent Saves can lose a successfully saved answer

**Introduced by this commit.** `crates/tervin-app/src/speckit.rs:338–385` and `crates/tervin-app/src/commands.rs:10741–10765,10848–10853`

**Input and execution order:**

1. Window A starts Save with decision Q1.
2. Window B resolves Q2 and starts Save with Q1 and Q2.
3. Both replacement operations finish comparing the original file before either renames its temporary file.
4. B renames first. A renames second.

Both return success. The final file contains only Q1, although B reported saving both answers.

`save_answers` does not acquire the existing board-wide `spec_operation` lock. The late byte comparison cannot serialize two writers.

An outside editor can also lose an edit made between that comparison and the rename. That narrower external-editor race **predates this commit** in `replace_beside`. The new Save inherits it.

### 3. Resolve can record a decision against the wrong project

**Introduced by this commit.** `ui/src/surfaces/specs/useSpecs.ts:588–599`, `crates/tervin-app/src/work.rs:2053–2055`, `crates/tervin-app/src/speckit.rs:271–274,295–311`

**Input:** Projects A and B are two checkouts containing byte-identical `specs/001-x/spec.md`. The window displays A. The host switches to B before it handles A's Resolve request.

The feature name, marker reference and file digest all match in B. Resolve records A's answer under B's project key. The window's completion guard can suppress the reply, but the decision has already been committed.

Save carries `expectedProject`. Resolve needs the same binding to the project of the displayed list.

## P2 — Correctness issues

### 4. A launch can send an answer that the file no longer holds

**Introduced by this commit.** `crates/tervin-app/src/work.rs:7735,7972,8262`

**Input:** Save `SSO`, open the launch preview, then edit the clarification bullet externally to say `Passkeys`. Submit the existing preview.

The second check sees zero open questions and permits launch. The prompt uses `prepared.decisions` and sends `SSO`.

There is also a window after the check at line 7972, including the Git fetch, during which removing the bullet does not prevent launch.

The preview needs to retain and revalidate the feature snapshot or its decisions before launch.

### 5. Orbit and partner launches bypass the refusal

**Pre-existing launch paths, omitted from this commit's new gate.** `ui/src/surfaces/board/useBoard.ts:788–800`, `crates/tervin-app/src/orbit.rs:1539–1552,1591–1597`, `crates/tervin-app/src/partner.rs:851–903,1229–1264`

**Input:** Import T001 with no dependencies from a committed feature containing one open marker. Resolve without saving. Choose Run with Orbit or hand the Task to an available partner in implementation mode, with the respective runtime and permissions available.

Neither path checks the feature's open questions. Orbit can move the Task into In progress and start. Partner can start its implementation process.

The ordinary `task_launch` refusal does not cover these routes.

### 6. A bullet outside Clarifications resolves an unanswered marker

**Pre-existing parser defect, now used by the new launch gate.** `crates/block-engine/src/speckit.rs:288–304,337–339`

**Input:**

```md
## Requirements

- **FR-001**: Use [NEEDS CLARIFICATION: which method?].

## Rejected alternatives

- Q: which method? → A: Passwords
```

The parser collects clarification-shaped bullets throughout the document. There is no check that the current section is `## Clarifications`.

The marker reads resolved with `Passwords`, the card counts zero and launch is permitted. Resolve is refused as already decided.

### 7. The parser still lets one answer settle unrelated markers

**Pre-existing matching defect, only partially corrected by this commit.** `crates/block-engine/src/speckit.rs:343–364`

**Input:**

```md
## Clarifications

- Q: Which colour is the border? (mobile) → A: Grey

## Requirements

[NEEDS CLARIFICATION: which colour]
[NEEDS CLARIFICATION: which colour is the border?]
```

Neither normalized marker equals the entire bullet question. The fallback therefore matches both markers by substring. Both read resolved with `Grey`.

There is a second false-positive case at lines 94 and 338. A bullet ending `→ A:   ` can capture whitespace, which is trimmed into `Some("")`. An empty answer then counts as resolved.

The new exact-match preference fixes the specific regression test, but ambiguity and blank answers remain.

### 8. Save can successfully write the answer inside a code example

**Writer introduced by this commit. Parser limitation pre-existing.** `crates/tervin-app/src/speckit.rs:421–429,454–469` and `crates/block-engine/src/speckit.rs:265,394`

**Input:**

````md
# Example

~~~md
## Clarifications
## Example heading
~~~

## Requirements

[NEEDS CLARIFICATION: which method?]
````

Both implementations recognize only lines beginning with three backticks as fence delimiters. Save finds the example's `## Clarifications` and inserts today's session inside the tilde fence.

The verification parser makes the same mistake, so Save succeeds and the question reads resolved despite the bullet being part of a Markdown code example.

### 9. Save changes meaningful whitespace in an answer

**Introduced by this commit.** `crates/tervin-app/src/speckit.rs:363–365,405–412`, `crates/tervin-app/src/work.rs:7893`

**Input:** Resolve with `The literal value is "a  b"` containing two spaces between `a` and `b`.

`split_whitespace().join(" ")` writes `"a b"` into the file. The contract permits converting line ends into spaces. This also collapses ordinary spaces and tabs.

The verification and `is_written` checks use the same transformation, so Save succeeds. The launch prompt subsequently sends the original two-space decision. The file and the agent receive different answers.

### 10. An older Resolve response can overwrite the result of a successful Save in the window

**Introduced for spec-kit by this commit, using existing operation handling.** `ui/src/surfaces/specs/SpecFiles.tsx:766–781`, `ui/src/surfaces/specs/useSpecs.ts:409–419,588–609,628–635`

**Input:** Q1 has an unsaved decision. Q2 is unanswered. Press Save, then Resolve Q2 while Save is in flight. Let Resolve read the file before Save replaces it, but deliver that Resolve response after Save's successful reread.

Resolve remains clickable while `busy`. Both operations share `reading.current`, and `adopt` accepts both replies.

The older response restores the pre-Save document and count. Q1 appears unsaved again despite being on disk. Either operation's completion can also clear `busy` while the other is running.

## P3 — Window and placement defects

| Finding | Location and origin | Concrete behavior |
|---|---|---|
| **11. Stale Save refusal** | `useSpecs.ts:565–585,672–679` — introduced | Start Save, then press Check the file again before the refusal arrives. The newer read can land first. The old refusal still passes the selection guard and appears beside the newer document. |
| **12. Selection round trip leaves stale detail** | `useSpecs.ts:354–369,409–416,628–633` — existing pattern extended by this commit | Start Save on A, select B, then reselect A before replacement. The new selection reads the old file. Save's later reread updates A's list row but the generation guard drops its detail. The row can show zero while the panel still offers Save. |
| **13. Clarifying card still offers Assign agent** | `ui/src/surfaces/board/useBoard.ts:971–972,1034` and `ui/src/design/tervin/Board.tsx:44–47` — pre-existing | A newly imported Task with an open marker gets the Clarifying label and a disabled menu launch, but its Assign agent button remains enabled. The ordinary host launch subsequently refuses it. |
| **14. Session placement can change heading ownership** | `crates/tervin-app/src/speckit.rs:459–468` — introduced | An older `### Session 2026-12-20` containing a `#### Rationale` subsection receives today's new session immediately before `#### Rationale`. That existing subsection now belongs to today's session. The search stops at every heading regardless of depth. |

## Checks that held

- The normal Resolve path leaves `resolution` null and the marker open until the file contains its answer.
- Reverting a saved bullet reopens the marker independently of `written_to_file_at`.
- `spec_approve` still refuses spec-kit IDs through `work.rs:4285–4291`.
- The ordinary feature-name validation, exact directory spelling, descriptor-based reads and Save's expected-project check are present.
- The pure insertion function preserves the original byte slices. I found no direct deletion or rewriting of existing file bytes by that function itself.
- A normal project switch retires old completion callbacks. A simple A-to-B selection switch prevents A's refusal from appearing inline on B.

**Verification scope:** Read-only static review of `git show HEAD`, the surrounding implementation, contracts and tests. I did not run builds or tests because they can write artifacts. The concurrency findings are concrete execution interleavings derived from the code. No repository files were changed.

## Verdict: NO-GO

The file-size bypass, concurrent lost update and cross-project Resolve are independently sufficient to block this commit.
