# Spec 051: the review gate (T037, T057)

**Status (2026-11-16): round 1 has run twice and every finding is answered; round 2 has not
run.** Two independent runs of the round 1 brief, against `a559ac9`, are recorded unedited:
[review-round1.md](review-round1.md) (run A) and [review-round1b.md](review-round1b.md) (run B).
Both say NO-GO for T039 and T041. They split on T036: GO in A, NO-GO pending specification in
B. Each finding of both is answered in "Round 1 findings and answers" below, and the brief is
amended to the design those answers produce.

T038 and T040, GO in both runs, are written and committed skipped until T039 and T041 are built
(tasks.md). Nothing else this gate covers is built. T036, T039, T041, T042 and T043 do not start
until round 2 (T057, `docs/superpowers/plans/2026-11-16-051-review-brief-round2.txt`) has run
against this amended brief and its verdicts are recorded beside round 1's.

Requested as `CLAUDE.md` requires for a change to the IPC command surface in `tervin-app`: a
read-only Codex review (`codex exec --sandbox read-only`), given this file, `spec.md`,
`plan.md`, `tasks.md`, both round 1 records, `docs/ARCHITECTURE.md` ("The project's `.tervin/` is
somebody else's text" and "The keyboard on a pane, and what a picker is allowed to send"),
`crates/block-engine/src/workspace_dir.rs`, `ui/src/lib/session.ts`, `ui/src/lib/layouts.ts`,
`ui/src/lib/panes.ts`, `ui/src/lib/store.ts`, and the two skipped test files.

## What is protected here, and what is not

| Task | Area | On `CLAUDE.md`'s protected list |
|---|---|---|
| T038, T039 | Two new IPC commands, `workspace_layout_read` and `workspace_layout_dirs` | Yes, the IPC command surface |
| T039 | Discovery's read of `.tervin/` (`workspace_dir.rs`) | No, but it is the `.tervin/` boundary and its `no_route_here_writes_or_runs_anything` guard |
| T040, T041 | What a committed file may make a pane do | No, but it is the `.tervin/` boundary and constitution principle III |
| T043 | A new `tervin ctl` verb, only if Q7 says yes | Yes, a command surface of `tervin-app` |
| T036 | Broadcast membership | No; it decides what reaches a pane, so it is reviewed |

No task changes a SQLite schema, the shell-integration hooks, the rules engine, approvals,
audit, or the ledger's seal.

## Depends on, outside this spec

**GitHub issue #190**, fixed on its own branch (`fix-picker-control-chars`, from the wave 0
head): `writeToPane` (`ui/src/components/TerminalPane.tsx:1594`) refuses only CR and LF, so a
stored command carrying Ctrl-O runs in zsh without a Return, which both runs reproduced. The
fix refuses C0, DEL and C1 at the picker write boundary. **T041 and T042 depend on it.** It is
not edited on this branch. The refusal at the review screen is this spec's own, and is T041's.

## The brief, amended after round 1

Round 1's brief is at `a559ac9`; the claims below replace it. HOLDS or DOES NOT HOLD is asked of
each, and GO or NO-GO of each task.

**(a) `workspace_layout_read(path)`** (T039; `crates/tervin-app/src/commands.rs`, and discovery's
read in `crates/block-engine/src/workspace_dir.rs`).

1. `path` is matched against the `Member::Layout` entries of the one discovery the request makes,
   for the root it returns, and is never joined to a filesystem path. A path that names a listed
   problem answers `layout_unusable` with the problem's sentence; anything else not listed
   answers `no_such_layout`. Claim to check: some `path` reaches a file that is not a listed
   layout of that discovery.
2. The route reads nothing itself. Its core is `committed_layout(store, root, found, path)`,
   which takes the `Workspace` it checks consent against (`given` for `found.digest`, else
   `workspace_not_enabled`) and returns the text discovery kept from the read that produced that
   digest. The Tauri command is `discover`, then this, with nothing between. Claim to check: any
   byte reaches the caller that was not hashed into the digest consent was checked against.
3. Discovery reads a layout through one held handle: `.tervin/` is opened as a directory and the
   layout is reached from it by `openat`, one component at a time, with no link followed at any
   component (the layouts directory included); the file is opened non-blocking, `fstat`ed on the
   handle and refused unless it is a regular file, and read through `take(MAX_MEMBER_BYTES + 1)`,
   one byte over being reported as too large. The bytes read are the bytes hashed and the bytes
   kept, and the text is not serialised into the listing. Every other member gets the
   non-blocking open, the regular-file check on the handle and the bound while reading, and keeps
   today's admission of a link that resolves inside `.tervin/` (`workspace_dir.rs:44-62`). Through
   rustix's safe `openat` and `fstat` (rustix 1.1.4 is already in the lockfile, through
   `tempfile`), so `workspace_dir.rs` gains no `unsafe` and no `OpenOptions`, and
   `no_route_here_writes_or_runs_anything` gains rustix's writing flags as needles. Claim to
   check: a layout's bytes are read through a link, from something other than a regular file,
   past the bound, or twice; or the opener can write.
4. It returns the kept text, the canonical repository root and the digest, and nothing else;
   Rust parses no pane. (Held in both runs.)
5. It is gated on consent. (Held in both runs.)

**(a′) `workspace_layout_dirs(dirs)`** (T039, new).

1. For each string the window sends: refused `not_relative` without touching the disk if it is
   absolute, empty or holds a NUL; otherwise joined onto the current project root,
   canonicalised, and answered with the resolved path when it is a directory inside the root,
   or refused `missing`, `not_a_directory`, or `outside` with a sentence naming where it led. The
   list and each string are bounded. The answer carries the root it was made against. Not gated:
   it says where a directory in the open project leads, which `fs_list_dir` already says
   (`commands.rs:10660-10692`). Claim to check: a directory is answered as resolved that is
   outside the root, absent, or not a directory; or an answer discloses something the window
   could not already learn.
2. The spawn is given the resolved path. **Not closed:** `pty_spawn` changes directory by path
   (`commands.rs:339-352`), so a link swapped into that path after the answer and before the
   spawn is followed, as it is for every caller. Claim to check: whether that residual needs
   closing for a committed layout in particular.

**(b) `fromCommitted(text, root, answers?)`** (T041; `ui/src/lib/layouts.ts`), the only reader
of a committed layout's panes, and the shared path it opens through.

1. Each pane is classified from the raw object, before `parseSnapshot` forgives anything, by a
   table typed `satisfies Record<keyof SavedPane, "kept" | "dropped" | "directory">`: kept are
   `id`, `title`, `name` and `command`; `cwd` is the directory, decided by (b)2; dropped are
   `program`, `args`, `env`, `profileId`, `remote` and `backendId`. Every dropped key present is
   named, whatever its value. The pane is built from kept fields only, so a key the table does not
   know is not read. Claim to check: any field of a committed pane reaches `pty_spawn` other than
   the directory (b)2 decides; a forbidden key present is not named; or a field added to
   `SavedPane` compiles without being classified.
2. A directory that is absolute or climbs past the root lexically opens at the root, with a
   sentence, and is not sent to the host; an empty one opens at the root. A relative one is
   answered by (a′), and nothing can open until it is. A refused answer opens at the root, and
   the review says why: missing, not a directory, or outside with where it led. The review shows
   where each pane opens. Claim to check: a pane's shell starts anywhere other than where the
   review says, or outside the repository.
3. A command holding any Unicode control character (C0, which takes in CR, LF, tab and ESC; DEL;
   C1) is refused: the review shows it with its code point and the reason, the pane opens with
   nothing typed, and the rest of the file is unaffected. At delivery, `writeToPane` refuses the
   same class (#190). Claim to check: a stored or committed command reaches a pane carrying a
   control character, or the review shows as typed a command that will not be.
4. Before anything recurses: each tab's tree is parsed in a `try` and walked with an explicit
   stack, and depth past 16, more than 128 nodes, or more than 32 panes refuses the file whole.
   Claim to check: a layout within `MAX_MEMBER_BYTES` makes the window recurse past a bound,
   throw, or open more than 32 panes.
5. A pane belongs to one tab. `planRestore` gives a pane to the first tab whose tree names it and
   drops later references, which collapse as a missing pane's do, for every snapshot: a restored
   session, a launch configuration saved here, and a committed layout, whose review names each.
   Claim to check: one pane in two tabs' trees after `planRestore`.
6. `fromShape` takes a share only when it is a finite positive number, and an equal share
   otherwise, for every snapshot. Claim to check: a share that is negative, zero or not finite
   reaches `PaneTree`.
7. `paneFromSaved` copies `name`, for every launch configuration. `id`, `name`, `title` and
   `command` are drawn as React text, as the existing sinks draw them (held in both runs). Claim
   to check: any of them is rendered as markup or reaches a notice as anything but text.
8. Open re-reads (a) and (a′) and compares the text, the root and every directory answer with
   the ones the review was drawn from. On any difference, or a refusal, nothing opens and the
   review is redrawn from what is there now, saying what changed. Otherwise it opens the
   configuration that review drew, through `openLayout`, and nothing else. Claim to check: Open
   opens anything other than the snapshot on screen, or opens after consent was withdrawn or
   went stale, or after the file, the root or a directory changed.

**(c) Broadcast membership** (T036; `ui/src/lib/store.ts`).

1. One path decides. `toggleBroadcast()` leaves out a pane bound to a Thread (`pane.threadId`) or
   on the alternate screen, read from `ui/src/lib/altscreen.ts`, where the set `TerminalPane.tsx`
   keeps today (`:2468-2504`) moves with an `isOnAltScreen` reader, so the store imports no
   component. The chord (`App.tsx:3837-3844`) and the palette row (`CommandPalette.tsx:824-833`)
   both call it as they do now, with no argument either could leave out. Claim to check: a
   left-out pane is a member after either entry point.
2. Fewer than two panes left in: broadcast is not switched on, and the notice names each pane
   left out, why, and that broadcast needs at least two panes it does not leave out. The
   focused pane left out while two others are in: switched on, and the notice says typing in
   this pane reaches only it. Claim to check: a broadcast is switched on with fewer than two
   eligible members. **Corrected after round 2** ((c)2): the claim was "a broadcast that fans
   out to nobody", which does not hold as written. A broadcast of eligible A and B, typed into
   from a left-out C, fans out to nobody on purpose, and two eligible members can both be
   exited or unreachable. Eligibility is what switching on promises; delivery state is
   disclosed separately, on each member's mark (`describeBroadcast`), and skipped at delivery
   (`broadcastTargets`, `TerminalPane.tsx:1833`).
3. `addToBroadcast(paneId)` acts only while a broadcast is on, only on a pane in the broadcast's
   tab, and changes nothing for a pane already a member. Membership never grows by itself; it
   grows only by that row. `Broadcast`'s comment (`store.ts:624`) and `survivingBroadcast`'s
   (`:727`) say so. Claim to check: a pane outside the tab, or a pane twice, is a member.
4. Unchanged, and held in both runs: a member that starts an agent stays a member (Q5's default);
   the secure-input hold (`terminal-secureinput.dom.test.tsx:259`); one paste confirmation
   covering the group, framed for each member (`TerminalPane.tsx:1888-1916`); the sentence that
   nothing gates a broadcast (`store.ts:701-704`). Claim to check: any assertion holding these
   has to change.

**(d) `tervin ctl split`** (T043; only if Q7 says yes; design only).

1. The socket is opt-in (Bridge) and owner-only; the verb is refused while it is off. (Held.)
2. The directory gets `open-tab`'s check (`ctl.rs:1017-1075`): canonicalised, a directory, and
   inside the project **or the owner's home** (`contained_by`, `commands.rs:10599`). (Held, with
   the test wording corrected.)
3. The verb carries a direction and a validated directory and nothing else; it types nothing and
   submits nothing. `send-text` fills a prompt, and with `submit: true`, when Rules allow it,
   submits (`ctl.rs:925-928`); split has neither a text nor a submit field. Claim to check: a
   split can cause bytes to reach a prompt.
4. Each split writes `open-tab`'s audit pair, best effort as that route's is, and records that the
   window was asked, not that a split appeared. (Held.)

**(e) Nothing in this spec delivers to a pane a byte a line editor reads as a command.** No new
code appends CR or LF (`steprunner.ts` stays the only appender in `ui/src`), and no stored or
committed command carrying a control character is typed: refused at the review by T041 and at
`writeToPane` by #190. Claim to check: any path in this spec writes a C0, DEL or C1 byte from a
stored or committed command, or a CR or LF of its own.

## Round 1 findings and answers

Run A is [review-round1.md](review-round1.md); run B is [review-round1b.md](review-round1b.md).
"Where" names the section of plan.md, the task, and the test that holds it, if any.

| # | Run | Finding | Answer | Where |
|---|---|---|---|---|
| 1 | A, B | (a)1 holds: matched, never joined. A: against `Member::Layout` of the root captured for this request | Kept, with A's narrowing: the one discovery the request made, and the root it returns | Gate (a)1; plan US10 (1); T038 `a_path_not_in_the_listing_is_no_such_layout_and_nothing_is_read` |
| 2 | A (P1), B | (a)2 does not hold: discovery hashes the bytes and keeps only the header (`workspace_dir.rs:709, 836`), so a second read returns bytes consent never covered | Accepted. Discovery keeps a layout's text from the digest's read; the route takes that `Workspace` and returns the kept text; no path is reopened | Gate (a)2; plan US10 (1)(2); T039; T038's three `the_text_returned_is_the_text_consent_covered_when_*` |
| 3 | A, B | (a)3: a file link inside `.tervin/` is followed (`workspace_dir.rs:653, 976`) | Accepted for layouts: no link at any component below `.tervin/`. Other members keep today's rule, written in `workspace_dir.rs:44-62`; changing it is not this spec's | Gate (a)3; plan US10 (1); T038 `a_symlinked_layout_file_is_not_followed` |
| 4 | B | (a)3: an ancestor replaced by a link redirects the open | Accepted for layouts: reached by `openat` from `.tervin/` held open, no link followed at any component. For other members it is not closed, and plan.md says so | Gate (a)3; plan US10 (1); T038 `a_layouts_directory_that_is_a_link_is_not_followed` |
| 5 | A, B | (a)3: no byte cap while reading; a file grown after `metadata` is read to its end (`workspace_dir.rs:893, 709`) | Accepted for every member: `take(MAX_MEMBER_BYTES + 1)` on the handle | Gate (a)3; T039's reader tests; T038 `..._grows_past_the_bound_after_discovery` |
| 6 | A, B | (a)3: a FIFO swapped in after collection is opened | Accepted for every member: non-blocking open, `fstat` on the handle, a regular file or a problem | Gate (a)3; T039's reader test, given a FIFO directly |
| 7 | A, B | (a)3: two reads | Accepted; answered by 2 | As 2 |
| 8 | A, B | (a)4 holds: text and root, Rust parses no pane | Kept; the digest is added to the answer, for 29 | Gate (a)4 |
| 9 | A, B | (a)5 holds: keep the route gated | Kept | Gate (a)5 |
| 10 | A, B | (b)1: the spawn allowlist holds (A), but classify by a compile-time exhaustive table over `keyof SavedPane`, not a fixture (A, B) | Accepted: `COMMITTED_PANE_FIELDS` with `satisfies Record<keyof SavedPane, …>`; the test's fixture is `Required<SavedPane>`, so a new field fails to compile there too | Gate (b)1; T041; T040 `every_saved_pane_field_is_classified_for_a_committed_file` |
| 11 | B | (b)1 does not hold in full: `parseSnapshot` drops `program: 7`, `env: "evil"`, `remote: false` before they can be named (`session.ts:340`) | Accepted: classified from the raw object | Gate (b)1; T040 `every_forbidden_field_is_named_even_when_its_value_would_not_parse` |
| 12 | B | (b)1: `paneFromSaved` never copies `name` (`store.ts:4492`) | Accepted, for every launch configuration, since the defect is in the shared path | Gate (b)7; T041; T040 `a_committed_panes_name_is_on_the_review_and_in_what_opens`, `a_layouts_pane_name_survives_into_the_pane_it_opens` |
| 13 | A (P2), B | (b)2 does not hold: `outside -> /tmp/elsewhere` passes the lexical check; spec.md's US10 AS4 conflicts with FR-009 | Accepted: (a′) answers on disk; a refusal opens at the root and says where it led. spec.md's AS4 and FR-009 rewritten | Gate (a′), (b)2; plan US10 (3); T038 `a_directory_that_links_out_of_the_repository_is_answered_outside_and_names_where`; T040 `a_directory_that_links_out_of_the_repository_opens_at_the_root_and_names_where_it_led` |
| 14 | A (P1), B | (b)3 does not hold: Ctrl-O runs a command with no CR or LF; `writeToPane` refuses only those (`TerminalPane.tsx:1594`); the class is already refused in `ctl.rs:879` | Accepted, in two halves. The review refuses any control character, names it and types nothing (T041). The delivery boundary is #190, outside this branch, and T041 and T042 depend on it. T042 runs the real-shell regression | Gate (b)3, (e); plan US10 (4); T040 `a_committed_command_with_any_control_character_is_refused_rather_than_typed`; T042 |
| 15 | A, B | (b)4 holds for the existing sinks; the review screen must keep rendering text | Kept | Gate (b)7; T041's DOM test |
| 16 | A | (c)1: on this branch the agent pane joins (expected before T036); an addition must check the target is still in the broadcast's tab | Accepted | Gate (c)3; T036 |
| 17 | B | (c)1 does not hold across entry points: the palette calls `s.toggleBroadcast()` itself (`CommandPalette.tsx:831`), so exclusions in `runAction` miss it | Accepted: the exclusions move into `toggleBroadcast`, with the alternate-screen set moved to `ui/src/lib/altscreen.ts`; tests through both entry points, on the writes | Gate (c)1; plan US9; T036 |
| 18 | A, B | (c)2 holds; "only ever shrinks" must say an explicit addition grows it; additions refuse duplicates and other tabs | Accepted: "never grows by itself" | Gate (c)3; T036 |
| 19 | B | T036: define what happens when exclusions leave zero or one pane | Accepted: not switched on, and said | Gate (c)2; T036 |
| 20 | A, B | (c)3 holds; two corrections to the brief: one confirmation covers the group, and secure-input is held in `terminal-secureinput.dom.test.tsx:259` | Accepted; the brief corrected | Gate (c)4 |
| 21 | A, B | (d)1 holds | Kept | Gate (d)1 |
| 22 | A, B | (d)2 holds, but `open-tab`'s rule is project **or home** (`commands.rs:10599`); T043's "outside the project is refused" test is wrong | Accepted; T043's tests renamed for both halves | Gate (d)2; T043 |
| 23 | A, B | (d)3 does not hold: `send-text` submits with `submit: true` when Rules allow it (`ctl.rs:925-928`) | Accepted; the sentence corrected. Split carries a direction and a validated directory only | Gate (d)3; T043 |
| 24 | A, B | (d)4 holds; the audit is best effort and records that the window was asked | Kept, and said | Gate (d)4 |
| 25 | A, B | (e) does not hold semantically: "no new CR appender" misses Ctrl-O | Accepted; the claim is restated over every control character | Gate (e); spec FR-010 |
| 26 | A (P2), B (P2) | A pane can belong to two restored tabs (`session.ts:457`) | Accepted as B frames it, "explicitly pruning": the first tab keeps the pane, and later references are dropped and named. **Disagreed with A's two options**, rejecting the whole snapshot or minting independent panes: `session.ts:304-310` makes restore forgiving by design, and two panes from one saved pane would type one reviewed command twice | Gate (b)5; T041; T040 `a_pane_named_by_two_tabs_opens_in_one_of_them` |
| 27 | A (P2), B (P2) | The byte bound does not bound recursion: 6,800 (A) and 3,000 (B) nested splits overflow `fromShape` (`panes.ts:663`) | Accepted at the committed boundary: depth, nodes and panes bounded before anything recurses. A session or a layout saved here is this machine's own file and keeps today's path; plan.md says so | Gate (b)4; T041; T040 `a_tree_nested_past_the_bound_is_refused_without_recursing_through_it`, `a_layout_with_more_panes_or_nodes_than_the_review_can_list_is_refused_whole` |
| 28 | A (P2) | A directory that does not exist becomes `$HOME` with nothing said (`plan.md`, "What T007 observed") | Accepted: answered `missing`; the pane opens at the root, and the review says so and that its command is typed there | Gate (a′)1, (b)2; T038 `a_directory_that_does_not_exist_is_answered_missing`; T040 `a_directory_that_does_not_exist_opens_at_the_root_and_the_review_says_its_command_is_typed_there` |
| 29 | B (P1) | Consent can expire while the review is open, and Open still opens the cached snapshot | Accepted: Open re-reads and compares text, root and directories, and opens only the configuration drawn | Gate (b)8; T041's DOM tests |
| 30 | B (P2) | Malformed fractions survive (`panes.ts:667`): `sizes: [-1, 2]` reaches rendering | Accepted in part: finite and positive, else an equal share. **Disagreed with "normalize them under the pane-tree constraints"** if that means clamping to `MIN_FRACTION`: that is a drag's clamp (`panes.ts:36, 255`), and a small share from a file is drawn small rather than wrong | Gate (b)6; T041; T040 `a_share_that_is_not_a_positive_fraction_is_taken_as_an_equal_one` |
| 31 | B (P2) | T042's `ZDOTDIR` check can pass with the environment leaked: zsh integration restores its own `ZDOTDIR` (`commands.rs:403`) | Accepted: an inert sentinel variable nothing else sets, asserted unset | T042 |
| 32 | A | T042 needs the control-character case and the shell's real directories against the review | Accepted | T042 |
| 33 | A, B | Verdicts: T038 GO, T040 GO; T039, T041 NO-GO; T036 GO (A) / NO-GO (B); T042 GO after the fixes (A) / NO-GO as specified (B); T043 blocked on the owner (both) | T038 and T040 written and skipped. T036, T039, T041, T042 amended and go to round 2. T043's wording corrected; still blocked on Q7 | tasks.md |
