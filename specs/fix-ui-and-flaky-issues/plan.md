# Plan: two safeguards on the approval and pane-write paths (#260, #223)

Branch `fix-ui-and-flaky-issues`, cut from `origin/v3-p4-models` at db4baa27. Both changes
narrow what an existing surface does; neither adds a way to approve or to send anything.

## #260: the banner and the menu bar approve text they did not show

**Today.** The approval banner (`macos::notify::approval::banner`, body line from
`one_line` → `commands::first_line`) and the menu bar extra (`macos::menu_bar::request_item`,
label `first_line(&request.action)`) show the first line of the action, cut at 80
characters with `…`. Later lines are dropped with no mark. Approve on either surface
(`commands::answer_from_banner`, `menu_bar::answer`) calls `resolve_request` with
`Approve { scope: Once }`, which releases the whole action.

Input: an interceptable Bash request `sudo -l\nprintf '%s\n' second`, held by the built-in
"Privilege escalation" rule. Both surfaces read `sudo -l`; Approve releases both lines.

**Change.**

1. One predicate beside `first_line` in `commands.rs`:
   `pub(crate) fn first_line_is_whole(text: &str) -> bool`, true exactly when
   `first_line(text) == text.trim()`. It is false for a second non-blank line, for a first
   line over 80 characters (the `…` cut), and for an action whose first line is blank.
2. An affirmative press (`ApprovalOutcome::Approve`, which is also what "Acknowledge"
   sends) from the banner or the menu, on a pending request whose action fails that
   predicate, is **not** passed to `resolve_request`. The request stays pending, the window
   is brought forward (the sheet and the pane's approval card show the whole action), and a
   sentence goes on the notice rail: "That action is longer than the banner could show, so
   nothing was approved. It is waiting in Tervin, where the whole of it is shown." (menu:
   "…than the menu could show…"). New variants `BannerAnswer::Withheld(&'static str)` and
   `MenuAnswer::Withheld { request, why }`; `lib.rs` handles both by `hotkey::summon` plus
   the `APPROVAL_RESOLVED_EVENT` payload the existing `Ignored` arm sends (result null,
   notice set). Deny is unchanged and stays one press: it releases nothing.
3. Both labels mark what they left out: the banner's action line and the menu item's label
   become `first_line(action)` followed by ` (+N more lines)` when the action has N further
   non-blank lines. The Touch ID prompt reason (`touch_id::prompt_reason`) is left alone:
   after (2) it is reached from the banner or menu only for an action shown whole, and from
   the sheet, which shows the whole action.

The check is made at answer time on the pending request's own `action`, the same field
`resolve_request` releases, not on the label that was drawn. A request whose action changed
between drawing and answering cannot exist (`EditAndRun` re-holds under a new id).

**Tests (real `AppState`, real SQLite, real `RulesEngine`, in
`crates/tervin-app/tests/approval_decision_path.rs` and `menu_bar_extra.rs`):**
- `a_banner_approve_of_an_action_it_could_not_show_whole_approves_nothing`: the two-line
  `sudo -l` input; Approve answers `Withheld`, the request is still pending, no audit
  decision row is written; Deny on the same request then decides it.
- the same for an 81-character single line, and for the menu bar's Approve item.
- `the_banner_and_the_menu_say_how_many_lines_they_left_out`: label/body contain
  `sudo -l (+1 more line)`.
- the existing single-line tests stay green (a one-line action still approves from both).

**Not observed:** no banner is posted and no menu is drawn in a test binary (no app bundle);
the press is asserted from the action identifier inwards, as the existing suite already
says of itself.

## #223: the step runner frames a multi-line step from a possibly stale mode bit

**Today.** `ui/src/lib/steprunner.ts` submits a multi-line step as
`ESC[200~ … ESC[201~ \r` when `ports.bracketedPaste(paneId)` is true, and refuses it
(`not_one_line`, nothing submitted) when false. The port is `paneFramesPaste` in
`components/TerminalPane.tsx`, which returns xterm's `term.modes.bracketedPasteMode`. That
bit is whatever the last `CSI ? 2004 h/l` said. A nested `zsh -f -i` killed with SIGKILL
never sends `CSI ? 2004 l`, so the outer bash 3.2 (no bracketed paste) is handed the frame;
spec 037 round 5 saw readline in vi mode read the ESC as leaving insert mode and run
`iecho SECONd`.

**Change: the bit counts only if it was set at this prompt.** Every editor that supports
bracketed paste turns it on per line, when it starts reading: zsh's ZLE in `zleread`, after
`precmd`; readline (bash 5.1+) in `rl_prep_terminal`, after `PROMPT_COMMAND`. Tervin's hooks
emit `OSC 133;A` from `precmd` / `PROMPT_COMMAND`. So at a live prompt that frames pastes,
the last `CSI ? 2004 h` comes **after** the last `133;A`; in the stale transition it comes
**before** (the outer shell's `precmd` emits `133;A` after the nested editor's `2004h`).

- In `TerminalPane`'s mount effect, beside the existing `registerOscHandler(133, …)`: on
  `A`, set `handles.pasteArmedAtPrompt = false`; a new
  `term.parser.registerCsiHandler({ prefix: "?", final: "h" }, …)` sets it to `true` when
  the params include 2004. Both handlers return `false` (observe only; xterm still applies
  the mode). Disposed with the others.
- `paneFramesPaste` returns `term.modes.bracketedPasteMode && handles.pasteArmedAtPrompt`.
- Nothing else reads `paneFramesPaste`. The broadcast paste gate
  (`bracketedPasteEverywhere`) and xterm's own framing of a person's paste are not changed.
- The refusal sentence in `steprunner.ts` (`not_one_line`) says "has not turned bracketed
  paste on at this prompt" instead of "has not turned bracketed paste on".

**What is sent does not change.** A multi-line step is still either framed exactly as today
or refused with nothing submitted. The change only moves cases from the first to the second.
A shell whose editor turned the mode on before `133;A` would now be refused, not mangled;
the real-PTY test below checks zsh and bash against that ordering, and fish is checked if
installed.

**Tests:**
- Real PTY (`crates/shell-integration/tests/real_shells.rs`, its existing harness, which
  loads Tervin's real hooks): `a_live_prompt_turns_bracketed_paste_on_after_its_prompt_mark`
  for zsh (and bash 5 / fish where found), and
  `a_killed_nested_zsh_leaves_bracketed_paste_on_from_before_the_outer_prompt_mark`: hooked
  bash 3.2 pane, run `zsh -f -i`, wait for its `ESC[?2004h`, `kill -9` it, wait for the outer
  `133;A`; assert the last `ESC[?2004h` precedes the last `133;A` and no `ESC[?2004l` came.
- jsdom with real xterm (`ui/src/lib/steprunner.dom.test.tsx` or the existing
  TerminalPane DOM tests): feed a pane the two byte orders through the real xterm parser;
  `paneFramesPaste` is false for the stale order and true for the live one, and a two-line
  step through `startStepRun` with `stepPaneAccess` submits nothing in the stale order.

**Not observed:** the real window; and bash 3.2 vi mode reading the frame is spec 037's
observation, not re-run here, because after this change nothing reaches it.

---

## Round 2 amendments (after review round 1, NO-GO; `review-round1.md`)

### #260, narrowed

1. **The predicate is a whitelist, not a comparison with the label.** An affirmative press
   from the banner or the menu is passed to `resolve_request` only when the pending
   request's `action` is one line that every surface draws exactly:
   `pub(crate) fn drawn_as_written(action: &str) -> bool` is true only when the action is
   non-empty, at most 80 characters, every character is printable ASCII (`' '..='~'`), its
   first and last characters are not spaces, and it does not contain `[~~]` (muda's
   placeholder, which `strip_mnemonic` turns into `&` and which no escaping can display).
   Anything else is false: a newline, a CR, a tab, a trailing escaped space, a zero-width
   or bidi character, U+0085/2028/2029, `…`, non-ASCII text. Round 1's P1s 1 and 2 and P3
   are all outside the whitelist. `&` stays allowed because `lib.rs::menu_label` escapes
   it; a test runs muda's own `strip_mnemonic` rule over `menu_label(action)` for every
   action the whitelist admits in the test set and asserts it comes back unchanged.
2. **A withheld press shows the request that was pressed.** `BannerAnswer::Withheld` and
   `MenuAnswer::Withheld { request, why }`; `lib.rs` summons the window and emits
   `APPROVAL_RESOLVED_EVENT` with `result: null`, the notice, and a new `show: true`.
   `ApprovalResolved` in `ui/src/lib/api.ts` gains `show?: boolean`; `App.tsx`'s listener
   calls a new `showApproval(requestId)`: a request a pane draws (`paneForRequest`) moves
   the keyboard to that pane on the Terminal surface (as `PANE_FOCUS_REQUEST_EVENT` does);
   any other sets `shownApprovalId`, and `sheetRequest` returns that request first while it
   is pending and no pane draws it, and the first pane-less one otherwise. Round 1's P2.
3. Labels: as before, `first_line(action)` plus ` (+N more lines)`. The label is only
   what is drawn; no decision reads it.

**Not observed (unchanged):** native layout. The whitelist bounds characters, not pixels:
an 80-character ASCII line in a banner body is assumed to be drawn whole, which is the
bound the banners already rely on and which no test here can see.

### #223, narrowed: a multi-line step is never framed

Round 1 showed that no reading of xterm's state establishes what the reader does with
`ESC[200~`: zsh with the bracketed-paste widget unbound still turns the mode on; a
non-shell reader can emit the same marks; a check made before the awaited
`watchBlocks` subscription can be stale at the write; and restore and reattach replay
history. So the step runner stops framing.

- `steprunner.ts`: a step of more than one command line is refused before anything is
  submitted, in every pane, with the existing `not_one_line` outcome. `PASTE_BEGIN`,
  `PASTE_END` and the framed write go; the write is `${command}\r` for a one-line step,
  exactly as today. The refusal sentence says the step is several lines and that Tervin
  submits one line per step, so the person can split it or run it themselves.
- `StepPorts.bracketedPaste`, `PaneAccess.bracketedPaste` and `paneFramesPaste` go: nothing
  reads them. `bracketedPasteEverywhere` (a person's own paste) is unchanged.
- What is sent: strictly less. A one-line step is unchanged; a multi-line step that used to
  be framed is now refused with nothing written. Every round-1 finding on #223 is about a
  framed write, and none can occur.
- Tests: the existing multi-line framing cases in `steprunner.test.ts` become refusals
  with nothing submitted, whatever the pane says about paste; a two-line step through
  `startStepRun` with the product's `stepPaneAccess` into a real xterm whose program turned
  2004 on still writes nothing. The real-PTY ordering test is dropped: nothing depends on
  the ordering any more.
- Cost, said plainly: a Warp workflow step that is a heredoc or otherwise spans lines no
  longer runs from a workflow or a notebook. It did run before, into any pane whose bit
  was on, including the panes where it ran as something else.

---

## Round 3 amendments (after review round 2, NO-GO; `review-round2.md`)

### #260, narrowed again: a withheld press is the existing `Ignored` answer

1. **No handoff.** The round-2 `Withheld` variants, the `show` field, `showApproval` and
   `shownApprovalId` are dropped. An affirmative press from the banner or the menu on a
   request that fails the surface's whitelist returns the answer that already exists for a
   press that decided nothing, `BannerAnswer::Ignored(why)` / `MenuAnswer::Ignored
   { request, why }`, so `lib.rs` is unchanged: the request stays pending and the window
   gets the sentence on its notice rail, exactly as when Touch ID does not confirm. Nothing
   is summoned and nothing is selected, so no request is put in front of another (round 2's
   two P2s on the reveal). The person answers it where every request is answered today.
2. **One whitelist per surface, and a reason that is true on each.**
   `drawn_as_written(action)`: non-empty, at most 80 characters, every character in
   `' '..='~'`, first and last not a space. The menu adds `!action.contains("[~~]")`
   (`menu_bar::request_item` and `menu_bar::answer`); the banner does not, because the
   banner body is not passed through muda. The sentences: banner, "The banner shows an
   action only when it fits on one line exactly as it would run, and this one does not, so
   nothing was approved. It is still waiting in Tervin." Menu: the same with "menu".
3. Labels as before: ` (+N more lines)` after the first line when there are more.

**Out of scope, and why (round 2's P1 on the window).** The window's own approval surfaces
are where every request is answered today, for every route, and how they draw an action is
not changed by sending fewer approvals to them. Two of their defects are real and are
pre-existing: the pane card, the Agents queue row and the inspector draw the action in a
`div`/`code` without preserved white space, so `report  final.txt` reads as
`report final.txt`; and no surface, the sheet's textarea included, marks a character that
draws as nothing (U+200B). The first is fixed here because it is three class names:
`whitespace-pre-wrap` on `approval-card-command`, `approval-inbox-action` and
`inspector-command`, with a DOM test that a double space and a line break survive in each.
The second is filed as its own issue with round 2's input, because deciding how a sheet
shows an invisible character in an editable command is a design of its own.

### #223, round 3: one line, its own bytes, nothing else

- Never framed (round 2). `PASTE_BEGIN`, `PASTE_END`, the ports and `paneFramesPaste` go;
  the direct import in `pane-oneline.dom.test.tsx` and the port in the `runrecord.test.ts`
  fixture go with them; `isThisStep`'s multi-line spelling goes, since no multi-line step is
  submitted.
- **The bytes written are the line that was listed.** One trailing LF is still not a
  line (a YAML block scalar ends with one), and it is now also not written: the step's text
  is `command` without that one LF, and that text is what is checked, what is waited for
  and what is written, followed by the one CR. Round 2's notebook input
  (`IFS= read -r reply; …` + LF) writes `IFS= read -r reply; …\r`, one terminator.
- **TAB joins the refused controls**: `CONTROL` becomes every C0 character but LF, plus DEL
  and C1. LF is then refused by the line count: after the one trailing LF is dropped, any
  LF left makes the step more than one line. Round 2's `…/usr/bin/whoa<TAB>…` input is
  refused before anything is written.
- Both checks, at preflight and after an edit, run the same function on the same
  normalised text, and both refusal sentences are rewritten without bracketed paste: "Step
  N of M is K command lines. Tervin submits one command line per step, so nothing was
  submitted; split it into steps or run it in the pane yourself." The preflight path keeps
  `refused`, the post-edit path keeps `not_one_line`; `lib/triggers.ts` reaches the same
  function, and `triggers.test.ts`'s framed-write and old-sentence expectations become a
  refusal with nothing written.
- Tests: in `steprunner.test.ts`, a two-line step is refused with nothing submitted in a
  pane that reports paste on; a one-line step with one trailing LF is written as the line
  plus one CR; a step with a TAB, and an edited command with a TAB or a second line, are
  refused with nothing written. In a DOM test with a real xterm and the product's
  `stepPaneAccess`, a two-line step writes nothing.

---

## Outcome: no GO after three rounds, so neither fix is built

Round 3 (`review-round3.md`) was NO-GO, and three rounds is the limit this branch was given.
Following that rule, no code for #260 or #223 is on this branch. Each issue carries a comment
with the three rounds' findings, so whoever takes them up starts from the narrowed designs and
from what is still open: for #260, whether the banner's Approve stays reachable with previews
hidden and a notice that outlives its request; for #223, a whitespace-only step that submits a
draft already at the prompt, an invisible character in a listed step, and an edit refused only
after a second approval.
