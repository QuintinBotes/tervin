# Spec 18 — macOS native integration

Designed in full in `docs/reference/tervin-workspace-v2.dc.html` and **built almost not at
all**. The mockup's Settings has a dedicated "macOS" tab with four groups and nineteen
rows; the app has `tauri-plugin-opener` and `tauri-plugin-dialog` and nothing else.

## Context

The mockup's own framing: *"Tervin behaves like a native Mac app: system notifications you
can act on, a Dock badge for work that needs you, and credentials in the Keychain."*

**Two of those three are the work. The Keychain is not**, and the mockup is stale on it —
see 18.4 below and spec 00.4 for the reasoning. Nothing in this spec asks anyone to put a
secret in the Keychain.

This is the largest designed-and-unbuilt surface in the project. It matters more than it
looks, because the product's central object — an agent waiting for a permission decision —
is exactly the thing a desktop notification should be able to answer without you switching
apps.

## Slices

### 18.1 — Notification Center, with actions
Four rows on by default in the mockup, one off:

- **Agent needs approval** — *"Banner with Approve / Deny / Open thread — actionable
  without focusing Tervin."* This is the important one.
- **Thread finished or failed** — grouped per thread, summary in the body.
- **Long command completed** — only when Tervin is in the background and the command ran
  over 30s. The 30s threshold is a constant and carries its reasoning.
- **Time Sensitive for permissions** — permission requests break through Focus; everything
  else stays quiet.
- **Focus filter** (off by default) — Tervin registers a Focus filter so Do Not Disturb
  holds non-urgent alerts.

This said "needs `tauri-plugin-notification`", and that instruction turned out to be
wrong. Slice 18.1b posts through `UNUserNotificationCenter` directly instead: that
plugin's desktop backend has no `threadIdentifier`, so ten finished Threads would leave
ten banners, and no action buttons, so the row above that matters most would still be
absent. The argument is in `crates/tervin-app/Cargo.toml`.

**What has landed.** 18.1a states all five rows in Settings → macOS. 18.1b posts the
Thread and long-command banners. 18.1c gives the approval banner Approve, Deny and Open
thread — a `UNNotificationCategory` per reading of `interceptable`, and a delegate whose
only job is to turn an action identifier into an `ApprovalOutcome` and hand it to
`commands::resolve_request`, the body of the call the sheet makes. It approves for
`Once` and no wider: the two wider scopes need `available_scopes` and the risk detail on
screen, which a banner cannot show. A dismissal decides nothing and says so. Time
Sensitive and the Focus filter remain stated absences, both blocked on code signing
rather than on code.

**The honesty constraint bites here.** An approval answered from a notification must be
the *same* decision path as the in-app sheet — same Rules classification, same audit
entry, same `enforceable` flag. A notification that approves something the gate could not
have stopped must say "observed", exactly as the sheet does.

Also: OSC 777 notifications from programs are already parsed and shown in-app only,
deliberately (`ui/src/App.tsx:150-157`) — *a process asking for one is not the same as the
person wanting one*. Keep that distinction. A program's notification is not promoted to
the OS just because Tervin now can.

*Exit, met for the decision path:* `cargo test -p tervin-app -- approval_decision_path`
answers one request with the approval sheet's own wire payload and another with the
banner's button, and compares the audit rows field by field — actor, phase, verdict,
authority, scope, reason, Thread, and the serialised `RiskAssessment` that carries
`enforceable`. A denial leaves the command unrun, the request out of
`pending_requests()`, and no grant behind. `ui/src/app.bannerapproval.dom.test.tsx`
holds the other end: the window stops asking a question the banner answered, and does
not stop asking one it merely dismissed. A program's OSC 777 stays in-app, asserted by
`ui/src/app.background.dom.test.tsx`.

**What none of that proves.** No test presses a button on a real banner, and none can:
macOS gives a process with no application bundle no notification centre, so the delegate
cannot be reached from any binary `cargo test` builds. Everything from the action
identifier inwards is asserted; delivery and the press are `docs/MANUAL-TEST.md` §8b,
which has not been run.

### 18.2 — Dock badge, Dock progress, Dock menu
- **Badge** — the number of agents waiting on you. `ThreadState::needs_user()` already
  computes this.
- **Progress** — a progress bar during builds, tests and long agent runs. Only where
  progress is actually reported; a runtime that reports none gets no bar.
- **Dock menu** — recent projects, new tab, new agent profile.

*Exit:* the badge matches the Deck's waiting count. No fake progress.

**What has landed.** 18.2a ships the badge and, deliberately, not the bar.

The badge is the count the window is already drawing, pushed rather than recomputed.
`ThreadState::needs_user()` does compute this on the Rust side and is *not* what the
badge is made of: two counts of one thing agree until somebody adds a state to one of
the partitions, and the failure that produces is a Dock icon insisting an agent is
waiting while the Deck says none is. So `App.tsx` sends `threadsNeedingUser(s).length` —
the same derivation as the waiting chip and the Deck's own "Waiting on you" heading —
through `dock_badge_set`, and "the badge matches the Deck" is true by construction rather
than by agreement. `macos::dock::badge_for` decides only what the platform is handed, and
its one judgement is that zero clears the badge: Tauri documents `Some(0)` and `None` as
equivalent, and on macOS the runtime maps `Some(0)` onto `dockTile.setBadgeLabel:@"0"`.

**No progress bar ships, and the row says why in the terms the honesty rule uses.** The
badge is a number Tervin holds; a determinate bar is a *fraction*, and nothing here has
a denominator. `tervin_core::task::TaskProgress` carries no total by explicit decision —
a directory walk does not know how many files it will find until it has found them — no
runtime reports a completion fraction, and `block://progress` counts bytes against no
expected size. `dock_progress` is `Unsupported` with all three named, so the row cannot
be closed by dividing by something.

*Exit, met:* `pnpm exec vitest run dockbadge` drives three observed Threads over
`thread://observed` and `thread://state`, stops two of them for a permission, and asserts
the count handed to the host and the number in the `waiting-chip` text agree **in the same
render** — the third Thread is there so a badge counting every Thread fails that
comparison rather than passing it by coincidence. Answering both drops it to zero.
`cargo test -p tervin-app -- macos_capabilities` holds the two host-side halves: zero
clears rather than drawing a zero, and the `dock_progress` reason names the absent total.

**What none of that proves.** No test has seen the Dock icon, and none can — a Dock tile
belongs to a running application, which no `cargo test` binary is and jsdom has none at
all. That is why `dock_badge` is `Partial` rather than `Supported`, and the icon itself is
`docs/MANUAL-TEST.md` §9h, which has not been run.

**18.2b went after the Dock menu and did not build one.** The row stays an absence, and
what changed is that the reason is now an answer — the old one said only that Tervin adds
nothing to the menu, which reads as an oversight and leaves the whole investigation to be
done again. Two things stand in the way, and **the toolkit is the second of them**.

*There would be nothing to put in it.* All three of the mockup's items — a recent project,
a new tab, a new agent profile — are carried out by the workspace window and by nothing
else. Opening a project is `set_project_root` **and** a file-index rebuild, a git refresh,
a Blocks refresh and a re-read of `.tervin/`, which is why `App.tsx`'s `chooseProject` is
five calls rather than one; a tab and the agent-profile editor exist nowhere but inside
the window. The host has no route to ask the window for any of the three — nothing in it
listens for one — so a Dock menu today would be three items that did nothing, on the one
surface a user reaches for *because* the window is not in front of them.

*Reaching the menu is a runtime hook into another crate's private class.* A Dock menu is
`applicationDockMenu:` on the `NSApplicationDelegate`; `objc2-app-kit` declares it, and
nothing above that does. `tauri::menu` builds the application menu and the tray's; muda's
`ContextMenu` is a popup; tao owns the one `NSApplication` delegate there is and registers
it as the private class `TaoAppDelegateParent` in `EventLoop::new`, before any Tauri code
runs. The only route is `class_addMethod` on that class while the application is running —
a hook that stops working *silently* on the next tao release rather than failing to
compile, and one that AppKit may not honour anyway if `setDelegate:` has already cached
which optional methods the delegate answers to.

Both halves are in the row's own reason, which is the surface a user reads, and the
version half is held against the workspace lock file: `DOCK_MENU_TOOLKIT` in
`crates/tervin-app/src/macos.rs` names tauri, muda and tao with the versions the answer
was checked against, and
`the_dock_menu_absence_is_re_checked_when_the_toolkit_that_would_carry_it_moves` fails the
moment any of the three is bumped. A Dock menu API arriving upstream is the one thing that
turns this absence into a slice somebody can finish, and it will now announce itself.

*Exit, met on the second branch:* `cargo test -p tervin-app -- macos_capabilities` → 22
passed. Three of them are the Dock menu's: the reason names `applicationDockMenu:` and the
class that owns it, it accounts for all three items *before* it names the API, and the
versions it was checked against still match `Cargo.lock`.

**What none of that proves.** Nothing was hooked, so nothing was observed: this records a
reading of tao 0.35.3, tauri 2.11.5 and muda 0.19.3 and a reading of what the window would
have to be asked, not an attempt that failed. The `class_addMethod` route is untried.

### 18.3 — Menu bar extra
*"Compact Deck — approve or stop a thread without switching apps."* A small always-
available surface showing what is waiting and letting you answer it.

Same constraint as 18.1: the decision path is the real one, not a shortcut around Rules.

*Exit:* a permission can be approved and a Thread stopped from the menu bar, with the same
audit trail.

**What has landed.** The whole of 18.3. The menu is a model first and AppKit objects
second, which is what makes the decisions assertable: `macos::menu_bar` builds a `DeckMenu`
from the same grouping the Deck's own "Waiting on you" heading uses, and `lib.rs` turns
that into `NSMenu` items and decides nothing.

**Both verbs run the real path and neither is a copy of it.** Approve and Deny go through
`commands::resolve_request` — `rules_resolve`'s own body — so there is one classification,
one audit row and one reading of `interceptable`; an action Tervin could only watch is
offered **Acknowledge** rather than Approve, with the sentence saying that answering does
not undo it, because a menu item has no room for the sheet's disclosure block. Stop returns
the intention and `lib.rs` calls `commands::thread_stop`, the Deck's own button, rather
than ending the row: a Thread Tervin holds no session for is offered no Stop at all,
because ending its row would leave the process running.

**The scope is always `Once`,** whatever wider ones the request offers. A scope is how far
an approval reaches, and the two wider ones are decisions to take with `available_scopes`
and the risk detail in front of you.

**Answering happens off the main thread**, which is the one thing here that is about
plumbing rather than about honesty. AppKit delivers a menu press on the thread that draws
every window in the process, and with Touch ID required `resolve_request` waits on the
sensor for up to two minutes — so a decision taken there would freeze the application for
the length of a prompt that, needing that same run loop, would never appear. A press the
sensor did not confirm comes back as `MenuAnswer::Ignored` carrying the banner's own
sentence, because on this surface there may be no approval sheet on screen to read it in.

*Exit, met:* `cargo test -p tervin-app -- menu_bar_extra` → 15 passed. Both halves are
asserted against a real `AppState` on a real SQLite workspace database: the approval half
compares the menu's audit row with the approval sheet's field by field — actor, decision,
authority, scope, reason, thread, and the classification verbatim — after answering one
request each way; the Stop half asserts that a Thread Tervin started is handed to
`thread_stop` by id and that one it merely observed is refused. Also asserted: a late press
reports rather than decides, an item from another menu never reaches the rules engine, a
command containing `&&` is drawn as itself, and the icon is a template image with no colour
in it.

**What none of that proves.** No test has seen a status item: one belongs to a running
application, and `tauri::menu::Menu` cannot be constructed outside a running main thread.
`docs/MANUAL-TEST.md` §9m carries that half — the item drawn, pressed with the window
hidden, the audit row read back, and the window still painting while a fingerprint prompt
is up — and it has not been run.

### 18.4 — Touch ID and Secure Input, and no Keychain
The three security rows, and the reasoning for each is decided (see spec 00.4):

- **Keychain — decided against; do not build it.** This spec used to say "any secret the
  user hands Tervin goes to the macOS Keychain with only a reference on disk", and that
  instruction was wrong. Keychain item ACLs bind to the application's code signature;
  Tervin ships unsigned by decision (`COMPETITIVE-SPEC.md` §5) and an ad-hoc signature
  changes on every rebuild, so a stored item either re-prompts on every launch or becomes
  unreadable — an intermittent, inexplicable failure in place of a problem that has a
  plain fix. What Tervin does instead is store a secret variable's **name** and read its
  value from the environment at launch — shipped in `parse_alias_line`, asserted by
  `an_alias_whose_only_override_is_a_key_is_still_a_profile`. **SSH passphrases stay
  refused**: `ssh-agent` with `--apple-use-keychain` already owns that, and duplicating it
  makes Tervin a new target. The Settings row states the absence and why
  (`crates/tervin-app/src/macos.rs`, `keychain`). If a Keychain is ever wanted it is its
  own decision, with the signing question settled first.
- **Touch ID for high-risk approvals** — require biometric confirmation for `sudo`,
  production targets and destructive SQL. `rules-engine` already classifies risk, so this
  is a gate on an existing signal. It genuinely strengthens the permission model.
  Off by default; a biometric prompt the user did not ask for is hostile.
- **Secure Input awareness** — *"Tervin pauses scrollback capture while a password field
  is active."* This is a real defect being closed, not a feature: today a password typed
  at a `sudo` prompt could land in persisted scrollback. macOS exposes secure input state;
  use it, and pause both capture and Block output.

*Exit:* a `sudo` password does not appear in the database. A test asserts it. Touch ID
gates a high-risk action when enabled and is absent when not.

**What has landed.** 18.4a closes the Secure Input half and 18.4b the Touch ID half. The
Keychain stays decided against.

**Touch ID is a gate on a signal that already existed.** Every `ApprovalRequest` carries a
`RiskAssessment`, and the classifier already reaches `Critical` for the three things this
section names, so 18.4b adds no classification of its own: it reads `risk.level`, and asks
for a fingerprint before a `High` or `Critical` approval is put through. `High` is included
as well as `Critical` because that is where "touches history, credentials, networks, or
state Git cannot recover" lands, and a gate that let a force push past would be drawing a
line the user cannot see.

**The check is inside `commands::resolve_request` and not in the sheet**, which is the
whole of the security argument. A check in `ApprovalSheet.tsx` would be one the
notification banner of 18.1c and the menu bar extra of 18.3 walk straight past, and both
of those answer the same requests with the same authority. All three inherit it.

**Off by default, and the mockup's `on: true` for this row is wrong.** A biometric prompt
nobody asked for is hostile, so nothing is asked for until `security.touch_id_high_risk`
holds `"true"` — set from the switch in Settings › macOS, the only control in that section
that changes anything. Denying is never gated (requiring a fingerprint to say no would make
the safe answer the one that can fail), and neither is `EditAndRun` (the edited text is
re-classified from scratch, and the approval that follows is the one this is about).
Approving *and* writing a standing rule both are.

**Neither failure is an approval and neither is silent.** A cancelled prompt and a machine
that cannot ask both refuse the *resolution*: nothing runs, no audit row is written, and
the request is still in `pending_requests()` — so the sheet is still asking and the same
decision can be taken again. They are reported as two different words, `unconfirmed` and
`unavailable`, because they need different things from the reader: one is finished with,
the other needs something changed before any high-risk approval will go through. A setting
that cannot be *read* refuses too, rather than being rounded down to "off": a missing row
is the user not having asked for this, and a table that will not answer is Tervin not
knowing what it promised.

`LAContext` is bound by hand — one `extern_class!` and three selectors against
`#[link(name = "LocalAuthentication", kind = "framework")]` — rather than by taking
`objc2-local-authentication`, which is in neither the lock file nor the local registry
cache. The argument is in `crates/tervin-app/Cargo.toml`. `rules_resolve` became an `async`
command in the same slice, so the wait for a finger happens on a worker rather than on
whichever thread Tauri runs a synchronous command on.

*Exit, met:* `cargo test -p tervin-app -- approval_decision_path` → 27 passed. With the
setting off a `Critical` request resolves and the sensor is not consulted at all — asserted
by a counter, against a sensor that would have confirmed, because otherwise the claim is an
absence of evidence. With it on and the sensor refusing, the answer is `unconfirmed`, the
audit table is empty, and the request is still pending.

**What none of that proves.** No test has seen a Touch ID prompt, and none can: a
fingerprint needs a finger. The sensor is the one thing stood in for, and everything around
it — the threshold, which outcomes are gated, the setting's reading, what each verdict does
to the request and the audit table — is driven for real. `canEvaluatePolicy` *is* called for
real, in `this_machines_own_answer_about_touch_id_comes_from_the_framework`, which is what
holds the hand-written binding to the framework. The prompt itself is `docs/MANUAL-TEST.md`
§9l, which has not been run.

**The signal is the pty master's own termios, and the discrimination is the whole of
it.** `ECHO` cleared *while `ICANON` is still set* — a canonical read with echo
suppressed, which is what `getpass(3)` does and with it `sudo`, `ssh`'s
`readpassphrase`, `read -s` in both shells, and a bare `stty -echo`. `ECHO` on its own
would have been useless in the direction that matters most: zsh's ZLE and bash's
readline clear it too, because they draw every character themselves, and so does every
full-screen program — so a pane would have read as "secure" at every idle prompt and
inside `vim`, and capture would have been paused for the entire session. All four
implementations and all four negatives were driven over a real pty while this was
written, and `crates/terminal-core/tests/secure_input.rs` keeps the comparison.

It is deliberately **not** `IsSecureEventInputEnabled()`. That flag is process-global —
it answers for whichever application called `EnableSecureEventInput`, which may not even
be Tervin — and it cannot say *which* of six panes is asking. This pty belongs to
exactly one.

The transition travels as a new `PtyEvent::SecureInput` and, for a daemon-supervised
pane, as a new `ControlMessage::SecureInput` on the socket: the fd lives in whichever
process opened the pane, so a direct read from the app would answer for panes it does
not own. `PROTOCOL_VERSION` went to 2 for it, because an older daemon never sends one
and an app that kept talking to it would have the gate silently missing.

**What is gated, and what is deliberately not.** Three things stop while a pane holds
one: the window does not serialise that pane's screen and `commands::save_scrollback`
refuses to store it if asked anyway; a broadcast covering that pane sends nothing to any
of its members; and a paste *into* it is not kept in the paste ring. The pane wears an
amber strip and border saying so — a capture that stops silently is a capability claim
in reverse.

Broadcast is the leak that exists today and the reason the slice is worth its size: type
a `sudo` password into a pane under broadcast and every keystroke is duplicated into the
other members, where echo is on and the password is drawn, captured into those panes'
Blocks, and serialised into their scrollback. The pane you typed it into is the only one
not echoing.

**The Block builder is deliberately not gated, and that is stated rather than quietly
skipped.** With `ECHO` clear the kernel does not put the typed characters into the pty's
output at all, so there is nothing in the byte stream for the builder to capture;
suppressing chunks instead would have cost real output, because the watcher polls on its
own thread and up to 20 ms of a command's output either side of the window would have
been dropped for a leak that does not exist. Dropping output that cannot be classified
is the failure the honesty rule names by itself.

*Exit, met:* `cargo test -p terminal-core -- secure_input` → 11 passed. It drives a real
pty, issues `stty -echo`, types a distinctive string, restores echo, and asserts the pane
reported the window once and closed it once and that nothing typed reached the chunk
stream — and it runs every claim over both the in-process and the daemon transport. The
eleventh is the reattach the daemon exists for and the one place this leak comes back: a
second client connects to a pane that is *already* at the prompt, and is told so after the
replay boundary rather than inside it, because the gates it closes are about the pane now.
`cargo test -p tervin-app -- secure_input` → 4 passed: the same sequence
through a real `block_engine::Store`, with the string in no scrollback row, no Block
command and no Block output, and a refused `save_scrollback` that says why and starts
working again when the prompt is answered. `pnpm exec vitest run terminal-secureinput` →
9 passed: broadcast sends nothing while any pane it covers holds one, the rail says so,
and a pane that *exits* while holding one stops claiming it — the host clears its own
record on `pane://exited` and sends no `active: false` for a pane that has gone, so a
claim left standing in the window would have had no event that could ever clear it.
Settings › macOS's `secure_input` row is `Partial` and names the termios signal, held
there by two tests that fail if it states an absence while `PtyEvent::SecureInput` exists
or if it and SECURITY.md stop saying the same thing.

**What none of that proves.** No test runs `sudo` — that needs a password belonging to
whoever runs the suite — so what is asserted is the mechanism `sudo` uses rather than
`sudo` itself. No test presses a key on a screen or looks at a Dock, a border or a
prompt; `docs/MANUAL-TEST.md` §9i carries that half and has not been run. And the signal
does not catch everything: a program that reads a password in raw mode and draws its own
masking clears `ICANON` too and reads as an ordinary full-screen program. The strip
claims that *this read is not echoed*, which is what was observed, and nothing about
passwords in general.

### 18.5 — System conventions
- **Follow system appearance** — overlaps spec 05.3; whichever lands first does it.
- **Native tabs, Split View, Stage Manager** — standard AppKit window behaviour.
- **Services and Finder** — *"Open in Tervin"* in the Finder context menu and Services
  menu.
- **Shortcuts.app and a `tervin://` URL scheme** — run saved workflows from Shortcuts;
  `tervin://` links open a project or thread.
- **Spotlight and Quick Look** (off by default in the mockup) — exported Blocks and diffs
  indexed and Quick Look-able.

The URL scheme is the one with a security dimension: a `tervin://` link is untrusted input
from anywhere, including a web page. It may navigate; it must not run anything. State that
in `SECURITY.md`.

*Exit:* `tervin://` opens a project and cannot execute. "Open in Tervin" appears in Finder.

> **The second half of that exit line is corrected below.** "Appears in Finder" reads as a
> top-level item in the right-click menu, and that is a Finder Sync app extension —
> signed, with the app hosting it. What an unsigned bundle can put there is the entry in
> the right-click **Services submenu**, which is what 18.5b built and what the capability
> row claims. One submenu deep is a small difference and is exactly the size the honesty
> rule is about.

**What has landed.** 18.5a ships the scheme, and the refusal is the feature.
`crates/tervin-app/Info.plist` declares `CFBundleURLTypes` — the bundler merges a plist of
that name beside `tauri.conf.json`, and there is no configuration key for a url scheme in
Tauri 2.11 — and `RunEvent::Opened` is answered in `lib.rs`, which is why `run()` now
builds the app and runs the loop rather than calling `Builder::run`.

**The security argument is the type, not the parser.** `commands::Navigation` has two
variants, `Project` and `Thread`, both naming something that already exists on the
machine. There is no variant carrying a command, a prompt, a program, or bytes for a pane,
so nothing on the far side of the parse has anything to run. What the parser adds is that
everything else is refused *by name*: a verb that is not one of the two, a query string or
a fragment even on the two that are accepted, a `..` before and after percent-decoding, a
control character, a malformed escape, a link longer than any path. A project path is then
resolved through its symlinks and measured against the open project and the home directory
— the same two roots `open_path` uses and the opposite answer, because that command asks
the user about a path outside them and a link has nobody to ask. A `thread` id must name a
Thread the store already holds.

`set_project_root`'s body became `commands::open_project`, the seam 18.0 established for
`resolve_request`: a `#[tauri::command]` takes a `State` and an AppKit event has no
webview, and a second sequence for "open a project" would be one that could forget the
index or the triggers. A refused link is logged and shows nothing — a sentence on the
notice rail chosen by whoever sent the link would be a web page writing into the
workspace — and does not raise the window either.

*Exit, met:* `cargo test -p tervin-app -- url_scheme` → 12 passed. It puts a table of
hostile links through the real parser and asserts each is refused by the name of the rule
that refused it, drives the half that depends on the machine against a real `AppState` and
a real symlink out of a real temporary home, and reads the section of `commands.rs` and
the handler in `lib.rs` that a link reaches, failing if either mentions a way to start a
process, write to a pane, start an agent or answer a permission. `plutil` — Apple's own
parser — reads `Info.plist` and its scheme is compared against the one the code accepts.
`capability_surface` still passes: the webview gained nothing, because none of this is
reachable from it.

**The window acts on a link rather than catching up with one on its next read.** The host
emits `link://opened` and `ui/src/App.tsx` subscribes: a `project` re-reads the environment,
git, the Blocks list and the committed `.tervin/` — `chooseProject`'s four refreshes, in its
order — because the host has already changed the root by then and without them `@path`
completion and triggers would resolve against the new project while the identity button,
Review and Blocks still described the old one. A `thread` is the half the host cannot do at
all, a timeline being a surface: it loads the conversation out of the event store, the same
route the prompt history's **Open Thread** takes, and brings the Agents surface up.
Deliberately not a resume — a Thread whose session ended stays ended, because a link that
restarted an agent would be a web page starting a process. `pnpm exec vitest run app.link`
→ 3 passed, counting each of the four refreshes separately so three of them cannot go
missing behind the fourth.

**What none of that proves.** No `.app` was built and no link was ever opened: nothing here
registers a scheme with LaunchServices, and `docs/MANUAL-TEST.md` §9j carries that half and
has not been run.

**18.5b puts "Open in Tervin" where an unsigned bundle can actually put it**, which is the
Services submenu. `Info.plist` gains an `NSServices` entry — the menu words, the selector
`openInTervin:userData:error:`, the application's port name, and `public.folder` as the
one send type — and `macos::services` answers it: an `NSObject` set as the application's
services provider through `setServicesProvider:`, whose whole method body is to read the
file urls off the pasteboard and hand them to a callback.

**The entry gains nothing the scheme does not already have, by construction rather than by
review.** `services::requested` turns one folder into the `tervin://project/…` link naming
it, and `lib.rs`'s handler passes that link to the same `open_link` a real link reaches.
So a Service inherits every refusal 18.5a wrote — outside the roots, a symlink that leaves
them, not a directory, a `..`, a control character — without any of them being written a
second time, and a folder outside the open project and the home directory is refused with
the log line a link gets. The encoder is the only new code on that path, and its failure
direction is stated and tested: a byte left unescaped ends the path early, is read as a
malformed escape, or names a different path *inside the same two roots*, because
containment is measured after decoding and canonicalising. Nothing it can get wrong
reaches outside them.

**Three refusals are decisions rather than omissions.** A file gets no entry at all
(`NSSendFileTypes` is `public.folder` alone): `Navigation` has no variant naming a file,
and opening the containing directory as a project root would be Tervin guessing. More than
one folder is refused rather than chosen between, because a project root is singular and
pasteboard order is not an intent. And a refusal is a line in `TERVIN_LOG` and nothing on
screen — the temptation to relax that is real here, since a Service invocation *is* a
gesture the user made, but a service provider reports a failure by writing to an
out-parameter before it returns, and by then nothing has been decided.

*Exit, met:* `cargo test -p tervin-app -- macos_capabilities` → 22 passed. Three of them
are 18.5b's: the `finder_services` row is now `Partial`, its note has to say the entry is
in the Services submenu and what choosing it does, it has to name the Finder Sync
extension and the signing that would be required for the top-level item the mockup drew,
and a third test fails if the row claims an entry while `Info.plist` declares no
`NSServices` or names a selector this code does not implement. `cargo test -p tervin-app
--test url_scheme` → 21 passed, nine of them 18.5b's, including the folder named `100%`
and the one named `one%2e%2etwo`. `cargo test -p tervin-app --lib` → 177 passed; the two
new ones fill a real `NSPasteboard` with file url items and then with the older
`NSFilenamesPboardType`, and assert the reader gets a path out of both — which is how the
question "which shape does a Service actually arrive in" was answered by measurement
rather than by reading.

**What none of that proves.** No `.app` was built and no menu has been seen: a Service
belongs to a registered application bundle, no binary `cargo test` builds is one, and
nothing in this repository can put an item in a menu. `docs/MANUAL-TEST.md` §9k carries
that half and has not been run. The `url_scheme` row was also corrected while the two were
side by side — it still said "The bundle registers no `tervin://` scheme", which stopped
being true when 18.5a declared `CFBundleURLTypes`.

The rest of 18.5 is untouched and remains a stated absence: no Shortcuts.app actions, no
Spotlight or Quick Look. Following the system appearance landed in 18.1a; native tabs,
Split View and Stage Manager are the `Partial` window row there.

### 18.6 — VoiceOver and Reduce Motion — **landed**
The mockup's last row: *"Full accessibility semantics; motion respects system settings."*
`spec_file.md:356-358` requires accessibility and screen-reader semantics and reduced-
motion support in the baseline.

`screenReaderMode` exists as an appearance setting, which is xterm's accessibility buffer
— necessary and not sufficient. The workspace chrome around it needed roles, labels, focus
order and live regions, and now has them:

- **Landmarks and headings**, which is what the rotor lists: the command bar (`banner`,
  "Command bar"), the surface area (`main`, "Surface"), the notice rail (`log`,
  "Notices"), the status rail (`contentinfo`, "Workspace status"), the Deck and a Thread's
  timeline as named regions, and the Deck's group headings and a Thread's title as
  headings at level 2.
- **Two live regions, and no more.** The waiting count is announced politely from a region
  that is in the document before anything is waiting, because a region that arrives with
  its first sentence is a new node rather than a change. The notice rail is a `log` for the
  same reason and is mounted while empty. Nothing else announces: a Thread emits events
  several times a second and the status rail changes on its own schedule, so a live region
  on either would talk over the workspace. That is stated where it is decided.
- **Every operable control answers to a name**, on all five surfaces, and a name made only
  of a glyph does not count as one. That check found one: Review's Refresh button reads
  `…` while a read is in flight, so it announced as "horizontal ellipsis" and now carries
  a name of its own.
- **The approval sheet keeps the keyboard.** Tab wraps inside it in both directions;
  without that, Tab off the last button lands in the terminal the sheet is covering.
- **`screenReaderMode` has a control at last** — it was in the model, applied to xterm, and
  reachable from nowhere. Settings › Appearance › Accessibility, beside a statement that
  motion follows the system setting and carries no switch of its own.

Reduced motion was already true and is now asserted rather than assumed: `base.css` zeroes
every animation, transition and scroll behaviour under `prefers-reduced-motion: reduce`,
and the bell pulse is declared under `no-preference`.

Deliberately shared with spec 20, which owns the wider accessibility pass — colour
contrast, the overlays, the terminal's own keyboard story. This slice covered the
macOS-specific half: VoiceOver rotor reachability and the system reduced-motion setting.

*Exit, met:* `pnpm exec vitest run accessibility` — 12 tests in
`ui/src/components/accessibility.dom.test.tsx`. **What it does not prove:** jsdom
evaluates a media query only when its text is `all` or `screen`, so no computed style in
that lane is ever under `prefers-reduced-motion`, and `transitionDuration` reads `0s` for
every element whatever the sheet says. The motion claims are made against the shipped
stylesheet's parsed rules and against every sheet the mounted workspace loads, plus an
`Element.animate` guard for motion driven from JavaScript. The painted frame is spec 22's.
And no VoiceOver session was driven: a screen reader announcing the right thing is a hand
test, nothing here substitutes for it, and it has not been done.

The `accessibility` row in Settings › macOS went on saying the chrome had had no
roles-and-labels pass for a while after this landed, two sections away from an Appearance
field saying it carries roles and names — one Settings window telling a screen-reader user
both. It now says what shipped and what is still not claimed, and
`the_accessibility_row_and_the_appearance_tab_describe_one_build` fails if the two halves
part company again.

## Note on the mockup

The mockup's mode cycle is `['plan','ask','auto','bypass']`. **`bypass` is deliberately
absent from the product** — `README.md` and `CONTRIBUTING.md` both record that a one-click
way to disable every check cannot be reconciled with telling users their actions are
reviewable. The code is right and the mockup is stale. Do not build it.

## Verification

```sh
cargo test --workspace
pnpm exec vitest run
```

Manual: type a `sudo` password and confirm nothing lands in scrollback or a Block.
Background the app, trigger a permission request, and answer it from the banner.
