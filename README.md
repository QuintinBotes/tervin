<div align="center">

<img src="assets/tervin-mark-dark.svg" alt="Tervin" width="72">

# Tervin

**The agent-native terminal workspace.**

A terminal that treats coding agents as first-class inhabitants, and never lies to
you about what they are doing.

</div>

---

<a id="status"></a>

> ## ⚠️ In development
>
> **v1.0.2 is released.** Every route that installs rather than builds hands you v1.0.2 —
> the tag exists, the release carries a checksum manifest, and the Homebrew cask and
> formula were rewritten by the release workflow from that build's own checksums. It
> carries the one defect `CHANGELOG.md`'s 1.0.2 section lists — a profile's `$HOME`
> reaching the agent unexpanded.
>
> **This document describes a tree that is ahead of every one of those routes.** As of
> 2026-08-28 the branch is a hundred commits past the tag, and `CHANGELOG.md` lists what
> they changed in the section above its `## 1.0.2` heading. The three-week gap this notice
> tracked before v1.0.0 — where every route handed you v0.1.0 while the documentation
> described a tree nobody could download — closed at v1.0.0 and has opened again, narrower
> and the same shape. The violet chrome, Settings' five pages, the file panel a click
> opens, the control socket's five reading verbs and the Linux packaging are all described
> below and **none of them is in v1.0.2**. Take **Building it yourself** for what this
> document describes; take an install route for something with a checksum on it.
>
> **The formula route was run end to end against v1.0.2 on 2026-08-27** — `brew install
> --formula tervin` from the tap, compiling the tag in 4 minutes 15 seconds, landing
> `/opt/homebrew/bin/tervin`, and answering `tervin daemon status` through it. That is the
> only route observed against this release, and the row in the table below says what else
> the run watched. **The `curl` route was run end to end** against the v0.1.0 release: it
> fetched the tarball, matched the checksum the release publishes, and extracted the
> bundle — an observation against v0.1.0's artefacts that has not been re-run since, though
> the mechanism has not changed. The cask has never been run as a route at all. The tap was
> added from GitHub on 2026-08-24 and Homebrew 6 refused both until `brew trust`, which is
> the behaviour documented below; the 2026-08-27 run inherited that trust rather than
> re-observing the refusal.
>
> **`npx tervin` resolves now, and what it fetches is v1.0.0 — two releases behind every
> other route.** The hand publish this notice used to be waiting on happened on 2026-08-24:
> `tervin@1.0.0` is on npmjs.com under the maintainer `quintinbotes`, it is the only
> version there, and the registry reports no provenance attestation for it, which is what a
> publish from somebody's terminal rather than from a workflow looks like. What it holds is
> the *older* npm channel — the launcher that downloads a release tarball and checks it
> against a checksum baked into the package — so it hands over the window and not just the
> command line, and its `manifest.json` points at `Tervin-1.0.0-macos-universal.tar.gz`
> with the digest that release's own `SHA256SUMS.txt` publishes. **Nobody has run it end to
> end**; that is a reading of the published package, not an installation. The three thin
> per-platform packages this tree builds are a different channel and are *not* on the
> registry — `tervin-darwin-arm64` and `tervin-darwin-x64` both 404 — so the route table's
> "the command line and not the window" describes what a publish from this tree would hand
> you rather than what `npx tervin` hands you today. `curl` or Homebrew is still the
> current build.
>
> **Nothing here has been used in anger.** The test suite is substantial and the awkward
> paths are covered deliberately, but a test suite is not a user. Expect to find things
> that are wrong in ways no test anticipated.
>
> **Local data formats are not stable.** Blocks, Threads, prompt history and saved
> sessions live in a SQLite database that gains columns as features land. Migrations are
> written and tested, but the schema is a moving target and the 1.0.2 on the tag is not a
> promise about it: do not treat that database as an archive of anything you cannot lose.
>
> **macOS only, in practice.** The code is written for Unix generally and the PTY layer has
> no macOS-specific assumptions, but macOS is the only platform anything has been run on.
> "Should work on Linux" is not a claim, it is a guess.
> Linux is deferred rather than merely unexercised: it was removed from the road to 1.0
> on 2026-08-16 by decision. What has landed since is only the part that can be done
> honestly without a machine — the tree compiles and its platform-independent suite passes
> there in CI, the three seams a port has to fill are traits, and `packaging/linux/` builds
> a `.deb`, an `.rpm` and an AppImage. **None of that is a claim that Tervin runs on
> Linux.** Nobody has opened a window, installed one of those packages or driven a pane
> there, nothing is published, and `Platform::exercised` is still false.
>
> What *is* true is the documentation. Where Tervin cannot do something (gate Codex,
> guarantee a permission stop, produce an exit code no runtime reported) it says so, and
> that is the part this project takes most seriously.

---

## What it is

Tervin is a desktop terminal for the way people actually work now: a shell in one
pane, an agent in another, and a real need to know which of them just changed your
files.

It is a **real terminal first**. `vim`, `less`, `tmux`, `ssh`, oh-my-zsh,
powerlevel10k, Sixel images, bracketed paste, mouse reporting: all of it works,
because a terminal that is 95% correct is a widget that looks like a terminal. There
are tests that drive real `vim` and real `less` through a real PTY to prove it.

On top of that it adds three things a normal terminal cannot:

**Blocks.** Every command becomes a unit with its command, output, exit code,
duration, diagnostics, and test results: searchable months later.

**Threads.** Every agent, whichever vendor, normalises into one provider-neutral
event stream: plan, files read, files changed, commands run, tests, cost. Adding a
new agent never touches a view.

**Tervin Rules.** Risk classification and, where the runtime allows it, a real
pre-execution gate. Approving `rm -rf build` never approves `rm -rf /`.

## The one promise

> **Tervin never claims a capability it does not have.**

This is the constraint that shapes the whole codebase, and it cuts against making
demos look good.

- A risk assessment carries `enforceable: bool`. When Tervin can *see* an action but
  not *stop* it, the UI says "observed", not "approved".
- `native_permission_bridge` stays `Partial` until a gate has genuinely fired.
  Installing a hook is not evidence it works: Claude Code silently ignores settings
  files that fail validation, so a broken gate looks exactly like no gate.
- An event the adapter cannot classify becomes `runtime.unclassified` and keeps its
  raw payload. Dropping it would make the timeline quietly incomplete; guessing would
  make it quietly wrong.
- `bypassPermissions` is deliberately absent from the offered modes. A one-click way
  to disable every check cannot be reconciled with telling you your actions are
  reviewable.
- Nothing leaves your machine that you did not attach. There is no code path that
  ships scrollback, files, or environment to a provider: the privacy promise is
  enforced by there being no other way in. Every outbound call in the Rust crates is
  enumerated with what it reaches and what it carries, a test fails when an unlisted
  one appears, and a turn's body is asserted byte for byte against a real endpoint —
  see [SECURITY.md](SECURITY.md#data-handling). The update check is the one call in
  that enumeration whose destination Tervin chose rather than you, and it ships off:
  nothing asks GitHub's releases API until you turn the check on in Settings → About,
  a test counts connections to prove the off state opens none, and nothing is ever
  downloaded for you either way.

## Agents

| Runtime | How | Real permission gate? |
| --- | --- | --- |
| **Claude Code** | `stream-json` on stdio, plus a `PreToolUse` hook | **Yes**, verified against the real CLI |
| **Any ACP agent**, Gemini CLI, GitHub Copilot CLI, Claude Code via bridge, and 25+ others | Agent Client Protocol over stdio | **Yes**, the agent blocks waiting for the answer |
| **A local model endpoint** — anything speaking the OpenAI dialect, on an address you control | OpenAI-compatible HTTP. Tervin probes a set of loopback addresses at startup and names each row after whatever answered on it, not after the port | N/A: answers, cannot act |
| **Codex, Aider, OpenCode, Cursor Agent** | Managed pane, full terminal fidelity | No, and it says so |

Anything that speaks ACP or the OpenAI dialect can be added from Settings without a
release. That is the point of integrating with protocols rather than vendors.

### The two gates are not equally strong, and Tervin says which is which

Under **ACP**, the agent sends `session/request_permission` and *waits*. Deny actually
denies.

Under **Claude Code's hooks**, Tervin registers a `PreToolUse` hook and answers over a
Unix socket. A refusal blocks the tool before it runs, but any exit code other than 2
is non-blocking, so if Tervin becomes unreachable the action proceeds. The gate fails
open, the session's permission text says so, and the hook prints
`This tool call was NOT checked against Tervin Rules` rather than failing silently.

Tervin also **never answers `allow`** through a hook: only `deny` or `defer`. `allow`
would skip the runtime's *own* checks, and a safety feature that quietly disables
another safety feature is not one.

## First run reads, and asks before it writes

The first launch on a new profile opens one dialog over a terminal that is already
running: four rows — the shell hook, the project, the agents on this machine, and what of
your setup to bring across — with `n of 4 done` counted off them. They are rows rather
than steps because none of them blocks another. Escape leaves at any row and lands in
that terminal; Settings → Appearance and the command palette run it again.

What it reports is what it observed. A source that is not on the machine is absent from
the screen rather than shown as zero, no number on it is anything but the length of a list
beside it, and a terminal whose colour file Tervin will not read is listed **with the
reason** rather than left out. Only four things can actually be carried across — an agent
install, the terminal font, a terminal's sixteen ANSI colours, a folder to remember — and
everything else it found is an observation with a sentence saying why it has no box. Two
Claude installs stay two accounts, each pinned to its own configuration directory.

Nothing is applied until you press *Apply and continue*, unticking a row declines it, and
the summary afterwards names the file every accepted item was written to, failures beside
successes.

**Guided, Standard and Expert** decide how much is explained and nothing else. In Guided a
Block carries one plain-English sentence under the command where Tervin's own classifier
has one to give — and none where it does not, which is most commands. No level removes a
safety confirmation, and there is no fourth level that does: `bypassPermissions` under
another name is still `bypassPermissions`.

## Seven surfaces, on ⌘1 to ⌘8

Terminal, Agents, Ledger, Review, Plan, Debug and History. Tasks is out of the dock
for now, and its chord is unbound rather than renumbered, so the two below it do not
move twice. The top bar, the command
palette and the three layout modes read one list rather than three, so a surface cannot be
in the navigation and missing from a search.

The order is not alphabetical and not historical: the two surfaces whose questions have a
clock on them come first. Agents is where an agent is waiting on you — an ACP agent waits
as long as you take, and a Claude Code hook waits about three and a half seconds — and the
badge beside it counts *decisions* rather than running agents, because a badge lit by
ordinary activity is one you stop reading.

The Ledger is the newest and the narrowest: every command and every refusal, in the order
it happened, each row sealed against the row before it. A row is written when its outcome
is known and never changed afterwards, which is what lets the seal mean anything — and it
is *tamper-evident, not signed*. Anything that can write the database can also recompute
the chain, so an intact result says the file has not been edited by something that did not
know how. That is the realistic threat to a local file, and it is not a signature.

The window has five zones and no sixth: the top command bar, the surface area, the
terminal canvas, the context inspector and the status rail. There is no activity rail —
a rail plus a terminal plus an inspector is three columns, and on a laptop the one that
loses is the terminal. ⌘B opens the inspector as a column beside whichever surface you are
on, never permanent and never a chat window, and never at the cost of taking the terminal
under 80 columns: in a window too narrow for both, it says so and returns when the window
is wide enough again.

⇧⌘E opens a file explorer beside the panes. It is a column inside the terminal canvas
rather than a sixth zone, which is why the count above is still five — the same reason a
rail is refused, applied to something that earns its width by being closable. The tree is
lazy: a directory is read when you expand it and not before, because a tree that walks a
repository eagerly spends its first seconds inside `node_modules` drawing nothing.
Collapsing takes a subtree off screen, reopening replays what was already read, and
Refresh is what drops the cache — there is no file watching and no auto-reveal, both of
which make the tree move while you are reading it.

What git ignores is offered rather than hidden: an **Ignored** button beside **Dotfiles**
draws those rows in the muted ink, and the choice persists. The verdict is git's own
matcher asked about each child by name, rooted at the repository, which is what makes
`target/` exclude `target/debug` the way git does rather than the way a pattern read by
something else would. Anything the matcher cannot read is answered "not ignored" instead
of guessed at. Clicking a file opens it in a panel — rendered if it is markdown, its own
text otherwise, editable where Tervin can write it. **Copy path** beside the name puts the
path on the clipboard — raw rather than shell-quoted, because a clipboard handing back
`'my notes.txt'` with the quotes on surprises anyone pasting somewhere that is not a shell
— and it is the only route left to a file the panel refuses, over the size cap or not
UTF-8. It writes to no pane at all, so the picker rule does not arise on this row. The tree
is drawn on the
terminal and on Agents, from one component, so a diff and the file it changed are readable
without leaving the agent.

What each zone shows is derived rather than written down when something is inserted. One
function answers what a Thread is doing and whether Tervin can actually stop it, so the
Deck, the Plan surface, the Thread header and the status rail cannot disagree about the
same Thread. The cost in the status rail comes from the runtime's own snapshots rather
than from a capability flag, because a capability is a promise and a snapshot is the
thing itself.

**Debug** is a log feed over what the app already receives, across thread, adapter and PTY
sources, with a diagnostics dock under it that groups a Block's parsed problems. It is a
2,000-line ring in memory and says so: the events themselves are on disk. A path in a
diagnostic becomes something you can open only where the parser saw that file on disk,
because a route that does not resolve is not the same fact as one that does.

**Tasks** is the project's runnable sequences over the session's background work, showing
the command lines the host planned rather than a reassembly of them. Where a project's
`.tervin/` has not been enabled, or has changed since you enabled it, Run is *absent*
rather than greyed out: a disabled control would be offering something consent was never
given for.

## Tabs and panes, and a shell that survives the move

⌥⌘T moves the focused pane into a tab of its own and the pane keeps running: same
terminal, same scrollback, same process. ⇧⌘T duplicates the pane you are in, with its
program, its directory and its environment rather than a login shell wearing its label.
Detaching a pane to a separate *window* is refused, and the reason is in the capability
file rather than in a control that does nothing.

A tab takes its title from OSC 0/2, de-duplicated because zsh rewrites the title before
every prompt; double-click renames and pins it, and clearing the name unpins it. ⌥⌘←
and ⌥⌘→ reorder, as does dragging, on all four strip positions — the chords carry ⌥
because ⌘ with a bare arrow is line-start and line-end in every readline shell. A bell
marks the pane and its tab as a 180ms inset hairline that does not reflow the grid, and
the sound is off by default, because a shell rings on every ambiguous completion.

⇧⌘W closes a tab, and its confirmation says only what was observed. Tervin has no process
table, so the question it can answer is whether the pane would have *seen* a command
start: observed, not observed with the pane's own reason, or no shell integration at all.
With nothing to report there is no dialog, because a confirmation that always appears is
one people learn to dismiss unread.

**An OSC 52 clipboard read is refused out loud**, rather than looking like a sequence
Tervin did not understand while the program waits for a reply nobody mentioned. There is
deliberately no field anywhere that could become one. A clipboard *write* asks, per pane
and per host, and "always allow" is per host rather than global.

## Scrollback you can move a cursor over, and input you can send to every pane

⇧⌘Space puts a vi cursor over the scrollback: `h j k l`, `0 ^ $`, `w b`, `gg G`, `v V`,
`y`, `/ n N`, Escape. A strip names the mode, the line, the selection and the keys. It
ends by itself the moment the pane stops holding the keyboard, and anything carrying a
modifier still reaches the shell.

⌥⌘B fans your typing out to every pane in the tab, with a strip on each member and a count
that shrinks when a shell exits. Switching it on states the part the interface cannot
show: the keystrokes leave the pane, **nothing gates them**, and a paste confirmed once in
the focused pane is sent to every member.

⇧⌘H is paste history — a ring of what crossed Tervin at a paste, a copy and the context
menu. It is **narrower than a clipboard manager** and says so where you would look for
one: macOS keeps no clipboard history for an application to read, and Tervin does not
poll the pasteboard to fake one. It is cleared on quit, by a module with no way to write
to disk at all.

⇧⌘U opens a curated, size-budgeted table of codepoints and inserts one at the cursor —
deliberately not the system character viewer's own chord, because taking that would put
Tervin in front of a control the OS already offers. It writes through the same door every
picker writes through, and appends no return.

**A program that states its own progress has that number shown, as a number.** OSC 9;4 is
parsed in the scanner the way everything else there is, non-destructively, and a stated
percentage reaches the Block's row and the tab as `42%`, with the program named beside it
as whose count it is. It is never drawn as a filled track: a bar is Tervin's claim at
Tervin's geometry, and this figure is somebody else's. A percentage outside 0 to 100 is
refused rather than clamped into looking valid, the error and paused states carry the
number only when the program gave one, and the indeterminate state carries no field a bar
could be drawn from at all.

A note can be attached to a Block, and to a range of its output. A Block's output is
written once and never rewritten, so "lines 2 to 4" still means the same text next month.
The same anchor does not exist for live scrollback, and storing a row index there anyway
is refused in writing rather than shipped as the version that is quietly wrong.

## Every binding is editable, and ⌘/ prints the ones that work

Settings has a Keyboard section grouped by scope, with a Record button on every action.
Only your overrides are stored, so a row you never touched follows a default that changes.
A conflict names its rival — "⌘J is Jump to a directory" — and taking the chord unbinds
the loser in one write.

A bare or shift-only chord is refused in terminal scope and told why; a Control chord is
allowed and warned about, naming the nine readline and tty keys it takes. Telling someone
what they are taking is the constraint, not stopping them.

⌘/ is the reference sheet, built from the keymap in force rather than from a list beside
it — as is the optional hint bar, and every chord the interface draws anywhere. **A table
of chords is not a table of features**: every action records whether anything answers its
keystroke, and where nothing does, the sheet prints the reason instead of dropping the
row.

A binding's keys can be **two chords rather than one** — a prefix and then a second key —
and a half-typed sequence shows its pending prefix on the status rail. The prefix has to
be a chord nothing is already bound to on its own: a lone chord answers before a sequence
starting with the same chord can begin, so one of the two would never fire, and Settings
refuses the recording by name rather than storing a binding that cannot happen. Two is the
ceiling rather than an arbitrary start: the pending prefix is one visible unit of state,
and every further chord would be another position in a state machine with nothing on
screen saying where it stands. A binding you author can also **carry an argument**, from a
small catalog of actions that take one: *Go to tab 3* exists because somebody made it, and
two of them are two rows.

`Send text to the pane` is the one that emits bytes, and its escapes are enumerated rather
than parsed loosely: literal characters plus `\\`, `\r`, `\n`, `\t`, `\xHH` (00–7F) and
`\uXXXX`, and anything else is refused in a sentence naming the whole list. A literal
control character or an edge space is refused too, because the binding is listed under a
label quoting its argument, and a byte with no visible spelling there would make the row
show less than what fires. **Nothing on that path appends a carriage return**: a binding
that submits a line is one whose author typed the `\r` themselves.

A binding you author can also be marked to **fall through to the program** when the action
reports that nothing happened — so a bound keystroke can still visibly reach whatever is
running in the pane. It is off by default and offered only for the handful of actions whose
dispatch can tell "done" from "consumed with nothing to do", because on any other action it
would be a control that changes nothing. `runAction` still returns a bool and only a handled
action calls `preventDefault`, which is what keeps `vim` and `emacs` usable.

## Themes, terminal profiles, and a hotkey the OS answered

Two chromes ship, Paper and Graphite, and the window follows the system light/dark setting
if you let it — the native title bar and menus follow the OS either way. Inactive panes
can dim, capped at half, because the layer covers the bell's hairline.

The theme editor carries a contrast report derived from the stylesheet rather than
hand-copied, split into three groups with different thresholds: one AA threshold flags
every terminal palette ever published, and a warning that is always on is not a warning.
It never disables Save. Importing narrows by shape, so pointing it at an SSH key gets an
error naming the file and never its contents.

**A `.terminal` file imports, and a palette can come from an image.** Import from a file
takes Tervin's own JSON export and a profile exported from Terminal.app through the same
button, told apart by extension. The `.terminal` reader decodes the real archived colours
and answers the colour-space question from the data rather than assuming: explicit sRGB
imports exactly, device RGB — which is what every stock profile on this machine actually
stores — reads as sRGB with a note saying so, and generic RGB, catalog colours and
translucent colours are each refused by name rather than quietly misread. *Generate from
an image…* quantizes a picture by hue role and then raises lightness until every slot a
program can pick clears the contrast bar on both chromes' wells; the well itself stays
chrome-owned, untouched by the generator.

**Scrollback is a Settings row, and both of its bounds are reasoned.** A floor of 1,000
rows, because one verbose command already prints hundreds and a buffer smaller than that
has discarded the start of the output somebody scrolled up to read. A ceiling of 100,000,
because xterm keeps three 32-bit words per cell, so a pane filling that ceiling holds on
the order of ninety megabytes — per pane, and Find in terminal walks all of it.

A terminal profile leaves `program` absent for a login shell rather than freezing today's
`$SHELL`, and arguments named against no program are refused when you save. A launch
configuration can type a command at the pane's first prompt — and reports that it did
*not*, rather than typing blind, when no prompt arrives.

A global hotkey can be registered, and Settings says **"registered with the system"**
rather than "working". The OS accepting a chord is not proof a keystroke arrives, and
nothing on either side of that boundary can observe it.

Window opacity and background blur are **refused** rather than missing: both are one
compile-time switch away on macOS, and the Settings row renders no control instead of a
disabled one.

## Blocks over SSH and inside nested shells

`ssh build-server` used to end Blocks with no error and no empty state — the surface that
is the reason to use Tervin quietly became a scrollback pane. Now the pane says when it
has stopped forming Blocks and why. The decision is made about the command line the shell
reported, never about an absence of bytes, and it is withdrawn by evidence: a prompt mark
from the far side, or a Block that actually forms.

The hook can be installed on the other side, shown in full before a byte is sent and typed
into the connection you are already sitting at — no second connection, no ControlMaster,
no cached credential. It reaches `docker exec` too. Which second shells lose the hook was
*measured* rather than reasoned about, and each is recorded as inherited, lost with a
note, or unobserved with a note. History can be narrowed to one machine once there are
two, and a Block row carries its host when it is not local.

`ssh -t -o SendEnv=LC_TERVIN` is the single thing that crosses to a remote host, and it is
the whole exception to "nothing you did not attach is ever sent": `TERM_PROGRAM` does not
survive an `ssh` hop, so a hook installed there would return on its first line for ever.
`docker exec`, `kubectl exec` and a hand-typed `ssh` are given nothing.

A host's `LocalForward`, `RemoteForward` and `DynamicForward` lines are listed under its
stanza in Connections, in the config's own keywords, with one Start/Stop per stanza — per
stanza and not per line, because `ssh -N` offers no per-line selectivity for a control to
claim. Behind the switch is a real child process whose status is read rather than assumed.
File transfer stays **`Partial`**, and the note is the whole answer: Tervin launches your
own `ssh` and does not transfer files, so `sftp` or `scp`, which obey the same config, are
what to use. No transfer path was built without a fixture that could prove one.

**The join is proven on loopback, and no further.** The suite stands up a real `sshd` on a
probed port, with throwaway keys and config in a temporary directory and the daemon killed
when the fixture drops, then drives the exact `ssh` argument list Tervin builds through a
real PTY into a login zsh carrying the real hook — and watches two Blocks close over that
connection with their real exit codes and the far side's own name on them. A machine
without `sshd` skips rather than going red. What that does not reach is a genuinely foreign
host — its own sshd build, its own login chain, real latency — or a container. Neither has
been driven, and that is stated rather than left to be discovered.

## `cd` knows where you have been

⌘J opens a picker over every directory a pane has sat in, ranked by how often you go there
and how recently, then by what you typed. It fills in `cd` and leaves the newline to you.

Not bound to Tab: zsh and fish completion is better than anything Tervin would write for
arbitrary commands, and taking Tab would replace something good with something worse.

## ⌘E asks your own shell what completes

Tervin ships no completion specs and knows nothing about your private tools. Your shell
already does, so ⌘E asks it, in the pane's own directory: zsh's compsys driven on a pty,
because compsys only exists inside a widget context and there is no other way to reach it;
fish's `complete --do-complete=`, which answers as a plain subprocess; and bash's own
completion entry point, where something has registered one.

The answer carries a support level rather than being a bare list, so "your shell had
nothing for this" cannot be drawn as an ordinary empty result. `Supported` is written only
where a completion actually ran — never because a shell was found or a file existed. On
stock macOS, bash answers `git checkout ` as `Partial` with the reason. A shell Tervin
cannot drive is named once in Settings rather than as a message per keystroke, and the
same row says that path and command-history completion are unaffected.

Tab is untouched here too, and accepting a candidate types the missing characters without
running anything.

`--help` parsing exists and is off, and the off state is what is tested. Turned on, it runs
only after the shell has offered nothing, only for a flag, and only as `<program> --help` —
never `-h`, which is `--human-readable` on `df`, `du` and `ls`. What it returns names the
binary it started, so a program's own account of itself is never presented as something
your completion system knew.

## One query across everything, and no ranking between the parts

⇧⌘F is universal search: Blocks, prompt history, files, commits and the live panes, all
asked the same question at once. A source that cannot answer says so by name rather than
returning zero rows that read as "nothing matched" — outside a repository, commits say
that is why, and sessions are permanently unavailable because there is no table behind
them.

The groups are drawn in a fixed order and never ranked against each other. A full-text
rank, a fuzzy score and a commit date are not comparable numbers, and merging them into one
list would be inventing an order and presenting it as a result. A pane's scrollback is
searched in the renderer, because a pane's buffer lives inside xterm and never crosses IPC.

⌘R is the narrower one: every command you have run, across every pane and project, each
row saying whether it failed the last time you ran it. Both fill the line in and leave the
newline to you.

## Triggers watch a pane's output

A trigger is a regular expression over every line a pane produces, plus what to do about a
match. Matching happens after Tervin's own markers are stripped and never inside the
alternate screen, so a pattern cannot see Tervin's sequences or fire while you are in
`vim`.

Watching a pane is not free, and the measured cost is the first trigger rather than the
fiftieth: plain build output that matches nothing runs at 655 MiB/s with none and
218 MiB/s with fifty, and going from ten to fifty is 7% of that. Fifty patterns are one
pass over the line rather than fifty, which is why the set can grow cheaply once it
exists. The corpora and the benchmark commands are in `crates/*/benches`.

**notify** puts one line in the rail. **capture** annotates the Block the match happened
in, findable afterwards by the trigger's name. **run** dispatches its command through
Tervin Rules like any other command, with the trigger itself as the actor so a denial is
attributed to it rather than to you, and it waits for the matched Block to close — a match
lands mid-command, and Tervin knows nothing about the foreground process beyond what the
shell's hook reports. **start a Thread** attaches the finished Block's output, cut at
64 KiB and said so in the prompt, and gets a worktree of its own.

`highlight` is accepted, stored, and performed nowhere: it is marked *(not performed)*
everywhere the action is shown. Decorating a live pane means owning a marker's position
through reflow and the alternate screen, and the action stays in the vocabulary so a
project file naming it is read rather than silently dropped. When a trigger last fired is
held in memory only and does not survive a restart.

## A project's own `.tervin/`

Workflows, notebooks, saved commands, pane layouts and triggers can be committed to the
repository, so "everyone working on this repo should have these" needs no account, no
server and no seat. They arrive with `git clone`, and they are reviewed in the same pull
request as the code they describe.

Which is also the problem: they arrive from whoever wrote them, and every file in one is a
command line. So opening a project lists what is there and runs none of it. The code that
reads `.tervin/` takes a path, reads bytes and returns values — it starts no process, opens
no pipe and alters no file, which is a property a reviewer can check by reading it rather
than a promise. Consent is then recorded against a digest of the bytes you were shown, so a
`git pull` that rewrote a workflow reads as stale rather than as approved.

Every command line is shown unrendered, holes and all, before anything runs; a row reading
"2 steps" would be asking you to approve a number. Each step goes through Tervin Rules, and
a run stops at the first step that does not succeed. A notebook's output is never written
back into the file: `.tervin/` is committed, and output carries tokens, hostnames and home
directories, so a run leaves a reference that resolves through the Blocks store instead.
`commands.toml` and `layouts/*.json` are listed and adopted by nothing, and each panel says
so on the row rather than leaving you to work it out.

## zellij sessions, and a `layout.kdl` you already committed

Tervin lists your zellij sessions and attaches to one in a pane, running your own zellij
binary — your config and your keybindings, as they already are. In a pane opened that way,
⌘K offers the four actions zellij's CLI can carry to it: **New tab**, **New pane**,
**Rename tab**, and a **Go to tab** row per tab the session reports. Each is one `zellij
action` against that session and nothing else — the line is rendered by the host from the
argv it will run, put to Tervin Rules on the way, and never composed from what the pane is
showing. The rows come from the pane's own launch details, so a session you attached to by
typing `zellij attach` yourself does not have them; open it from Connections instead.

A `zellij action` classifies as low risk and no shipped rule names zellij, so that gate
usually says yes, and an allowed row is not written to the audit — Tervin records an
unattended actor's commands, not a button you pressed. What the gate is there for is that
the line judged is the line run, and that every refusal it can return sends nothing at
all. One case does raise the approval sheet: a tab name is part of the line, so renaming a
tab to something like `git push --force` is held under the shipped rule of that name, and
the rename box says so before you type.

Where this ends is zellij's bound rather than Tervin's, and the note in Connections names
whose it is: zellij has no control-mode equivalent — no machine-readable protocol that
streams pane output and layout events the way `tmux -C` does — so a zellij session's tabs
cannot become Tervin tabs until zellij ships one. All of the above was exercised against
zellij 0.44.3, and the note says that too.

A `layout.kdl` is a different thing again, and it needs no zellij installed at all.
Connections → Launch configurations → **Import a zellij layout…** reads the file and
opens its tabs and splits as Tervin's own panes, in the directories the layout names,
with a command it carries typed at that pane's prompt and never submitted. Tervin reads
the file; nothing runs it and no session starts. What the layout asks for that Tervin has
nowhere to put — a plugin pane, a floating pane, a stack — comes back as a sentence
naming it rather than as a pane that quietly did not appear, and a file that is not a
layout is refused in one sentence ending "Nothing was imported."

## Attaching to a `tmux -CC` session

Where zellij has no control-mode protocol, tmux does, and Tervin speaks it. Connections
attaches to a session in control mode: its windows become tabs and its panes become splits,
typing reaches the session, output streams back, and detaching leaves everything running
for the next attach.
A window rename follows tmux unless you have pinned the tab's title.

This is stage one, the capability is **`Partial`**, and it says which half in its own words
rather than in a summary of them: *"Not yet: creating or moving tmux windows from Tervin,
Block capture in control-mode panes, exact split geometry, zellij, and flow control beyond
pipe backpressure."* Control-mode panes are left out of session-restore snapshots for that
reason, with the reason recorded. When control mode ends — `%exit`, or the pipe closing —
the panes are told that and nothing more: no process end was observed, so none is claimed,
which is the same distinction `pane://supervisor-lost` exists for. All of it was driven
against the tmux this machine actually runs.

## It reopens where you left off

Tabs, splits, each pane's directory and its recent output come back on launch. The
processes do not: they exited with the app, so each pane starts a fresh shell below its
old output, under a line saying exactly that. A restored screen that looked live would be
worse than no restore at all.

Unless you run `tervin daemon start`, which puts the pseudo-terminals in a process that
outlives the window. Then a pane whose session that daemon still holds comes back
*running*, under a line saying the session above it is live, and a pane it cannot hand
back carries the old line. Each pane says which of the two it is, because a restore where
some came back and some did not is not one claim about all of them. Tervin never starts
the daemon for you, and Settings → Appearance → Shell integration says which is in force.

`tervin` there is the binary inside the bundle, and **only the Homebrew formula route puts
it on your `PATH`** — Installing below gives that route, tap first. Every other one leaves
the command at `Tervin.app/Contents/MacOS/tervin`; the route table answers this per route,
and the `curl` installer prints the path it just used.

**v1.0.0 is the first release whose binary has this subcommand in it.** The daemon did not
exist when v0.1.0 was built, so for the whole of that release every installed route handed
you a binary that opened the workspace when given `daemon start` rather than saying it did
not know the word. That is what this release changed, and the paragraph above now describes
what arrives rather than only what a checkout builds.

Saved output is only returned to a pane running the same program, so a local shell's
history can never reappear inside an SSH session. It ages out on the same retention window
as agent history and is deleted as soon as you switch the setting off.

## Agents you start yourself

Open a pane, type `claude`, and it becomes a Thread: titled after your prompt, with
the replies, tool calls and file changes recorded, and searchable afterwards. Tervin
reads the escape sequence Claude Code already emits and the transcript it already
writes, so there is nothing to install and nothing to configure.

Such a session is read-only: Tervin cannot send a prompt or answer a permission
request for a process it did not spawn, and says so rather than showing a composer
that does nothing. Launch from the Agents surface if you want Tervin Rules to gate it.

## Threads run in parallel, each in its own worktree

Several Threads can run at once, on different runtimes. Each gets its own git worktree by
default, on a `tervin/` branch, and the two consequences of that are on screen in the
Thread header and in the Deck rather than learned by watching an agent read a stale file:
it is checked out at HEAD, so it does not see your uncommitted work, and sharing the
project directory instead is a per-Thread choice you make deliberately.

**Which project that is follows the focused pane.** The root is the git toplevel
containing the focused pane's directory, so `cd` into another repository moves it and `cd
src/` inside one does not — every surface reads that same answer, and the composer names
the absolute directory a prompt is about to go to before you press Send. A Thread already
running keeps the directory it started in, and if the root moves under one, Tervin says so
and names both. This is a correction rather than a feature: the tag, the explorer and a
Thread's launch directory used to read a root resolved once at startup, while the pane
footer read the truth, and an agent edited a repository nothing on screen said was open.

Stopping a Thread cleans up only what is safe to lose. A clean worktree is removed and its
branch deleted; a dirty one is kept whole and names the path, the uncommitted count and
git's own refusal; clean but unmerged keeps its commits.

How many turns can be in flight is the runtime's answer rather than Tervin's, and each
gives its own: an ACP agent refuses while a turn is active, Claude Code has one
conversation per stdin, `codex exec` takes one turn at a time. A prompt sent into a busy
session is held in order with that runtime's own reason and a Hold or Cancel, and released
when the turn ends — never silently dropped.

## One input box, and you hold the switch

The Thread composer addresses two destinations and never guesses between them. An **Agent |
Terminal** control sits beside the other composer controls, the placeholder and the send
button's own label both restate the route in force, and ⌘I flips it — read by the composer
itself, so the keystroke works exactly where the change can be seen and nowhere else. The
route rests at Agent every time the composer is built, and is deliberately not persisted: a
remembered route is a claim about intent you stated some other day, and the failure it
invites is muscle-memory ⌘↵ against a destination chosen last week.

Routed at the Agent, nothing changes. Routed at the Terminal, the text fills the focused
pane's prompt through the single door every picker writes through, with nothing appended —
the Return is yours, pressed at a prompt where the line can be read, which is the safeguard
the picker rule is made of. Several lines are refused whole rather than trimmed to fit,
because a newline written to a pane runs the line before it, and a pane the window cannot
reach is a stated refusal rather than a fill that silently went nowhere.

**Nothing routes itself.** Tervin does not read intent from your text, and the absence of
that detection is the decision rather than a gap in it: prose promoted into a prompt would
inherit consent nobody gave, and a command guessed into an agent's turn is the rule about
sending what you did not attach, broken by a heuristic. If a classifier ever ships here it
may at most show a hint, never move the route and never submit — and it arrives with its
measured error rate written beside it, or it does not arrive.
[UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md) is that argument, written down before the box
was built.

## Context handoff

Because every Thread is the same event stream, work can move between agents. A
**Context Bundle** turns a Thread into a briefing another agent can read: the task,
the plan, files touched, commands and their exit codes, tests, open problems, and
what was refused.

It leaves out reasoning traces (another model reads a predecessor's thinking as
established fact), full command output, and anything not in the event stream, and it
*says* what it left out, so nothing is assumed.

## macOS integration

An approval can be answered from a Notification Center banner, and that answer runs the
same decision path the sheet does: one Rules call, one audit row. A banner for something
Tervin only *observed* carries the line the sheet does not need — Tervin could not have
stopped this, and your answer does not undo it. The menu bar deck lists the Threads waiting
on you, and its Stop reaches only Threads Tervin holds a session for, never one you started
by hand in a pane. The Dock badge carries the same number as the waiting chip; there is no
progress bar, because nothing reports a completion fraction to draw one from.

**Touch ID sits in front of High and Critical approvals, and is off until you turn it on.**
A biometric prompt nobody asked for arrives at the worst moment. The check runs
before the request leaves the pending set, so every surface that can answer an approval
inherits it, and a prompt that is cancelled or unavailable resolves nothing, writes no
audit row, and leaves the request where it was. No automated test has seen the prompt
appear — a fingerprint needs a finger — so what is asserted is the gate around it.

**`tervin://` navigates and never runs.** It has two verbs and both are nouns: `project`
names a directory, `thread` names a conversation already on record, and opening a Thread
does not resume it. No variant carries a command, a program, or bytes for a pane, so a
parser bug has nothing to execute; another verb, a query, a fragment, a `..` and a control
character are each refused by name, as is a directory outside the open project and your
home directory. Links work from the built application only — a development build registers
nothing with LaunchServices — and no test in the suite has opened one.

## Driving Tervin from outside, through the same gate

**`tervin ctl` is a socket beside the daemon's, and it is off until you turn it on.** Nine
verbs, one JSON object per line, split by whether they can change anything. Four act: list
the panes, read a Block, send text to a prompt, open a tab. Five answer and never act —
`list-threads`, `read-thread`, `read-plan`, `list-runs` and `disclosure` — and they serve
structured state rather than contents, with no scrollback, no file bytes and no
environment. Settings → Bridge draws its checkbox from the running status alone and prints
the socket path only while something is listening. The socket directory is `0700` and the
socket itself `0600`, so a connection proves the caller runs as you — and proves nothing
else, which is why the tool a request names for itself is recorded as a self-report rather
than believed. The client is the same binary that answers `daemon`, so what puts `tervin`
on your `PATH` is the one route named above; v0.1.0's binary knows neither word, and the
reading verbs are newer than every release, so they are in a checkout and in no download.

`send-text` fills the prompt and runs nothing: a payload carrying a return is refused whole
rather than quietly shortened, because a caller that meant to submit should have to say so,
and every other control byte goes with it — a prompt reads C0 as editing commands, and
`0x0F` is accept-line in both bash and zsh. `--submit` is the one verb that runs anything,
and it reaches Tervin Rules as an **external tool** rather than as you: the audit reads
`external tool "tervin ctl"`, an allowed line runs, a denied one comes back carrying the
reason, and a line that would raise an approval sheet resolves denied on the spot instead
of leaving a request nobody in the window asked about. Both audit rows are written for
every mutating verb. **The gate is what this surface is for, rather than an apology for
it** — an outside caller is a named actor in the audit and a line judged before it runs,
which is the difference between a scripting interface and an ungated one.

**AppleScript gets a dictionary, and it has no `do script`.** `Tervin.sdef` declares a new
tab, a workflow run and three read-only properties — pane count, project root, version.
The two commands go through the same code path, the same containment, the same two audit
rows and the same switch as the socket verbs, with the actor rendered as AppleScript: with
external control off they refuse and name that switch, because the handlers are registered
once at launch and a check made there would answer a question you can change afterwards.
The three properties answer either way — they disclose facts a process running as you can
already read, and cannot act. There is deliberately no verb that runs a shell command:
that is an unattributed, ungated shell, and it is the half of macOS scripting this
refuses. Running a workflow resolves a name against the project's own
`.tervin/` — found by exact name, refused by name on a miss, refused rather than chosen
between when two files claim one name — and it claims only that it asked the window to open
that workflow's consent surface, because whether a surface appeared is the window's to know
and not the verb's. The window's half of it is wired and asserted:
`ui/src/app.scripting.dom.test.tsx` drives the listener with the payload the host emits and
checks that the named workflow's lines are on screen and that nothing was submitted to get
them there. The Settings row, the module and the manual script all say that same sentence.

## Installing

```sh
curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh
```

Or with Homebrew, where the tap comes first and takes a URL, and Homebrew 6 asks you to
trust the tap before it will read a formula from it — the Homebrew section below says why:

```sh
brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin
brew trust quintinbotes/tervin
brew install --formula tervin
```

`npx tervin` is built and verified on every release run but the package is not on the
registry yet, so it is not offered here until it works. It is a different thing from the
two routes above in any case: it delivers the `tervin` command line and no application
bundle, which means no window. `npm/README.md` says why that is the honest shape for a
route that ships one executable, and what is left to publish it.

These open with **no Gatekeeper dialog at all**, and that is not luck. Tervin is not signed
with an Apple Developer ID — every release so far has shipped without one, and the certificate
that would change it does not exist yet. It turns out not to matter for most routes, for a
reason worth understanding:

macOS applies the `com.apple.quarantine` attribute in the **downloading application**, not in
the kernel. A browser sets it. `curl` and Node do not. So the identical bytes fetched by the
installer script carry only `com.apple.provenance` and launch normally, while the
same file downloaded through a browser is quarantined and refuses to open on first launch.

Verified rather than assumed: `xattr` on a `curl` download of a release asset shows
`com.apple.provenance` and nothing else.

Neither route ever strips quarantine on your behalf. Doing that is how people learn to wave
away a warning that matters, and it is unnecessary here because nothing was quarantined.

The installer script takes `--version`, `--prefix` and `--uninstall`, and never uses
`sudo`. The npm route has no equivalent of any of them and will not gain one: it installs
one executable rather than a bundle, so there is nothing to copy into `/Applications`,
nothing cached to print the path of, and nothing downloaded to clear.

### Homebrew

This repository is its own tap, so the URL is given explicitly. The `homebrew-`
repository prefix that `brew tap user/repo` looks for is only that shortcut's
assumption; the two-argument form takes any URL:

```sh
brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin
brew trust quintinbotes/tervin  # Homebrew's gate on third-party taps, not Tervin's

brew install --formula tervin   # compiles locally, nothing to approve
brew install --cask tervin      # prebuilt, but see below
```

The `trust` line is new with Homebrew 6, which refuses to load a formula from an
untrusted tap — at an interactive terminal too, observed on 6.0.17: there is no prompt,
only a refusal that names the command to run. On older Homebrew the subcommand does not
exist and the tap-and-install pair alone was enough; if that line errors for you, the
install was never gated in the first place.

Prefer the formula: it builds locally, so nothing is quarantined and there is nothing to
approve. Homebrew pulls in the toolchain it needs — Rust, Node and pnpm, about 2.4GB of it
with llvm — and then runs `pnpm install --frozen-lockfile` against `pnpm-lock.yaml`, the
lockfile this repository actually ships. When the route was last run, the build itself took
4 minutes 15 seconds by Homebrew's own summary; the toolchain download is the slower half.

**The repaired route has now been run end to end, on 2026-08-27, against v1.0.2.** That is
the observation this page had been missing since the repair landed, and it is worth stating
what the run watched rather than only that it exited zero: `brew install --formula tervin`
poured node 26.7.0, pnpm 11.24.0, rust 1.98.0 and llvm@22 as bottles, then ran `pnpm install
--frozen-lockfile` and `pnpm exec tauri build --bundles app` and finished in 4 minutes 15
seconds, 4 minutes 41 seconds counting the pours. `/opt/homebrew/bin/tervin` landed and
answered: `tervin daemon status` printed the socket path and *daemon not running*, and
`tervin man` and `tervin completions zsh` rendered from the built binary. The bundle carries
no `com.apple.quarantine`, and Homebrew linked the shim, the man page and the three
completion scripts and put nothing in `/Applications`. `brew test tervin` passes.

**What that run did not re-observe is `brew trust`.** The tap had been trusted on
2026-08-24 and this run did not clear it, so it saw `Already trusted tap` rather than the
refusal — Homebrew 6 policing untrusted taps is visible in the same log for two other taps
on this machine, which is evidence for the gate and not a re-observation of it. The command
stays in the sequence above for that reason.

**The failure this replaced was real, and it is worth keeping.** Run as a route on
2026-08-19, the formula `main` served at the time opened with `npm ci`, which installs only
from a `package-lock.json` or an `npm-shrinkwrap.json` and exits `EUSAGE` when it finds
neither — and no tagged tree carries either, because the lockfile this repository ships is
`pnpm-lock.yaml`. It failed there, after installing the whole toolchain, which is what made
a broken route look like a slow one. A local compile is `arm64` only either way, because it
is the host's architecture rather than the release's universal pair.

The cask is prebuilt and faster, and **it no longer has a way out of the dialog.** Homebrew
quarantines what it downloads, and the flag that used to opt out of that — `--no-quarantine` —
was removed in Homebrew 6: it now exits with `invalid option: --no-quarantine`, verified
against 6.0.20 on 2026-08-27. This documentation recommended that flag until then, so if you
read it earlier and it failed, that was this page being wrong rather than your machine. The
approval in System Settings, Privacy & Security is now the only way through on this route, and
the formula and the `curl` installer avoid it entirely.

> **The cask is a fallback, and it has an expiry date.** Homebrew stops shipping unsigned
> casks on **1 September 2026**, and Tervin is unsigned — so after that date this route is
> expected to stop working, and the formula and the `curl` installer are the ones that keep
> going: one compiles locally and the other is fetched by `curl`, and neither is quarantined
> by anything. If you are choosing a route today, choose one of those two. That deadline is
> half of what reversed the decision not to buy a Developer ID; the release workflow can sign
> and notarise as of 2026-08-27 and has no certificate to do it with, so nothing here has
> moved yet. This paragraph is removed by whichever comes first: a signed release, or the
> date passing and the route breaking as expected.

One repository rather than two, so the packaging is reviewed in the same pull request
as the code it packages.

### Every route, and what each costs you

Ordered best to worst:

| Route | Delivers | Gatekeeper prompt? | `tervin` on `PATH`? | Notes |
| --- | --- | --- | --- | --- |
| `curl … install.sh \| sh` | **v1.0.2** | **No** | No — the installer prints the in-bundle path it used | Verifies the published checksum and refuses to install without it. Needs nothing but `curl`. Run end to end against v0.1.0's artefacts on 2026-08-18; not re-run against this release. |
| `npx tervin` | **v1.0.0** — the bundle, downloaded on first run | No | No — `npx` leaves nothing behind, and the launcher runs the app out of a cache directory | **Two releases behind v1.0.2**, and the only route whose version is pointed by hand rather than rewritten by the release workflow. `tervin@1.0.0` was published on 2026-08-24 and is the only version on the registry; it carries no provenance attestation. Needs Node 20+. Its checksum travels *inside* the package rather than being fetched beside the download, which is the point of the route — npm is the channel being trusted, and a digest fetched from the same host as the artefact verifies nothing. Nobody has run this route end to end. The three thin-binary packages this tree builds are a different channel and are not on the registry: when they are, `npx tervin` becomes the command line and not the window — no `Info.plist` for macOS to remember a permission against, no `tervin://` and no Touch ID, and the shim refuses to open a window rather than opening one that cannot do those things. |
| `brew install --formula tervin` | **v1.0.2**, compiled from that tag's source | **No** | **Yes** — the formula writes a `bin/tervin` shim | Compiles locally. **Run end to end against v1.0.2 on 2026-08-27** against Homebrew 6.0.20: the repaired `pnpm install --frozen-lockfile` ran, `tauri build` produced the bundle, and Homebrew's summary said 4 minutes 15 seconds — 4 minutes 41 seconds counting the toolchain, which poured as bottles rather than compiling. `/opt/homebrew/bin/tervin` landed; `tervin daemon status` answered from it, and `tervin man` and `tervin completions zsh` rendered. The bundle carries no `com.apple.quarantine`, and nothing was added to `/Applications`. `brew test tervin` passes. The `brew trust` step was already granted from 2026-08-24 and this run did not clear it, so it re-observed nothing about whether Homebrew 6 still refuses an untrusted tap. |
| Build from source | Your checkout | **No** | No — `target/release/tervin`, beside the bundle | Same reason. |
| `brew install --cask tervin` | **v1.0.2** | Yes, once | No — a cask ships the `.app` and this one declares no `binary` | Homebrew quarantines cask downloads and **`--no-quarantine` is gone** — removed in Homebrew 6, `invalid option` against 6.0.20 on 2026-08-27. The dialog's highlighted button is *Move to Bin*, and on macOS 26.6.2 the plain install was watched putting the bundle in the Trash while `brew list --cask` still called it installed. Approve in System Settings, or take the formula. |
| `.dmg` from a browser | **v1.0.2** | Yes, once | No — you drag the bundle across and nothing else happens | The worst route, and only there because people expect it. A browser sets quarantine, so macOS shows the unidentified-developer wall. Use one of the rows above instead. |

**Tervin is not signed with an Apple Developer ID, and every download above is the unsigned
build.** Four of the six routes have no dialog at all, which is not luck: macOS applies
`com.apple.quarantine` in the *downloading application* rather than in the kernel, so `curl`
and Node never set it. The release tooling reports plainly that a build is unsigned rather
than leaving you to discover it at launch, and it now reports the other two answers with the
same care — a run reads `signed` and `notarised` back off the artefact, so a release page
cannot claim a signature the file does not carry.

That the project would never buy one was the position until 2026-08-27. The cask's
1 September 2026 deadline and the fact that "verify the checksum instead" only defends the
people who run the extra command are what changed it. The certificate has not arrived, so this
paragraph describes the state and not a plan: when a signed release exists, the rows above
gain `spctl -a -vvv -t install` as the check to run and this paragraph goes.

So verify what you downloaded, because that checksum is doing the job a signature would:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

If you specifically want the `.dmg` and the dialog gone, the honest answer is to use the
installer script instead. If you want to know why the dialog appeared, it is macOS working
correctly on an unsigned application, and it is not something Tervin should quietly defeat on
your behalf.

What a checksum does not give you that a signature would is stated plainly in
[SECURITY.md](SECURITY.md#why-unsigned-was-a-decision-and-what-changed), rather than left
implied.

**One route hands you the `tervin` command, and it is the Homebrew formula.** The
documentation uses it bare — `tervin daemon start` above — and `brew install --formula
tervin` is the only route
that installs a shim your shell can find. That shim runs the binary inside the bundle for
`tervin daemon …`, `tervin man` and `tervin completions …`, and opens the app for
everything else, because `open` returns as soon as macOS has started the process and would
swallow a subcommand's output and its exit status.

The formula also installs a `tervin(1)` man page and zsh/bash/fish completions, and the
binary itself is what writes them: `tervin man` and `tervin completions <shell>` render
both from the same table the parser reads, so neither can name a word the binary does not
answer. On every other route those files are yours to place, and the `curl` installer
prints the exact commands. The tap serves what the last release generated, and v1.0.2's
binary carries both words: the 2026-08-27 run of the formula route rendered `tervin man`
and `tervin completions zsh` through the installed shim. This paragraph used to say the
step waited on a future release, which was true of v0.1.0 and has not been since v1.0.0 —
the formula still skips it rather than hanging when it is pointed at a build that predates
the words.

Everywhere else the command is that same binary, named in full:

```sh
/Applications/Tervin.app/Contents/MacOS/tervin daemon start
```

**Both of those answer on v1.0.2, and neither answers on v0.1.0.** The daemon arrived with
v1.0.0, so a binary from the first release has no `daemon` subcommand and the shim and the
path above alike reach something that starts the workspace instead — observed when that
route was run: handed `daemon status`, the tag-built binary opened the workspace against a
scratch profile and answered nothing until it was killed. Every installable route now
delivers v1.0.2 or, on npm, v1.0.0, and both of those know the word; the route table's
`Delivers` column is where to check which build a route hands you.

Nothing Tervin ships writes to `/usr/local/bin` or edits a shell rc file, on any route, so
the short form is a symlink you make rather than one an installer makes for you. Into a
directory you own, because `/usr/local/bin` belongs to `root` on a Mac that has never
installed Intel Homebrew, and needing `sudo` for it would undo the reason these routes are
recommended:

```sh
mkdir -p ~/.local/bin
ln -s /Applications/Tervin.app/Contents/MacOS/tervin ~/.local/bin/tervin
```

`~/.local/bin` is on `PATH` in some shells and not in others, so `command -v tervin` in a new
one is the check. The `curl` installer prints the same lines with the prefix it actually used,
which is `~/Applications` when `/Applications` is not writable.

### Checking for a newer version

Tervin can tell you when a newer release exists, and it is **off until you turn it on**.
Settings → About carries the version line, the consent toggle, and a **Check now** button
that is disabled with its reason printed beside it until you consent. Absent means off and
nothing writes a default row, so "off" and "never asked" stay distinguishable in the
database while behaving identically.

The refusal lives on the Rust side of the boundary: the check reads that stored answer
itself, before any HTTP client exists, rather than trusting the window to have asked — the
toggle is a convenience, and a webview that was buggy or worse cannot reach around the gate.
The page could not make the call in any case, because the content policy pins outbound
requests to the app's own origin and loosening it for one request would hand the same reach
to everything else.

Turned on, it is one `GET` against this repository's latest release, and **nothing is ever
downloaded**. The sentence it composes names both versions and the upgrade command for the
route this copy actually came through — Homebrew only when the executable's own path runs
through a Cellar, and otherwise the plain admission that the route cannot be told, with all
of them listed. A reply it cannot read is a failed check that names what is unknown, never
"up to date". There is no code in that module that writes a file at all: an unsigned
application replacing itself is a security decision nobody made, and the module is shaped so
it cannot drift into making one.

<a id="building-it-yourself"></a>

## Building it yourself

Not the only way to run Tervin — *Installing* above is where the released artefacts are —
but the only one that runs the code in your checkout rather than a build cut on 2026-08-25
or earlier. That is the whole difference between this document and what an install route
gives you, and while a release is behind it is the route that matches what you are reading.

Builds with Rust 1.82, the MSRV `Cargo.toml` declares, and Node 20+. Verified on Rust
1.97.1 and Node 22, which is what CI runs; the lower bounds are declared rather than
exercised. Unix-like OS, and macOS is the tested platform.

```sh
pnpm install --frozen-lockfile
pnpm app             # development, with hot reload
pnpm app:build       # a .app and .dmg
```

`pnpm` rather than `npm` because the lockfile is `pnpm-lock.yaml` and `packageManager`
pins the version. Installing with `npm` ignores both and writes a `package-lock.json`
beside them, which is the one command here that actually breaks reproducibility; `npm run
app` and `npx vitest` do work against a pnpm tree. `pnpm typecheck` needs pnpm regardless
— the script body is `pnpm typecheck:ui && pnpm typecheck:e2e`.

**A binary cargo builds on its own is not a way to run Tervin**, which is worth saying
because `cargo install --git` is the reflex for a Rust workspace and used to be a row in
the table above. The window's contents are built by Vite into `ui-dist/`, which is
generated rather than committed, and `crates/tervin-app/tauri.conf.json` embeds that
directory into the binary — so the tree cargo clones has no frontend in it and no step that
would produce one. Cargo's default features leave Tauri in its development shape, where the
window opens on `http://localhost:5173` and waits for a dev server that is not running; the
feature that makes it embed the frontend instead fails the build outright on the missing
directory, and it is the same feature that links the WebDriver plugin a shipped Tervin must
not carry. `pnpm app:build` is the answer, and the reason is that it builds the frontend
first.

Run the tests. All of them are real, and none of them mock the thing under test:

```sh
cargo test --workspace   # the Rust suite: real PTYs, real subprocesses
pnpm exec vitest run     # the UI suite
```

A few need a live dependency and are opt-in:

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- the_real_cli_honours_a_refusal
```

## Documentation

- **[ARCHITECTURE.md](docs/ARCHITECTURE.md)**: the crate graph, why the boundaries
  are where they are, and the decisions that were hard to get right.
- **[DESIGN.md](docs/DESIGN.md)** covers the design system: tokens, geometry, and the
  rules about what the interface may not do.
- **[CONTRIBUTING.md](CONTRIBUTING.md)**: how to work on this, including the
  testing standard, which is stricter than usual for a reason.
- **[AGENTS.md](docs/AGENTS.md)** covers using agents: picking a runtime, multiple
  accounts, reading the permission status, MCP, and handing work between agents.
- **[SECURITY.md](SECURITY.md)**: the threat model, and how to report something.
- **[COMPONENTS.md](docs/COMPONENTS.md)**: every component and its pinned geometry,
  including the dialogs the design brief never names.
- **[INDICATION.md](docs/INDICATION.md)**: what the interface is allowed to say about work
  in progress, and why there is no progress bar anywhere in it.
- **[EXTENSIBILITY.md](docs/EXTENSIBILITY.md)**: the plugin question, answered. The four
  routes that already exist, what the other terminals ship, and why in-process plugins are
  refused permanently rather than deferred.
- **[UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md)**: why one composer addresses two
  destinations and detects neither — the argument, written before the box was built.
- **[ACCESSIBILITY.md](docs/ACCESSIBILITY.md)**: what a screen reader and a keyboard can
  reach, what the terminal's canvas publishes instead of text, and the parts nobody has
  listened to — which is most of it.

## Status

**In development. v1.0.2 is released, `npx tervin` hands over v1.0.0, this tree is ahead
of both, and the data format is not stable.** See the notice at the top: it is not
boilerplate, it lists the specific things that are not finished. This paragraph said
*v0.1.0 is released* through three releases and a hundred commits, which is the drift the
notice's own guards exist for and the one place they did not read.

What is genuinely done and tested: the terminal core, the Block engine, the agent adapters
(Claude Code, ACP, Codex, local models), session restore, prompt history, the optional
`tervin daemon` that keeps panes running past the window, the first-run flow and its
disclosure levels, and the permission model including the parts where Tervin admits it
cannot enforce anything.

What is deliberately incomplete, and tracked rather than hidden:

- **Attaching to one pane from two windows.** The supervisor takes more than one client
  and the second is caught up before it sees anything live, but Tervin builds a single
  window and nothing has driven two of them against one pane. That is the third stage of
  the detach work and it is unclaimed, not half-claimed. Nor does any of this leave the
  machine: the socket is a local file whose permissions are its authentication, and there
  is no route to a daemon over a network.
- **A Thread does not survive the window.** Only the pseudo-terminals moved into the
  daemon. An agent Tervin launched is a child of the window and ends with it, and a pane
  taken back from a daemon is taken back as a pane: the reattach path carries no Thread,
  on purpose. What a reattached pane does about an agent that was already running in it
  is checked by hand and by nothing else.

- **What first run does not read.** It does not read iTerm2's or Terminal.app's
  keybindings, and it does not read VS Code's default keymap — only your own
  `keybindings.json`, which it lists with its path and maps onto nothing, because a
  command id from another application does not name anything Tervin can do.
  Terminal.app's palette is reported as a refusal with the reason rather than decoded: its
  colours are archived `NSColor` objects, and the sixteen can be typed into the theme
  editor by hand. The flow claims none of these, and they are written down here so the
  absence is not rediscovered as a defect.
- **CLI flag completions for a command your shell knows nothing about.** The design
  question is settled and the driver shipped: ⌘E asks your own shell rather than carrying
  spec data, each answer arrives with its own support level, and a shell Tervin cannot
  drive is named once in Settings › Bridge instead of once per keystroke. What is absent
  is the curated corpus Warp ships, so a command with no completion registered anywhere
  has no answer unless you turn on `--help` parsing, which is off by default and stays off
  until you turn it on.
- **An SSH latency number.** SSH exposes no round-trip time, so a number here would be a
  measurement of something else wearing a latency label. What Tervin does report is what it
  observes: a pane whose `ssh` exits says **Disconnected** with the status it was given, and
  Reconnect runs the command again — which starts a new shell on the host and says so,
  because the previous one and everything in it have ended.
- **Linux and Windows.** Not claimed, and not for the same reason. Linux was removed from
  the road to 1.0 on 2026-08-16 by decision, during the survey and before any edit; its
  specification is kept whole because deferring work does not change what it describes.
  What exists now is scaffolding rather than support: CI compiles the tree and runs the
  platform-independent suite there, `Pty`, `ControlSocket` and `Biometrics` are traits so a
  port is a file somebody fills in rather than a `#[cfg]` fork, and `packaging/linux/`
  builds three formats and publishes none of them. Windows is out of scope for v1.0, also
  by decision, and has the trait boundaries and nothing else: ConPTY, named pipes, a Job
  Object and Windows Hello are four separate pieces of work, none of them has been
  started, and `crates/tervin-core/src/platform/mod.rs` still says the application does not
  start there. Neither
  platform has been exercised, and a green CI
  run on one of them would not be enough to change these lines — which is exactly what the
  Linux jobs' closing steps say in their own logs.

The commit history is the honest record: several commits exist because a test caught the
implementation, and a few because a test was itself wrong. Both are labelled as such.

## Licence

MIT. See [LICENSE](LICENSE).
