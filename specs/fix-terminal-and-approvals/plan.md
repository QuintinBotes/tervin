# Plan: fix-terminal-and-approvals

Two parts of this branch touch protected surfaces and are planned here for review: part A
(#317) changes four shell-integration hooks, part B (#260) changes what the notification
banner and the menu bar extra offer on a held approval. #164 (store cap) and #223 (step
runner) are UI-only and are not part of this review.

## Part A, #317: a saved command is typed only on a prompt mark the shell wrote

**Withdrawn after round 2 (review-round2.md, Part A NO-GO), before any hook was changed.** Round 2
showed a startup script can expand the keyed prompt (`print -P "$PS1"` in `.zlogin`) before the line
editor is reading, that input from writers the renderer cannot see (a `terminal.sendText` binding, the
control socket, a second daemon client) can move a genuine keyed prompt under another program, and that
eligibility belongs to the resolved launch. Its suggested smaller change was taken instead, and it
touches no protected surface: the saved command is **offered** (a toast naming the pane and the
command, with a "Type it" action) at the first prompt mark or when `PROMPT_WAIT_MS` expires, and is
typed, without Return, only when the person takes the offer. No mark types anything. The text below is
the design as reviewed, kept for the record.

*Revised after round 1 (review-round1.md): the key is no longer a literal in `PS1`, it is fresh
per spawn, only a plain-shell spawn is given one, and the pane disarms on a reattach, on input,
and when it has no session yet.*

**Today.** `TerminalPane.tsx` registers an OSC 133 handler; on the first `133;B` it types the
pane's `pendingCommand` (no Return), or after `PROMPT_WAIT_MS` (5 s) it drops it and pushes a
notice naming it. Any `133;B` in the byte stream counts, including one in a motd `cat` by
`.zshrc` before `ssh-add` asks for a passphrase, or one in nushell's raw OSC 2 title (#212).
No rule over the stream alone is sound: static bytes can contain any sequence of marks.

**Change.** A per-spawn secret the shell puts on its own prompt-end mark at the moment it draws
the prompt, and that no static byte source can contain.

1. UI (`TerminalPane.tsx`).
   - At each `ptySpawn` (first spawn and a respawn) of a pane that has a `pendingCommand` and
     **no `program`** (a plain shell pane; ssh, tmux and agent panes are never armed), draw a
     fresh key of 128 bits from `crypto.getRandomValues` as 32 lowercase hex characters, keep it
     in the pane's in-memory handles (never in the store, so never persisted), and add
     `TERVIN_PROMPT_KEY=<key>` to that request's existing `env` list. The IPC command's shape is
     unchanged.
   - The `B` arm of the OSC 133 handler keeps everything it does today; only the call to
     `typeStoredCommand` is conditioned on the payload being exactly `B;tervin-key=<key>` for the
     current key. Any other `B` leaves the command pending; the existing 5 s expiry then drops it
     with the existing notice.
   - Disarm (forget the key, so no later mark can match and the expiry reports the command):
     when the pane takes a session back from a supervisor (`takeBackSession`, the one route a
     replay enters xterm), and when bytes the person sent reach this pane's PTY before the
     command was typed: the `onData` path when `typed` (the existing flag that separates
     keystrokes, IME and paste from xterm's automatic replies, which zsh themes trigger at
     startup) and `broadcastWrite`'s targets. Typed-ahead input is how a genuine keyed prompt can
     already belong to a program the shell started (round 1, P1 3).
   - `typeStoredCommand` returns without consuming anything when the pane has no backend session
     id yet (round 1, P2), so the command stays pending for a later keyed prompt or the expiry.
2. Hooks. Each reads `TERVIN_PROMPT_KEY` once at load into a **non-exported** shell variable,
   only if it is exactly 32 characters of `[0-9a-f]`, then removes it from the environment so no
   process started afterwards inherits it. The key is never written into `PS1` or any other
   variable a user could have exported; it is substituted at display time from the private
   variable:
   - bash: the `PS1` append becomes `\[\033]133;B;tervin-key=\${__tervin_key}\007\]` when a key
     was read (the `$` escaped, so `PS1` holds the literal `${__tervin_key}`, which bash's default
     `promptvars` expands when it draws the prompt). An exported `PS1` printed by `printenv` shows
     `${__tervin_key}`, not the key. With `promptvars` off the mark carries the literal text and
     never matches: held and reported.
   - zsh: without `PROMPT_SUBST` (not set by Tervin, and not to be), the prompt escape `%9v`
     expands `psvar[9]` at display. The hook sets `psvar[9]` at load and again in
     `__tervin_precmd`, and the appended suffix is `%{\033]133;B;tervin-key=%9v\007%}`. `PS1`
     holds `%9v`, not the key; `psvar` is an array and cannot be exported (its tied scalar
     `PSVAR` could be, and then holds the bare hex key with no ESC, so printing it writes no mark).
     A theme that clears `psvar` after the hook's `precmd` gives an empty field: held and reported.
   - fish (`fish_prompt` wrapper) and pwsh (`prompt` wrapper) write the field from a global,
     non-exported variable inside the function that draws the prompt.
   - nushell: unchanged; its own `133;B` never carries the key, so its saved command is always
     held and reported (closes #212's route for this feature).
   Without the variable every hook writes the bytes it writes today, so existing real-shell tests
   are unchanged.
3. Nothing else reads the field: `terminal-core`'s `parse_osc133` and every UI reader classify by
   the payload's first character.

**What it protects against, and what not.** Any mark written by something that does not know the
current spawn's key: a file, a directory or host name, a title, an exported `PS1` printed during
startup, program output, a replay of an earlier spawn's prompt. Code running as the user inside
the pane that deliberately reads the key from the shell's private variable (or, in a nushell or
an unhooked pane, from the environment, which the plain-shell restriction narrows) and writes the
keyed OSC can still cause the command to be typed, without a Return. Such code can already run
anything itself, so this is not a boundary the feature claims. The remaining race is input the
pane cannot see: bytes written to the PTY by another process (none in Tervin's design).

**Tests.** UI (`terminal-storedcommand.dom.test.tsx`): a bare `B` and a wrong-key `B` type nothing
and the expiry notice names the command; the right key types it once; a pane with a `program` gets
no key in `env`; a keyed `B` delivered before `ptySpawn` resolves types nothing until a later keyed
`B`; typed input before the keyed `B` disarms; a reattach disarms. Real shells (`real_shells.rs`):
zsh and bash with the key in the environment write `133;B;tervin-key=<key>` at the first prompt,
`printenv TERVIN_PROMPT_KEY` in a child prints nothing, and with `PS1` exported by the rc file a
`printenv PS1` run from the rc writes no keyed mark; an invalid value writes a bare `B`. fish and
pwsh where installed.

## Part B, #260: the native surfaces do not approve

*Round 2: GO (review-round2.md). Its P2 wording and P3 marker were applied as worded: the menu item
reads "Open Tervin", a legacy banner Approve answers "Nothing was approved from this banner. Open
Tervin to review the request.", and a label whose line break was dropped with no further line reads
"(continues)", in `commands::approval_label`, local to these two surfaces.*

*Revised after round 1: the whitelist is withdrawn. Round 1 showed that `request.action` is itself
a summary for tool requests (`Write notes.txt` releases a write whose content no surface showed,
`state.rs` builds it from `summarise_tool_input`), and that Notification Center can hide a banner's
whole body (Show Previews: Never) with no signal in the response. No check over the label can
establish that the person saw the operation. This takes the round's suggested smaller change.*

**Today.** The approval banner (`CATEGORY_GATE` "Approve", `CATEGORY_OBSERVED` "Acknowledge")
and the menu bar extra's request item ("Approve once" / "Acknowledge") answer `Approve { Once }`
through `resolve_request`, after showing `first_line(action)`.

**Change.**
1. Banner: both categories are registered with **Deny** and **Open thread** only; the affirmative
   `UNNotificationAction` is gone. `notify::approval::action_for(APPROVE)` (a banner an earlier
   build posted, still in Notification Center) answers `BannerAction::Ignore` with a sentence about
   the press: "Approving is done in Tervin, where the whole action is shown, so nothing was
   approved from that banner." It never reaches `resolve_request`. The `APPROVE` identifier stays
   only for that arm.
2. Menu bar extra: the request item's children are **Deny**, then **Open Tervin to approve** (the
   existing `OPEN` action, which brings the workspace forward and decides nothing), then the
   existing statements. `menu_bar::APPROVE` and its arm in `action_for` are deleted; the menu is
   rebuilt by the running build, so no older item can carry it.
3. Labels: the banner body's first line and the menu item's label are `first_line(action)` plus
   ` (+N more lines)` when the action has N further non-empty lines, so a multi-line action is
   visibly incomplete where it is listed.
4. Deny is unchanged on both: it releases nothing. Dismissal, stale requests, Touch ID on the
   sheet, and every in-app approval path are unchanged.
5. Words that describe the removed affirmative move with it: the capability sentences in
   `macos.rs`, `lib.rs`'s log line, `SECURITY.md`, `docs/AGENTS.md`, and the UI's strings that
   relay banner answers, under the consistency tests that bind them.

**Tests.** `approval_decision_path.rs`: an `APPROVE` press on a `CATEGORY_GATE` banner for a held
request returns `Ignored`, leaves the request pending and writes no audit row; Deny from either
category still decides through `resolve_request` with the sheet's audit row; the Touch ID tests
that pressed the banner's Approve move to the sheet's path (`rules_resolve`), which is the only
route Touch ID now guards. `menu_bar_extra.rs`: no request item has an approve child; it has Deny
and the Open child; the label for `sudo -l` then `printf '%s\n' second` ends ` (+1 more line)`.
