# Spec 051: the review gate (T037, T057)

**Status (2026-11-16): round 3 has run, and T041 goes to round 4.** Round 1 ran twice against
`a559ac9`, recorded unedited as [review-round1.md](review-round1.md) (run A) and
[review-round1b.md](review-round1b.md) (run B), and every finding of both is answered in "Round 1
findings and answers" below. Round 2 ran against `a32d5b4` and is recorded unedited as
[review-round2.md](review-round2.md): T036 GO, T039 GO, T042 GO as validation after T041 and
#190, T043 GO for design only (blocked on the owner's Q7), and T041 NO-GO on four points. Round 3
reviewed T041 alone against `910bab9` and is recorded unedited as
[review-round3.md](review-round3.md): NO-GO on three P2s (the review's presentation of text, the
opening path rebasing a reviewed directory, and the counting of the bounds) and some P3 wording.
Each finding of rounds 2 and 3 is answered below, and the claims are amended.

**Built since:** T036 (broadcast membership) and T039 (the reader and both routes), each after
its GO; and, ahead of the rest of T041, the shared normaliser round 2 found unsound, because it
is not a protected area and it fixes every local snapshot too. T038's tests now run against
T039's cores. Rounds 4 to 6 reviewed T041's design alone, and round 6 said GO. **T041 is built
(2026-11-16)**, after the merge that brought #192 (`writeToPane` refusing every control
character, issue #190), with T040's tests unskipped; **T042 ran in the real window** and passed
(tasks.md). T043 stays blocked on Q7.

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
   spawn is followed, as it is for every caller, and a directory removed in that window starts
   the shell in `$HOME`, silently (`portable-pty`, plan.md "What T007 observed"). **Decided
   after round 2** by the coordinating session, which holds architecture decisions: the promise
   is narrowed rather than the race closed. The review screen says each directory it shows as
   resolved was **resolved and contained at the last check before the shell starts**, which is
   the window asking this route again when Open is pressed ((b)8) and not a check the spawn
   makes, and that a directory moved, replaced or removed after that check is not re-checked;
   one it shows falling back was not resolved there, and its pane is started at the root, a
   path likewise not checked again. SECURITY.md says the same.
   Closing it — a host-held directory handle the spawn consumes, through the daemon too, and no
   silent fallback to `$HOME` — is a separate, reviewed spec, recorded in tasks.md as a
   follow-up and not a task here. Claim to check: the review screen, SECURITY.md or any other
   text in this spec promises more than containment at the last check.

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
   where each pane opens, as of the last check before the shell starts ((a′)2), and tells a
   directory it found inside the repository from a pane started at the root instead: a supplied
   directory that falls back was not resolved and contained, the root was chosen in its place.
   Claim to check: the review shows a pane opening somewhere that was not resolved and contained
   at that check, other than the root it names as a fallback, or its words promise containment
   through the spawn. (Amended after round 2: the claim was "a pane's shell starts anywhere other
   than where the review says", which does not hold against a directory swapped after the last
   check, and is not promised. Amended after round 3: the fallback told apart.)
3. A command holding any Unicode control character (C0, which takes in CR, LF, tab and ESC; DEL;
   C1) is refused: the review shows it with its code point and the reason, the pane opens with
   nothing typed, and the rest of the file is unaffected. At delivery, `writeToPane` refuses the
   same class (#190). **Added after round 2:** a command holding a bidirectional formatting
   character — U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F and U+061C, which is exactly
   Unicode's `Bidi_Control` — is refused the same way, with its code point and the reason (it
   changes the order the command is drawn in without changing what would be typed). **Added after
   round 3:** U+2028 and U+2029, because a view can draw either as a line end and show one command
   as two lines; and a lone surrogate, which JSON's `\uD800` can write and which `writeToPane`'s
   `TextEncoder` types as U+FFFD, so what the review drew would not be what is typed. One table,
   `COMMITTED_REFUSED`, holds the four classes, each with its reason. Refused at the review only:
   none but the first is a terminal control, and #190's delivery predicate is not widened. Every
   other command is typed exactly as written, including a character the review draws as an
   escape ((b)7). **Narrowed after round 3:** the claim about order was wider than these
   refusals establish, since right-to-left letters are reordered with no formatting character at
   all. A command holding only U+0020 to U+007E is drawn left to right in the order it is typed;
   any other is marked as holding characters outside printable ASCII, and its code points are
   listed in typed order ((b)7). Claim to check: a stored or committed command reaches a pane
   carrying a control character; the review shows as typed a command that will not be, or as
   refused one that will; a command drawn without the mark is drawn in an order other than the
   order it would be typed; or a marked command's list is not its code points in typed order.
4. Before anything recurses, in this order, the first failure refusing the file whole with one
   sentence naming it. **Made exact after round 3**, which found the earlier wording admitted
   more than one implementation:
   - The text parses (in a `try`). `panes` is an array of at most `MAX_COMMITTED_PANES = 32`
     entries, **counted by its length**: the bound is on pane identities, so a pane defined and
     named by no tab counts (it bounds the rows the review lists and the directories it asks
     about), and a leaf naming a pane again does not. Each entry is an object whose `id` is a
     non-empty string. **No two entries share an `id`**; the refusal names it. A local snapshot
     keeps `planRestore`'s `Map`, where the last definition wins (`session.ts:441`); a committed
     one does not get to choose which of two commands the review shows.
   - `tabs` is an array of objects whose `tree` is a string that parses, each in a `try`.
   - Every tree is walked with an explicit stack, in file order. A **node** is every value
     `fromShape`'s `rebuild` would be called on: each tree's root, and each element of the
     `children` array of a value whose `type` is `"split"` and whose `children` is an array,
     whatever that element holds. A root is at **depth 0** and each child is one deeper, so a
     lone leaf is at depth 0. Every node occurrence counts, before anything is pruned or
     flattened, a repeated reference and a leaf naming no defined pane included, **summed over
     every tab**. The walk stops at the first node past a bound: a node at depth 17
     (`MAX_COMMITTED_DEPTH = 16`) or a 129th node (`MAX_COMMITTED_NODES = 128`). Every tab
     contributes at least its root, so the node bound bounds the tabs too.
   T040 holds each edge: 16 and 17 levels in one pane's chain of single-child splits, where a
   node count cannot tell them apart; 32 and 33 panes; 128 and 129 nodes, the 128 opening; an
   unused definition counting and a repeated leaf not; and a duplicate id refused by name.
   Claim to check: a layout within `MAX_MEMBER_BYTES` makes the window recurse past a bound,
   throw, or open more than 32 panes; or two implementations of this text admit different files.
5. A pane belongs to one tab. `planRestore` gives a pane to the first tab whose tree names it and
   drops later references, which collapse as a missing pane's do, for every snapshot: a restored
   session, a launch configuration saved here, and a committed layout, whose review names each.
   Claim to check: one pane in two tabs' trees after `planRestore`.
6. Every share a rebuilt tree holds is finite and strictly positive, for every snapshot, and each
   split's shares sum to one within floating-point rounding: held to 1e-9 for the widths a
   committed file can carry, and not claimed for a local snapshot of any width, whose rounding
   grows with it (narrowed after round 3, question a). **Amended after round 2, and built**
   (`ab858f3`): checking the
   inputs was not enough, because division and flattening can still make a zero. `rebalance` in
   `panes.ts`, through which every split's shares pass in `normalise`: (1) if the largest share
   is not finite and positive, equal shares; (2) shares are divided by the largest before they
   are summed when the largest is past 1, so `[1e308, 1e308]` cannot sum to Infinity, and summed
   as they are otherwise, so an ordinary tree's fractions are not scaled and change only by the
   rounding of one sum and one division (round 3: "keep their exact values" said more); (3) each is
   divided by that sum; (4) if any result is not finite and strictly positive — a negative,
   zero or NaN input, a share too small to survive the division as in `[5e-324, 1e308]`, or a
   flattened product that underflowed — the split is laid out in equal shares. `fromShape`
   passes a missing or non-number share as NaN, so step 4 equalises that split as well.
   `MIN_FRACTION` is not applied. Held by `panes.test.ts`, "a share is never zero, negative or
   infinite": every share finite and positive, each split summing to one within 1e-9, and the
   fallback's value. The review notes a split whose written shares are not one finite positive
   number per child, laid out equally; a split of finite positive shares that `rebalance` still
   lays out equally (a share too small to survive the division, `[5e-324, 1e308]`) is drawn
   equal without a note. Claim to check: a share that is negative, zero or not finite, or a
   split whose shares do not sum to one within that rounding, reaches `PaneTree`.
7. `paneFromSaved` copies `name`, for every launch configuration. **Replaced after round 3**,
   which found round 2's rule left out refused commands, ids in notes, resolved paths and the
   host's sentences, and claimed more about order than isolation gives. **One presentation rule
   for every text the review shows** (plan.md, US10 item 6):
   - What it applies to: every string from the file or the host — the layout's name, a tab's
     title, a pane's id, name and title, a directory as written, the root, a resolved path, a
     command whether typed or refused, a host directory refusal's sentence and a route's error
     sentence, each whole. `fromCommitted` keeps them out of its own words: every sentence it
     makes (a whole-file refusal, a note, a fallback, a refused command's reason) is a
     `ReviewText`, the window's own words as strings and each piece of file or host text as an
     `{ untrusted }` part, so nothing from either is concatenated into the window's words.
   - How it is drawn: through one pure function, `visibleRuns(text)`, in its own isolate
     (`<bdi>` for a label; `<bdi dir="ltr">` for a directory, a command and a host sentence), as
     React text. `visibleRuns` returns the stretches drawn as themselves, as strings, and one
     `{ escape: "U+XXXX" }` per code point of the **escape set**, drawn as `U+XXXX` in a bordered
     mark whose accessible name is "code point U+XXXX". The escape set is one regular expression
     over the engine's own Unicode data: `\p{Cc}`, `\p{Cf}` (the twelve `Bidi_Control` among
     them, and U+00AD, U+200B to U+200D, U+2060 to U+2064, U+FEFF and the tags), `\p{Zl}`,
     `\p{Zp}`, `\p{Zs}` other than U+0020 (a space the shell does not split words on), `\p{Cs}`,
     `\p{Cn}` (unassigned, so with no defined appearance) and `\p{Default_Ignorable_Code_Point}`
     (the variation selectors, U+034F, the Hangul fillers).
   - What is typed is not what is drawn: nothing is removed or replaced in a command. Beside a
     command that will be typed and holds an escape, the review says "Each code point drawn as
     U+XXXX here is typed as the character itself." A refused command is drawn the same way and
     its refusal names the code point.
   - What it promises about order: no code point of the escape set is drawn as itself anywhere
     on the review; nothing from the file or the host can reorder the review's own words, because
     each is in its own isolate and holds no formatting character left to leave it. Inside one
     isolate, text is drawn by the bidirectional algorithm, so a label, a directory or a host
     sentence holding right-to-left letters is drawn right to left there, and logical order is not
     promised for it. A host sentence is one isolate: the window cannot tell the host's words from
     the paths it names, so an RTL path can reorder the host's own neutrals and digits inside it.
     For commands the review gives a logical view: one holding any code point outside U+0020 to
     U+007E is marked "Holds characters outside printable ASCII; drawn order can differ from typed
     order", and its code points are listed in typed order on request (`codePoints(text)`: null
     for printable ASCII only, else each code point as `U+XXXX`). A confusable letter (U+0430, a Cyrillic a,
     for a Latin a) is not escaped; it carries the mark, and its code point is in the list.
   - Not covered: after Open, a pane's name and title are drawn by the pane header and the tab
     strip as any name is, outside this rule.
   T040 holds the escape set over every code point, the separation into quoted parts, the code
   point list and an invisible character typed as written; `workspace-layouts.dom.test.tsx` holds
   the drawing. Claim to check: any text from the file or the host is rendered as markup, reaches
   the review as a word of the window's own, draws a code point of the escape set as itself, or
   changes the order of text outside its own isolate; a command without the mark is drawn other
   than in typed order; or an escape changes what is typed.
8. Open re-reads (a) and (a′) and compares what they answer with what the review was drawn from.
   **Amended after round 2**, which found "or a refusal" would stop a reviewed root fallback
   from ever opening, and **after round 3**, which found the opening path could still rebase a
   reviewed directory onto another project, and asked for "unchanged" to be defined.
   - **Bound to the reviewed project.** The configuration `fromCommitted` returns carries no
     `projectRoot`, and every pane's `cwd` in it is absolute, the host's resolved path or the
     reviewed root, so `toTabs`' `rebase` (`layouts.ts`) returns each unchanged and
     `paneFromSaved`'s `fallbackCwd` (`store.ts:4562`) is never read. When the review is drawn it
     records the window's project root as the window holds it (`environment.project_root`, W),
     and the two routes' roots must be equal or nothing can open. Pressing Open while the
     window's root is not W opens nothing and reads the review again for the project the window
     is in. Otherwise Open subscribes to the window's project root before calling the routes;
     **any change before both replies settle, A to B and back to A included, cancels it**: the
     replies are discarded, nothing opens, the review says "The project changed from W to X while
     Open was checking, so nothing was opened", and it is read again for the window's project.
   - When both settle uncancelled, four things are told apart:
     - **A route failure** — either route answers an error (`workspace_not_enabled`,
       `no_such_layout`, `layout_unusable`, `too_many_directories`, or the call itself
       rejecting): nothing opens, and the review is redrawn saying which route refused and its
       sentence.
     - **A whole-file refusal** — the text read again is refused whole by `fromCommitted` (a
       parse failure, a bound, a duplicate id): nothing opens, and the review is redrawn from it.
     - **A refused command** — a pane whose command the review showed refused: not a reason to
       stop. That pane opens with nothing typed, as the review said.
     - **An accepted directory fallback** — a directory answer that is a refusal (`missing`,
       `not_a_directory`, `outside`, `not_relative`, `too_long`) and is **unchanged** from the
       one the review showed: not a reason to stop. That pane is started at the root, as the
       review said.
   - **Unchanged is structural** (round 3, question d). Every root, the read's and the
     directories route's in both readings, equals the review's root; the text and the digest are
     equal; Open sends the same directories in the same order and gets as many answers back; and
     answer i is the same variant with the same `written` as the review's answer i, with the same
     `resolved` for a resolved one, and the same `refused` and `sentence` for a refused one.
     Anything else is a change: nothing opens, and the review is redrawn from the second reading,
     saying what changed. So `outside` becoming `missing`, an `outside` link now leading
     elsewhere (its sentence names where), `missing` becoming `resolved`, and a `missing` sentence
     whose error changed all stop Open. Two disk states giving one answer are the same to it: a
     dangling link moved between two absent targets, or a link moved between two files, answers
     as before, and the pane is started at the root either way, as reviewed. It compares answers;
     it does not detect every change on disk.
   - Otherwise Open hands the configuration that review drew to `openLayout`, in the same task as
     a last synchronous check that the window's project root is W, and opens nothing else. This
     is a revalidation point, not a transaction through the spawn ((a′)2).
   Claim to check: Open opens anything other than the snapshot on screen, or anywhere other than
   the reviewed directories; opens after a route failure, after consent was withdrawn or went
   stale, after the file, the root or a directory answer changed before Open's check, or after
   the window's project changed while Open was checking; or refuses to open an unchanged,
   reviewed fallback.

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
stored or committed command, or a CR or LF of its own. (Round 2 held it, and noted its scope: it
is a claim about this concrete invariant, not about whatever a person has bound in their own
shell's line editor. Round 3 held it too, and noted that it says nothing about how an accepted
command is drawn, which is (b)7's.)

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

## Round 2 findings and answers

Round 2 is [review-round2.md](review-round2.md), one run against `a32d5b4`. Every round 1 row
above but 30 was CLOSED there, some with a stated limit; those limits are rows here. "Where"
names the claim above, the section of plan.md, the commit or the test that holds it.

| # | Round 2 | Finding | Answer | Where |
|---|---|---|---|---|
| 1 | Row 30 OPEN; (b)6 DOES NOT HOLD; P2 | Rejecting non-finite or non-positive *inputs* does not ensure valid *output* fractions: `sizes:[1e308,1e308]` sums to Infinity and divides to `[0,0]`, `[5e-324,1e308]` to `[0,1]`, and flattening's products underflow (`panes.ts:579, 595`). The disagreement with `MIN_FRACTION` is sound | Accepted, and built at once because it fixes every local snapshot too and is not a protected area. The computation is in (b)6: equal shares unless the largest is finite and positive; divide by the largest before summing when it is past 1; divide by the sum; equal shares if any result is not finite and strictly positive. `MIN_FRACTION` still not applied | Gate (b)6; plan US10 (5); `ab858f3`; `panes.test.ts` "a share is never zero, negative or infinite"; `layouts.test.ts` `a_share_that_is_not_a_positive_fraction_is_taken_as_an_equal_one` |
| 2 | (b)2 DOES NOT HOLD; (a′)2 holds as an acknowledgement; question d; P2 | Containment does not extend through the spawn: `src` swapped for a link after the last answer starts the shell outside the repository, and deleted starts it in `$HOME` | **Narrowed, not closed**, by the coordinating session's decision: the promise is "resolved and contained at the last check before the shell starts", on the review screen and in SECURITY.md. Closing it (a host-held directory handle the spawn consumes, through the daemon, and no silent `$HOME` fallback) is a separate, reviewed spec: a follow-up note in tasks.md, not a task here, since FR-013 keeps the PTY and the daemon out of this spec | Gate (a′)2, (b)2; plan US10 (3), (6); SECURITY.md; tasks.md, "Follow-up, outside this spec" |
| 3 | (b)8 DOES NOT HOLD unqualified; rows 28, 29 closed with this limit | "Nothing opens after a directory changed" fails for a change after Open's last answer | Accepted with row 2: Open's comparison is a revalidation point, not a transaction through the spawn, and (b)8 says so | Gate (b)8 |
| 4 | (b)8; P3 | "On any difference, or a refusal" would refuse an unchanged `missing` answer at Open, so a reviewed root fallback could never open | Accepted: route failure, whole-file refusal, refused command and accepted directory fallback are told apart; an unchanged, reviewed fallback opens at the root; any difference opens nothing | Gate (b)8; plan US10 (6); T041's `open_opens_the_reviewed_root_fallback_when_nothing_changed` and `open_opens_nothing_when_a_route_fails_and_says_which` |
| 5 | Question e; (b)3 and (b)7 notes; P2 | Bidirectional formatting characters pass the Cc refusal and draw a command in an order other than the one typed; React text escapes and does not present faithfully; labels can reorder adjacent review text | Accepted, by the coordinating session's decision: refused in a committed command, with its code point and the reason (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C), at the review only; in a name, title or directory, drawn as visible escapes and inside `<bdi>`. #190's delivery predicate is not widened | Gate (b)3, (b)7; plan US10 (4), (6); spec US10 AS6, FR-009; T040 `a_committed_command_with_a_bidirectional_formatting_character_is_refused_rather_than_typed`; T041's `a_label_holding_a_bidirectional_formatting_character_is_drawn_escaped_and_isolated` |
| 6 | (b)4 holds; question f | Make the counter scope explicit: a per-tab pane counter admits 33 one-pane tabs. T040 does not tell the readings apart. The depth explanation is illustrative, not a geometric proof | Accepted: counted across the whole file, written into (b)4, and held at 32/33 panes and 128/129 nodes. The depth argument is kept as an illustration of scale and not presented as a proof | Gate (b)4; plan US10 (4); T040 `the_pane_and_node_bounds_are_counted_across_the_whole_file_at_their_boundaries` |
| 7 | (a)3 holds, guard weaker; question b; P3 | The needle list matches spellings, not capabilities: `use rustix::fs::OFlags as F` with `F::RDWR \| F::TRUNC` passes. Keep it as a tripwire, or check an audited opener positively | Accepted and built in T039: called a tripwire in its comment, SECURITY.md and ARCHITECTURE.md; one opener, `open_read_only`, with fixed read-only flags; and a positive check that every `openat` and `OFlags` in the shipped file sits inside it, seen failing on that alias | `8057095`; `workspace_dir.rs` `no_route_here_writes_or_runs_anything` |
| 8 | (c)2 DOES NOT HOLD literally; P3 | "Fans out to nobody" is false as written: A and B eligible, typing in a left-out C; or two eligible members both exited | Accepted and corrected: switching on promises at least two eligible members; delivery state is disclosed on each member's mark and skipped at delivery | Gate (c)2; plan US9; `ca71e72` |
| 9 | Question g | Leaving broadcast off is defensible; say the cost | Kept as Q5's default; the cost is written: one shell and one agent cannot broadcast, and the Add row is not offered with no broadcast in force | Plan US9; T050 |
| 10 | Question h | T038's helpers must become calls to the production cores; the read fixture lacks the digest; empty and NUL directories, the list and string bounds are untested. Several T038 and T040 names claim more than their assertions | Accepted. T039 made each helper one call into its core; the digest is asserted; `""` and a NUL string are refused; the list is held at 32/33 and a string at 4096/4097 bytes. T040, still skipped: forbidden fields asserted absent from what opens, the missing-directory sentence asserted to say the command is typed, every one of the 65 Cc characters rather than eight, and the two-tab notes asserted to name their tabs. What no assertion here can show — no filesystem read, never opened rather than refused, an iterative walk, a real shell's directory — is written in each file's header and left to the reader's construction and T042 | `committed_layout.rs`; `layouts.test.ts` |
| 11 | Question h, header detail | A FIFO replacing the path after `fstat` cannot change an open regular-file handle; the dangerous replacement is before the open | Accepted; T038's header corrected | `committed_layout.rs` header |
| 12 | Question a | Layout-only "no link at any component" is sound for this scope; other members' limits are preserved, not claimed closed | Kept | Gate (a)3 |
| 13 | Question c | (a′) needs no consent gate | Kept | Gate (a′)1; `workspace_layout_dirs`' doc comment |
| 14 | (e) holds | Holds for the stated invariant; not a guarantee about owner-defined shell keybindings | Kept, with that scope written into (e) | Gate (e) |
| 15 | Verdicts | T036 GO; T039 GO; T041 NO-GO; T042 GO after T041 and #190; T043 GO for design, blocked on Q7 | T036 and T039 built. T041 amended here and goes to round 3 (T058) alone. T042 waits on T041 and #190. T043 waits on Q7 | tasks.md |

## Round 3 findings and answers

Round 3 is [review-round3.md](review-round3.md), one run against `910bab9`, of T041 alone. Line
numbers in "Finding" are round 3's, against that commit. "Where" names the claim above, the
section of plan.md, the test that holds it, or the DOM test T041 writes first.

| # | Round 3 | Finding | Answer | Where |
|---|---|---|---|---|
| 1 | Row 1 CLOSED; (b)6 HOLDS; question a | The normaliser holds for committed inputs, with two qualifications: "ordinary fractions keep their exact values" is too broad, and the bounded result is not a theorem about local snapshots of any width. The equal-shares repair should be disclosed. The moved test's name is too broad: `[2, 3]` is not a fraction and normalises to `[0.4, 0.6]` | Accepted. (b)6 and plan.md item 5 say an ordinary tree's fractions are not scaled and change only by one sum's and one division's rounding, and that the 1e-9 sum is held for the widths a committed file carries. The review notes a split whose written shares are not one finite positive number per child; a split of finite positive shares that still underflows is drawn equal without a note, and (b)6 says so. The test is `invalid_or_unrepresentable_shares_are_laid_out_equally_and_valid_ones_keep_their_proportions`, holding `[2, 3]` | Gate (b)6; plan US10 (4), (5); `layouts.test.ts` |
| 2 | Rows 2, 3 CLOSED as narrowed contracts; (b)2 HOLDS; question b; P3 | Name the last check as Open's revalidation, not a check the spawn makes. Tell a supplied directory from its fallback: a missing one was not resolved and contained, the root was chosen. spec.md:110, :238, :241 and the gate's :190-191 read stronger than the checkpoint | Accepted. (a′)2, (b)2, plan.md item 6, SECURITY.md and spec.md (US10 AS4, AS7, AS8, and item 4 of "What Tervin should do differently") name the check as the window asking again when Open is pressed, and say a fallback's pane is started at the root, a path likewise not checked again. (b)8's claim reads "changed before Open's check" | Gate (a′)2, (b)2, (b)8; plan US10 (6); spec; SECURITY.md |
| 3 | Row 4 CLOSED; (b)8 DOES NOT HOLD; P2 | `openLayout` hands `toTabs` the window's root now, and `rebase` moves directories under `config.projectRoot` there (`store.ts:7492-7500`, `layouts.ts:263-265`): replies unchanged for `/repos/shop` that arrive after the window adopted `/repos/other` open the fallback under `/repos/other` | Accepted. The committed configuration carries no `projectRoot` and only absolute directories, so neither `rebase` nor `paneFromSaved`'s fallback reads the window's root. The review records the window's root W when drawn; Open opens nothing if the root is not W when pressed; Open subscribes to it before calling the routes, and any change before both replies settle, A to B to A included, cancels it with a sentence naming both; the last check that it is W runs in the same task as the call to `openLayout` | Gate (b)8; plan US10 (4), (6); spec US10 AS7, FR-009; T040 `a_committed_configuration_opens_where_the_review_said_whatever_root_the_window_holds`; T041's `open_opens_nothing_when_the_project_changes_while_its_answers_are_pending` |
| 4 | Row 5 OPEN; (b)7 DOES NOT HOLD; question c; P2 | No single presentation rule: a refused `echo \u202Eabc` was excluded from it; the host's sentence for `outside` linking to `/tmp/\u202Eabc` embeds the destination raw (`commands.rs:10454`); U+2028 and invisible characters (`backup\u200B`) are not covered; isolation must hold at every sink, notes and sentences included | Accepted: one rule, (b)7 and plan.md item 6. Every string from the file or the host is drawn through `visibleRuns`, in its own isolate. The escape set is one regular expression: Cc, Cf, Zl, Zp, Zs but U+0020, Cs, Cn and Default_Ignorable_Code_Point. `fromCommitted`'s sentences are `ReviewText`, so file and host text is never one of the window's words; a host sentence is one quoted part. U+2028, U+2029 and a lone surrogate are refused in a command beside Cc and Bidi_Control; every other escaped character is typed as written, and the review says so. **Agreed** that not every Cf is an execution control: the rest are escaped, not refused | Gate (b)3, (b)7; plan US10 (4), (6); spec US10 AS6, FR-009; T040 `every_code_point_of_the_escape_set_is_drawn_as_an_escape_and_no_other_is`, `text_from_the_file_or_the_host_reaches_the_review_only_as_quoted_parts`, `a_committed_command_with_a_line_or_paragraph_separator_or_a_lone_surrogate_is_refused_rather_than_typed`, `a_committed_command_with_an_invisible_character_is_typed_as_written_and_drawn_with_its_code_point`; T041's `every_text_from_the_file_or_the_host_is_drawn_escaped_and_isolated` |
| 5 | (b)3 DOES NOT HOLD in full | The visual-order claim is wider than the refusals: `printf '%s' '\u05D0\u05D1'` reorders with no formatting character, and `<bdi>` isolates without forcing logical order | Accepted, with both remedies. The claim is narrowed: logical order is not promised inside an isolate, and an RTL label, path or host sentence is drawn right to left there. Commands get a logical view: a command holding any code point outside U+0020 to U+007E is marked and lists its code points in typed order, so a command without the mark is printable ASCII, drawn in typed order | Gate (b)3, (b)7; plan US10 (6); T040 `a_command_outside_printable_ascii_lists_its_code_points_in_typed_order`; T041's `a_command_outside_printable_ascii_is_marked_and_lists_its_code_points_in_typed_order` |
| 6 | Row 6 CLOSED; (b)4 HOLDS with admission underspecified; question e; P2 | The depth origin, node occurrences, global pane identity, unused definitions and duplicate definitions are not fixed; two definitions of `p` put only "echo last" in the plan (`session.ts:441`) | Accepted: (b)4 fixes each. Root at depth 0, 16 accepted and 17 refused; every node occurrence counts before pruning, summed over the file; panes counted as entries of `panes`, unused ones included and repeated leaves not; a duplicate id refuses the file by name; pane entries and tabs are checked for shape first; the first failure is the one sentence | Gate (b)4; plan US10 (4); T040 `the_depth_bound_admits_sixteen_levels_and_refuses_seventeen`, `panes_are_counted_by_definition_so_an_unused_one_counts_and_a_repeated_leaf_does_not`, `two_definitions_of_one_pane_id_refuse_the_file_and_name_the_id`, and `the_pane_and_node_bounds_are_counted_across_the_whole_file_at_their_boundaries`, now opening the 128-node file |
| 7 | Row 10 OPEN in part; question f; P3 | Assertions weaker than their names: "deleted: command not typed." passes the typed check (`:541`); joined notes cannot show which note said what (`:670`); a node-only validator passes the depth test (`:676`); the node edge is not shown to open (`:709`); `:503` does not check its sentence; `:519` checks state, not a request; `:626` asserts no reason | Accepted. Fallback sentences are compared whole, with the file's and the host's words checked as quoted parts (`:503`, `:526`, `:541`); each note is checked against its own tab, by position and title (`:670`); the deep tree asserts the depth sentence, and 16 against 17 is its own test (`:676`); the 128-node file is asserted to open one tab (`:709`); `:519` is renamed `a_relative_directory_is_unresolved_and_nothing_can_open_until_the_host_answers`; the control, bidi, separator and surrogate refusals assert their reasons | `layouts.test.ts`, T040's block |
| 8 | Question f | The test-local `DirectoryAnswer` lacks `too_long` | Accepted: the block imports the production type from `api.ts` | `layouts.test.ts` |
| 9 | Question f | Round 2's limits (no filesystem access observed, the iteration strategy, a real shell's directory) remain limits: say so rather than let the assertions seem to prove them | Accepted: the block's header lists what none of its tests shows | `layouts.test.ts`, T040's header |
| 10 | Question f | The four DOM tests are the right ones, with stronger cases: ordinary RTL labels, refused commands and a bidi-bearing host destination; resolved against fallback with the post-check limit; every refusal variant, a refused command beside it, and a changed reason, sentence or destination; each route failing on its own, a rejected call included | Accepted: tasks.md's T041 lists them with those cases, and adds the pending-project test and the code-point view's | tasks.md, T041 |
| 11 | Question d | Define "unchanged" as a structural comparison; do not describe it as detecting every change on disk | Accepted as written in (b)8, with the consequences round 3 listed | Gate (b)8; plan US10 (6) |
| 12 | P3, contract wording | plan.md:112's "`config` null while anything is refused" conflicts with refused commands and fallbacks opening; plan.md:119's "each directory was resolved" covers a fallback | Accepted: `config` is null only while the file is refused whole or a relative directory is unanswered, and the directory sentence tells resolved from fallback | Plan US10 (4), (6); T040's `CommittedReview` |
| 13 | (b)1, (b)5 HOLD; (e) HOLDS for its scope; row 11 CLOSED | Hold as designed; (e) does not imply faithful presentation of an accepted command | Kept; (e) says so | Gate (b)1, (b)5, (e) |
| 14 | Verdict | T041 NO-GO; no new P1; #190 still a required merge dependency | Amended here. T041 goes to round 4 (T059) alone, and still does not merge before #190 | tasks.md |

**Not settled here, and said rather than decided:** after Open, a committed pane's name and title
are drawn by the pane header and the tab strip as any name is, outside (b)7's rule. Those sinks
draw names a person types today, and widening the rule to them is a change to every pane's chrome
rather than to this review; it is left to the coordinating session.

## Round 4 findings and answers

Round 4 is recorded in `review-round4.md` (ae7b4f6). Answered by the coordinating session, which holds the architecture decisions; the amendments below are normative and take precedence over the earlier wording of (b)7.

| # | Finding | Answer | Where it lives |
|---|---|---|---|
| A | P2: U+2800 BRAILLE PATTERN BLANK (category So, not default-ignorable) draws as nothing and is not in the escape set | Added to the escape set by name, beside the regular expression: `[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800]` plus `\p{Zs}` other than U+0020. It is escaped, not refused: it is typed as written, and the review says so. Tests: `the_braille_blank_is_drawn_as_its_code_point_in_a_directory_and_in_a_command` (both the written and resolved directory replies of round 4's example, and a command) | plan.md US10 item 6; this table |
| B | P2: consecutive, leading and trailing ASCII spaces in a command or directory are not preserved by `<bdi>` or the existing styling | Every command and every directory (written and resolved) is drawn with `white-space: pre-wrap` inside its isolate, so spaces are drawn as typed and long lines still wrap. Tests read the rendered element's computed `white-space` and its text, distinguishing displayed whitespace from `textContent`: `a_command_with_two_inner_spaces_shows_both`, `a_directory_with_a_leading_and_a_trailing_space_shows_both` | plan.md US10 item 6; this table |
| C | P3: the exhaustive escape test checks classification, not exact output | The loop asserts the exact `{ escape: "U+XXXX" }` for every code point it visits, with U+000F among the named cases | T040's block, at T041's build |
| D | P3: an invalid share belonging to a discarded child is described as an equal layout | The note is computed from the surviving split: it names the dropped child, and says "laid out equally" only when the surviving shares were replaced | T041's build |
| E | P3: simultaneous bound failures lack a tie-break for the sentence | The checks keep their fixed order (shape, ids, panes, nodes, depth); the first failing check names the refusal, so round 4's example is refused for its node count | (b)4; T041's build |
| (names after Open) | Not a finding; left unsettled by round 3's amendment | A committed pane's name or title drawn after Open by the pane header and the tab strip is outside the review's rule. Decided: a committed name or title holding any character of the escape set is not carried into the pane; the pane takes the default name ("Shell"), and the review says which pane and why. The layout is not refused for it. Test: `a_committed_name_holding_an_escaped_character_opens_as_shell_and_the_review_says_so` | plan.md US10; this table |

## Round 5 findings and answers

Round 5 is recorded in `review-round5.md`. Answered by the coordinating session; normative, and these take precedence over round 4's rows A and B where they differ.

Round 5 found a second blank-drawing character (U+FFFC) after round 4 found U+2800. Adding characters one at a time does not converge, so the rule now closes the class for the two strings that decide where a shell starts and what it types:

| # | Finding | Answer |
|---|---|---|
| A | CLOSED in round 5 | U+2800 stays in the escape set. |
| B | P2: `pre-wrap` lets trailing and overflowing spaces hang or collapse visually | Every command and every directory (written and resolved) is drawn with `white-space: break-spaces` inside its isolate. Test at a constrained width (40ch) with round 5's 128-space command: the rendered line box keeps every space's advance, read from the element's client rects in the real window (e2e) and from computed style in jsdom; the jsdom half alone is not claimed as proof of layout. |
| new | P2: U+FFFC OBJECT REPLACEMENT CHARACTER (So) draws blank in Menlo | Added to the escape set by name. And, closing the class: **every command and every directory, written or resolved, that holds any code point outside U+0020 to U+007E is marked, and the review lists its code points in the order they are typed or used** (the list commands already had since round 3 now covers directories too). So no character outside printable ASCII can reach a command or a directory without being named on the review, whether or not some font draws it blank. Labels (names, titles, ids) keep the escape set only; a label never decides where a shell starts or what it types, and round 4's decision keeps an escaped label out of the pane. Tests: `a_directory_holding_any_character_outside_printable_ascii_lists_its_code_points`, `the_object_replacement_character_is_drawn_as_its_code_point_in_a_directory_and_a_command`. |
| (U+1D159) | P3 | Covered by the code-point list above. |

