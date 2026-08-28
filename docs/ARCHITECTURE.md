# Architecture

This document is about *why*. The code says what it does; this says which decisions
were load-bearing and what the alternatives cost.

> **In development.** Tervin v1.0.2 is released: the `curl` installer and Homebrew work,
> `npx tervin` hands over v1.0.0 rather than the current build, and local data formats are
> not stable. This document describes the code as it stands, which is a hundred commits
> past the tag — including the parts that are deliberately incomplete.
> See the [status notice](../README.md#status) in the README.

## What is in here

Twenty-seven decisions, in the order the code is built up rather than by importance. This
list exists because the document is long on purpose — it is the record of what was hard to
get right — and a reader arriving with one question should not have to scroll for it.

**The vocabulary everything else is built on**
[The shape](#the-shape) ·
[The event vocabulary is the product](#the-event-vocabulary-is-the-product) ·
[Capability honesty is mechanical, not aspirational](#capability-honesty-is-mechanical-not-aspirational) ·
[Tier is not a ranking](#tier-is-not-a-ranking) ·
[A binary Tervin cannot see is not a binary that is not there](#a-binary-tervin-cannot-see-is-not-a-binary-that-is-not-there)

**The terminal**
[Terminal correctness](#terminal-correctness) ·
[The pane supervisor](#the-pane-supervisor) ·
[Blocks](#blocks) ·
[Shell integration is injected, not requested](#shell-integration-is-injected-not-requested) ·
[Sessions that are not Tervin's: tmux, zellij, and a saved connection](#sessions-that-are-not-tervins-tmux-zellij-and-a-saved-connection)

**Agents, and what may be claimed about them**
[Rules](#rules) ·
[Agent adapters](#agent-adapters) ·
[Threads run in parallel, and a worktree is what keeps them apart](#threads-run-in-parallel-and-a-worktree-is-what-keeps-them-apart) ·
[Tervin as an MCP server, and the page it had to argue with](#tervin-as-an-mcp-server-and-the-page-it-had-to-argue-with) ·
[The ledger is a table nothing may change](#the-ledger-is-a-table-nothing-may-change)

**Text somebody else wrote**
[Configuration a person edits by hand is watched, and keeps the last good value](#configuration-a-person-edits-by-hand-is-watched-and-keeps-the-last-good-value) ·
[The files the panel has open are watched; the tree is not](#the-files-the-panel-has-open-are-watched-the-tree-is-not) ·
[The project's `.tervin/` is somebody else's text](#the-projects-tervin-is-somebody-elses-text)

**The host, and the platforms**
[Compiling is not running, and one enum says which](#compiling-is-not-running-and-one-enum-says-which) ·
[macOS integration is a table of levels, not a panel of switches](#macos-integration-is-a-table-of-levels-not-a-panel-of-switches) ·
[What Tervin can see of the machine it was opened on](#what-tervin-can-see-of-the-machine-it-was-opened-on) ·
[The update check is consented, Rust-side, and never a download](#the-update-check-is-consented-rust-side-and-never-a-download) ·
[The CLI surface is one table, and the binary documents itself](#the-cli-surface-is-one-table-and-the-binary-documents-itself)

**The window**
[One query, several stores, and no order between them](#one-query-several-stores-and-no-order-between-them) ·
[Tasks have a count, and no denominator](#tasks-have-a-count-and-no-denominator) ·
[The UI](#the-ui) ·
[Testing standard](#testing-standard)

## The shape

Ten Rust crates and one React app. The dependency direction is strictly one-way: no
crate below `tervin-app` knows about the UI, and no crate knows which agent is
running except the adapter for it.

```
tervin-core        ids, the event vocabulary, capabilities, risk, paths, binaries, tasks
  ├── terminal-core       PTY, OSC/CSI scanning, alternate screen, the daemon and its protocol
  ├── shell-integration   zsh/bash/fish/pwsh hooks, alias expansion, injection, completion
  ├── block-engine        commands → Blocks, diagnostics, tests, triggers, .tervin/, SQLite
  ├── git-service         porcelain v2, hunk-level diffs and apply, Thread worktrees
  ├── file-index          gitignore-aware walk, fzf-style fuzzy matching
  ├── session-manager     shells, terminal profiles, palette import, SSH, tmux/zellij, serial
  ├── rules-engine        risk classification, policy, approvals, audit, the Guided sentence
  └── agent-runtime       the AgentRuntime interface and every adapter
        └── tervin-app    Tauri host, IPC, application state, macOS, onboarding, the CLI, ctl, updates, tmux -CC
              └── ui/     React workspace
```

`tervin-core` has no dependencies on the others by design. Everything shared, the 32
event names, `Tier`, `CapabilityLevel`, `RiskAssessment`, lives there so a change to
the vocabulary is a compile error everywhere it matters rather than a runtime
mismatch.

## The event vocabulary is the product

Every runtime normalises into exactly the same events. That is the single decision
everything else follows from:

- **Adding an agent never touches a view.** The ACP adapter and the Claude Code
  adapter emit the same `command.proposed`, `patch.applied`, `test.completed`. The UI
  has never heard of either.
- **Context handoff becomes possible at all.** A Thread's history is
  provider-neutral, so it can be summarised for a different agent. Nothing else in
  the design makes that tractable.
- **Auditing is uniform.** One store, one query, one export: regardless of who acted.

The vocabulary is append-only. Nothing rewrites history: a superseded plan is a new
`plan.proposed`, never an edit of the old one. A timeline you cannot trust to be a
record is not worth having.

The vocabulary has grown past the list the product spec named, and this document
deliberately does not say by how much: that list is not held in this repository, so a
count of it is a number nothing here can check. Two of the names it gained are not an
agent's actions at all — `thread.state`, so the UI can render state without re-deriving
it from every event, and `runtime.unclassified`, so an unmodelled message is *kept and
labelled* rather than dropped or guessed at.

`reasoning.progress` is another of the added names, and it is a meter rather than a
message: an estimated token total and the delta that arrived with this report, and no
text at all, because the runtime feeding it sends none. It is also the one member of the
vocabulary deliberately left out of `is_notable` — hundreds arrive in an ordinary turn,
and a heartbeat that raises the Deck or a notification is an alarm with nothing behind
it. Reasoning a reader can actually read stays on `agent.message` with `is_reasoning`
set, so a surface that wants the words goes there and never here.

Kept is not enough on its own, and that took a while to learn: the UI filtered
`runtime.unclassified` out of the timeline, which undid the adapter's work one layer
higher and is how subagent `task_progress` stayed invisible while being recorded the
whole time. So the row is on the timeline, and Settings → Agents counts them per
runtime out of the store — a growing number there is usually a runtime that changed
its output format under Tervin.

### Provider-specific things do not become events

Claude Code hook runs are session metadata, not events: except the two cases that
changed what happened. A hook that *blocked* something becomes a
`permission.denied` attributed to `ProviderNative` (the user's hook decided, not
Tervin). A hook that *failed* becomes a `diagnostic.detected`, because the session is
now running differently than configured and nothing else would say so.

Inventing `hook.ran` would have been easier and would have broken the neutrality that
makes the vocabulary worth having.

## Capability honesty is mechanical, not aspirational

`CapabilityLevel` is `Supported | Partial{note} | Unsupported{reason} | Unknown`: not
a bool. A note is *required* to express a caveat, so the UI can always explain a
limit, and a refusal always carries a reason.

The rule that matters: **a capability is upgraded by evidence, never by
configuration.**

`native_permission_bridge` for Claude Code starts `Partial`. It becomes `Supported`
only when a hook has actually called in or an inbound `can_use_tool` has been
observed. This is not caution for its own sake: `claude --help` states that settings
files failing validation are *silently ignored* in print mode. A gate that was
installed but never consulted is indistinguishable from no gate, and claiming one
would be the exact failure this codebase is organised to prevent.

`RiskAssessment.enforceable` carries the same distinction per action. When it is
false the UI says "observed", and the approval sheet says Tervin could not prevent
this.

## Tier is not a ranking

`Structured` (1), `EnhancedCli` (2), `GenericTerminal` (3), and `Conversational`,
numbered 0 rather than 4. A model endpoint answers and cannot act; numbering it below
a generic terminal would read as "a worse agent" when it is a different kind of thing.
Its label says `Answers · cannot act`, and every capability implying action is
`Unsupported` with a reason.

## A binary Tervin cannot see is not a binary that is not there

A macOS `.app` opened from Finder, the Dock or Spotlight inherits launchd's PATH —
`/usr/bin:/bin:/usr/sbin:/sbin` — and not the one the user's shell builds. Every
Homebrew, npm-global, MacPorts and Nix install is invisible to a process that reads only
`std::env::var_os("PATH")`, so the released build found none of its agents and reported
each as "not found on PATH": Tervin's own short PATH, worded as the user's mistake. That
is the honesty rule broken in the most expensive direction, because the sentence is
about the reader's machine rather than about Tervin's.

`tervin-core/src/binaries.rs` is the fix, and where it lives is half of it. It was
written in `agent-runtime` first, where it repaired `claude`, `codex` and the ACP agents
and nothing else: `session-manager` kept its own `which` over the inherited PATH alone,
so on the same bundle a Homebrew `tmux` or `zellij` was invisible and the multiplexer
list was silently empty, and `picocom` fell back to `screen`. Shell discovery escaped
that migration by carrying a hardcoded list of directories — `/opt/homebrew/bin`,
`/usr/local/bin` and four more — which made the common case work and left the same defect
underneath it: a shell in `~/.nix-profile/bin` or an `asdf` shim directory was absent from
the list with nothing said, which is Tervin's short PATH worded as the user's mistake
again. `tervin-core` is the crate everything already depends on, which is what makes "one
resolution" true rather than aspirational.

**Discovery enumerates and every other caller resolves, and they read the same list.**
`search_dirs` exists for that one difference: shell discovery is not asking where `fish`
is but which of the shells it knows about are on this machine, and a machine can have two
installs of one shell with `$SHELL` naming the second — `locate` answers with the first
match and would hide it. So it hands back every directory `locate` would try, in the order
it tries them, and `discover_shells` walks that rather than a list of its own.
`a_shell_outside_the_inherited_path_is_still_discovered` puts a real executable in a
directory this process's PATH does not contain, and
`shell_discovery_searches_what_every_other_lookup_searches` is what stops a second list
growing back.

**`Located` has four arms because the failures need different things from the reader.**
`OnPath` is the ordinary case; `OnLoginPath` says Tervin's own PATH does not reach the
binary and names where it was launched from instead; `NotInstalled` is an observation,
reached only when the login shell *did* answer; and `Unproven { reason }` is the one that
matters — absent from the inherited PATH, with the login shell's PATH unknown. A
discovery result carries `available: false` for the last two alike, so the sentence
separating them is a named constant that the onboarding survey matches on rather than a
string written twice: a second copy drifting would turn "Tervin could not check" back
into "you have not installed this". `a_shell_that_will_not_answer_leaves_absence_unproven`
holds it.

The probe asks an interactive login shell to print its PATH and parses the answer, and
nushell needs a second spelling of the question. nushell accepts the POSIX probe and
*succeeds* at it, printing `$PATH` back literally — a non-empty answer that is not a
search path, which is worse than no answer at all;
`the_real_nushell_answers_the_probe_written_for_it` drives the real binary.

`agent-runtime/src/path.rs` is a thin wrapper and deliberately not a second
implementation. Every caller there arrives from an `async fn` behind a
`#[tauri::command]`, and the probe waits up to five seconds for a shell that sources
somebody's nvm or conda init. Left where it lands it holds a Tauri IPC worker for that
whole time, and the two clicks that pay for it — the first Settings → Agents open and the
first Start Thread — are the two least able to afford an unexplained stall. So the
wrappers move the blocking call off the worker and change nothing else;
`a_slow_login_shell_does_not_park_the_worker_its_caller_runs_on` fails if the hop is
removed.

## Terminal correctness

### The OSC scanner is hand-rolled, and non-destructive

Tervin needs to *observe* escape sequences (OSC 7 cwd, OSC 133 prompt marks, OSC 8
hyperlinks, DEC private modes) while passing the byte stream through to xterm.js
untouched. A VT parser crate would consume the stream and hand back a screen model:
the wrong shape entirely, and a second source of truth about what the terminal shows.

The scanner handles CSI, DCS, APC, and PM specifically so that `]` (0x5D, a legal CSI
final byte) is not mistaken for the start of an OSC sequence. Getting that wrong
corrupts output in a way that only appears with certain prompts.

### Markers can split across reads

A PTY read can end mid-escape-sequence. The first version leaked partial marker bytes
into Block output; the fix is `OscHit.start_offset` plus a `PendingMarker` on each
chunk and a `marker_carry` in the builder. A split-chunk test enforces it, because
this is invisible until it is not.

A read and a chunk are not the same thing, and the difference has its own defect.
`OscScanner` reports no start offset for a sequence that began in an earlier *call*,
and the pump coalesces several reads into one chunk — so a marker split across two
reads of the same chunk arrived with its head bytes inside `chunk.bytes` and no offset
naming them. The builder read that as "the head is in an earlier chunk" and advanced
its cursor past it, silently discarding the output in front of the marker. The head is
now carried across reads by `ChunkAssembler`, which is also what `block-engine`'s tests
build chunks with: they used to hand-write the same arithmetic, which is why they
agreed with the pump about an answer both were getting wrong.

### The alternate screen pauses capture

When a full-screen program takes over (`vim`, `less`, `htop`), Block capture stops and
the Block notes how much was skipped: *"195 KB of screen redraws were not
captured"*. Storing a megabyte of cursor movement as a command's output would make the
Block useless and the database large.

### `vim` is the test

`crates/terminal-core/tests/editors.rs` drives real `vim -u NONE -N` and real `less`:
alternate-screen enter and leave, editing and writing an actual file, surviving a
resize, keeping the screen state across the mode run `:set mouse=a` emits, Escape
reaching the program, and correct geometry. Nothing is scripted: the binaries decide
whether it passes.

Mouse reporting itself is not decoded. Tervin tracked it for a while and nothing above
`terminal-core` ever read it — xterm owns the pointer inside a pane, routes the click to
the program itself, and reports the tracking mode to the UI directly — so what the PTY
pump carried was a second copy of an answer with no question attached.

## The pane supervisor

A pane used to end with the window that drew it. It can now outlive one:
`crates/terminal-core/src/daemon/` is a supervisor that owns the pseudo-terminals and a
client that drives them over a Unix socket, and `crates/tervin-app/src/daemon.rs` is the
process around it — `tervin daemon start|status|stop`.

It is opt-in, and the shape of the whole subsystem follows from that. **Tervin never
starts a daemon on your behalf.** A window that finds one listening opens its panes
through it; a window that finds none owns them itself and says which in Settings, in
every pane it restores, and in the sentence the restore setting states in advance
(`ui/src/lib/session.ts`). Auto-spawn was declined rather than deferred: starting a
process that keeps a user's shells alive is a change to what their machine does after
they close a window, and it is not a change to make for them silently.

### The registry did not move; it gained a second implementation

`TerminalRegistry` is still there and still opens panes in-process.
`AppState::terminals` is a `Terminals` enum over it and `DaemonSupervisor`, with the
same four calls, so every call site in `commands.rs` is unchanged and the fallback path
is the same code it always was rather than a degraded imitation of the daemon path.

What could not be kept identical is `spawn`'s return. The registry hands back the
`PtySession` because the session is in this process; the daemon arm returns the
supervisor's own observed `PaneStatus`, because a handle on this side would answer
`is_alive()` with a guess.

### The PTY is not split across the socket

Everything this document says about the pump stays true because none
of it moved. The 6 ms/32 KiB coalescing, the 120 ms synchronized-output ceiling and the
`tcgetattr` input gate all live inside `PtySession::spawn`, and the daemon calls that
function unchanged. One flush becomes one frame: the benchmark finds the same median
chunk count on both paths, which is how "the socket is not re-splitting what the pump
coalesced" is a measurement rather than an intention.

That is also why the supervisor is OS threads and a blocking `UnixListener` rather than
an async runtime. A runtime would have had to be threaded through `PtySession`, which is
the one place the terminal's timing lives, to gain nothing a pane's own pump thread was
not already doing.

**Terminal bytes never become JSON on this socket either.** Control is one JSON object
per line — it always opens `{` — and terminal bytes are a binary frame carrying the
chunk's own bytes verbatim, with the non-byte half of `PtyChunk` omitted entirely when
there is nothing in it. `a_plain_chunk_carries_no_json_at_all` asserts that on the wire,
so the hot path parses no JSON at all.

### Disconnecting is not closing, and a client that falls behind is told

A client going away removes a subscriber and does nothing else, because `impl Drop for
PtySession` kills the child and only an explicit `Close` should do that: a reload that
tidied up after itself would kill the build the daemon exists to keep. When a child does
exit, the supervisor records the pane and its status before reaping, so a client
attaching afterwards is told the pane finished rather than refused as though it had
never existed.

A subscriber's queue is bounded, and a full one is not drained quietly — the backlog is
discarded, a refusal *naming the loss* is queued in its place, and the connection ends.
Sending a prefix and stopping would hand a client something that looks like the whole of
it, which is the same failure the restore banner exists to prevent, one layer down.

### The replay is bytes, and there is no screen model behind it

A pane that is reattached is shown what it missed: the supervisor keeps each live pane's
most recent 256 KiB of output and replays it before any live frame, closing it with a
control message that is the boundary. Without it, stage 1 is satisfied by a pane that is
live and blank, which a user cannot tell from a build that has said nothing.

Three constraints make that safe, and they are the same constraint three times: the
buffer holds *whole chunks*, because every offset a `PtyChunk` carries indexes its own
bytes; eviction is from the front, because a suffix is the only shape that cannot paint
a screen that never existed; and a chunk that changes the alternate screen is dropped
whole and takes the buffer with it, because `1049h` and `1049l` are only meaningful as a
pair and a ring that evicted the enter would hand a fresh terminal a sequence that puts
it into the alternate screen with nothing to take it out. There is no VT parser here for
the same reason there is none anywhere else in `terminal-core`.

What the replay could not carry, it says. `Replay.missing` is `Option<String>`: `None`
is the claim that the daemon held all of it, and anything else names the bytes and the
cause, composed from what was observed when each loss happened rather than inferred at
attach time.

### The daemon is the same binary

`tervin --tervin-daemon <socket>` *is* the daemon, dispatched in `main()` before any
window, database or Tauri context exists. This is
[the hook client's arrangement](#the-hook-client-is-the-same-binary) and it is here for
the same reasons: `current_exe()` is exact where a `PATH` lookup is a guess, and a second
executable would have to be bundled into the `.app`, signed, and kept in step with the
first. It carries more weight here than there, because this process is the one holding
the user's running shells across an upgrade.

Single instance is an `flock` on `<socket>.lock`, held for the supervisor's life and
taken before anything is bound. That makes "is another daemon running?" a question about
a live process rather than about a file: the kernel drops the lock however the holder
died, so a socket left by a `kill -9` no longer looks like an incumbent. Detachment is
`setsid` between `fork` and `exec`, and a `setsid` that fails is an error rather than
something to carry on past — a daemon that only looks detached dies with the terminal
that started it, which is the one thing it exists not to do.

**Nothing kills a daemon to make room for a newer one.** Version skew is refused by both
halves with a sentence naming both protocol versions and what stopping the incumbent
would cost, and the incumbent keeps running: it is the process holding the user's
builds, and a newer binary turning up is not a reason to lose them.

### A lost connection is not an exit

This is the honesty rule in the place it is easiest to break. When a daemon goes while
panes are live, the window knows one thing — it can no longer reach them — and it does
not know whether the children are running. So `pane://supervisor-lost` is its own event,
`Pane.supervisorLost` its own field and the strip its own component, rather than a reuse
of the exit path: `pane://exited` and the Disconnected strip are about a process Tervin
watched finish, with a status it was given. The pane writes the connection's reason,
hides its cursor, stops accepting input, and offers to look for the session again.
Nothing anywhere says the process exited, and
`no_pane_looks_live_after_its_supervisor_goes` asserts the recorded reason contains none
of "exited", "exit status" or "finished".

### What the daemon still does not do

- **A Thread the app started is not in it.** Only pseudo-terminals moved. An agent
  Tervin launched is a child of the window, is never written to a session snapshot, and
  cannot be reattached to; `pty_attach` deliberately builds its pane with no thread id.
- **Blocks resume from the reattach, and the pane says so.** Replayed bytes are never
  fed to a fresh `BlockBuilder` — they went through one in the process that died, whose
  Blocks are on disk — so the command someone reattached in order to watch is the one
  that will not be captured. The line under the replay states exactly that.
- **A second window is not built, and nothing decides who would own a pane if there
  were one.** The supervisor does take more than one subscriber per pane —
  `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither`
  holds two connections on one live pane and shows both are fed it and either may type.
  What that test also says is that the daemon prefers neither of them, so nothing
  chooses which window's `BlockBuilder` records the command. Two windows in two
  processes would each record it, into one database; two in one process would collide
  instead, because `AppState::panes` is keyed on the pane id alone and the second attach
  replaces the first's builder and channel. That rule has to be decided before a second
  window is drawn, which is why the fan-out being finished is not the same as stage 3
  being close. The decision not to build it stands, and an ownership rule on the socket
  is what it would take.

## Blocks

A PTY merges stdout and stderr into one stream. There is no way to separate them
after the fact, so `block-engine` does not claim to: the model documents it, and the
UI never shows a stderr filter it cannot honour.

Output is inline up to 256 KB and spills to disk beyond that, capped at 64 MB.
Diagnostics, test summaries, ports, and paths are parsed out: with path existence
checked, capped at 200 checks so a pathological line cannot stall a build's output.

FTS5 queries sanitise user input, because typing `foo(` mid-search would otherwise
error rather than simply matching nothing yet.

### A trigger matches where the Block is assembled, not where the bytes arrive

A trigger is a regular expression a user wrote, run over output a line at a time. The
obvious home for it is `terminal-core`, which already touches every byte; it is in
`block-engine/src/trigger.rs` instead, and the reason is that a match has to be able to
say *where* it happened.

`terminal-core` sees a stream. What it does not have is the two things a hit needs to be
useful: escape sequences already off, and a line number that means the same thing to
everyone. `block-engine` has both, because it is the crate that decides what a Block's
output *is* — `parse::AnsiStrip` is the one stripper, and `BlockBuilder::append_output`
is where the marker bytes have already been split out. Feeding the scanner there is what
makes `TriggerHit::line` equal the number `block_output` produces and `BlocksPanel`
draws, so a capture can be stored as `block_annotations(first_line, last_line)` and land
on the line a reader is pointing at. A scanner one crate lower would have counted the
prompt marks and Tervin's own OSC sequences as text, and a pattern like `133;` would
have matched the terminal talking to itself.

It also puts the trigger inside the two suspensions the Block already has, rather than
requiring a second copy of each. The alternate screen pauses matching for the same
reason it pauses capture — `vim` repainting is not output anybody wrote a pattern
against — and `start_command` restarts the line count, so a hit is numbered from the top
of the command it happened in. Both fall out of being on this side of the boundary.

**A trigger's highlight is anchored to a Block, and there is deliberately no decoration
in the live pane.** The argument is the one hand-written notes were refused on: a pane's scrollback lives inside xterm, is re-wrapped
on every resize, and is keyed by a pane id minted per process, so a row index against it
points at different text after the next restore and says nothing about having moved.
There is a second reason particular to triggers. A match is reported as an event, and an
event cannot be ordered against the bytes it matched — by the time the renderer has it,
the pane has drawn more output and may have scrolled. The mark that *is* drawn is the
one on the Block, which is written once when the command ends and never rewritten.

**A trigger's command waits for the Block it matched in to close, and that wait is not an
optimisation.** A match arrives *during* a command by construction — matching build output
is what the feature is for — so at the moment a trigger fires, the pane's foreground
process is the command that matched and not the shell. Nothing in Tervin knows what a
pane's foreground process is; `paneObservability` answers only whether a shell reports
command boundaries at all. The boundary is the whole of the evidence there is, and
`block://finished` for that Block is the shell's own hook saying it is back at a prompt.
Submitting on the match instead delivers a command line to whatever is reading that tty —
a dev server in raw mode, a `[y/N]`, the editor `git rebase -i` opened — or leaves it as
type-ahead the shell runs afterwards, unattributed, while the run's own Block wait is
watching the command that matched. A match with no Block is refused by name for the same
reason: no boundary is no evidence, and writing anyway would be a guess about a tty.

### A capture waits for the Block it will be written on

The `capture` action writes the match to a Block annotation, and the two halves of that
sentence happen at different times. A Block reaches the database when it *finishes* —
`handle_block_events` upserts it on `BlockEvent::Finished`, and until then
`Store::add_annotation` refuses it by name and the foreign key refuses it again — while a
match happens *during* a command, which is the whole point of a trigger. So
`tervin-app/src/trigger_capture.rs` holds captures in memory and writes them from the
same thread that does the upsert, before `block://finished` is emitted, so the panel's
first read of the annotations already has them.

Everything in that queue is put there by output somebody else's program is producing, so
it is bounded on both axes and neither bound is silent. A pattern like `^warning` against
a two-hundred-thousand-line build log is a row in `block_annotations` and an indexed row
in `annotations_fts` per line, each in its own transaction, on the thread that has just
persisted the Block; past a hundred marks on one command the count is the useful fact and
is written down as one, at the line where the marks stopped being drawn. A pane killed
mid-command never finishes its Block, so a second bound evicts the oldest waiting Block —
which is also the one least likely to have a destination left.
`matches_past_the_cap_are_counted_rather_than_queued` and
`a_block_that_never_finished_is_evicted_rather_than_kept_forever` are the two claims.

The note names the trigger that wrote it, which is what makes a capture retrievable
rather than decorative: `annotations_fts` indexes the text, so a trigger's own name typed
into History's filter finds the run it fired on. It is the same sentence the notice rail
shows for the same match, built from the same two parts, so the thing on screen and the
thing in the database are one wording rather than two.

### The index does not walk protected folders

macOS guards `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Music`, `~/Pictures`,
`~/Movies`, and `~/Library` behind permission prompts. Rooting the file index at the
home directory walked all of them, so launching Tervin produced a burst of prompts:
including one asking for access to Apple Music, from a terminal.

That symptom took five wrong hypotheses to explain, which is worth recording: it is not
in the Info.plist, no media framework is linked or loaded, it happens with the canvas
renderer as well as WebGL, and a hardened runtime with no media entitlements does not
stop it. It was a filesystem read the whole time.

`filter_entry` now refuses incidental descent, while a root that is *inside* one of
those folders still indexes normally: a user who opened `~/Documents/project` asked for
it. `default_project_root` also prefers `~/Projects` and its siblings over `~`.

### The project root follows the focused pane

Four surfaces disagreed about which project was open, and the one deciding where an agent
wrote was the wrong one. The pane footer read `.../tervin-testbed`, because it was reading
the pane's own working directory; the project tag, the file explorer, the status bar and a
Thread's launch directory all read `environment.project_root`, resolved once at startup
and never revisited. The owner read the footer, believed it, and a Thread edited
`~/Projects/tervin` while its own header said "Editing the project directory directly".

**The decision, taken on 2026-08-22: the project root follows the focused pane's working
directory.** The alternative — a root fixed at launch and moved only by *Open a different
project* — was rejected because it keeps the footer and the tag disagreeing *by design*,
and that disagreement is the whole of the incident: it would have shipped the same window,
with the same two answers on screen, and called it correct. Following the pane makes the
footer the one truth and every other surface its consequence.

The root is not only a label. It is the boundary `confined_to_project` compares against,
so it decides which directories the explorer may enumerate, which paths a question from
the webview may reach, and where the next Thread is started. That is why the refusals
below are as long a list as the decision itself: each one is a case where following would
hand that boundary somewhere nobody asked for it to go.

**What the root is.** The outermost repository enclosing the focused pane's directory —
outermost rather than nearest, because a submodule or a nested package inside a repository
is still part of it — and the directory itself when there is no repository around it at
all. `enclosing_project` answers both, and it is the same walk `default_project_root`
already used at launch, so choosing a project and following one cannot give different
answers about the same directory.

**What moves it.** Three routes, and all three arrive at `open_project` — the single body
for the index rebuild, the remembered project and the `.tervin/triggers.toml` reload.
Nothing about following is separately implemented, so a root reached by typing and a root
reached by clicking cannot come to mean different things. Each clause names the code that
moves it and the test that is the claim, for the reason the refusals below do: this list
is the half that was wrong with nothing failing. It said focus moved the root while the
code moved it only for a *click*, so `mod+]`, a tab switch and the pane a close hands
focus to each left the identity tag, the explorer, the Blocks list and
`confined_to_project` describing the repository the window had left.

- **A `cd` in the focused pane that lands in a different project.** The pane's own
  directory is the one truth and every other surface is its consequence.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_the_host_resolves_around_it`)
- **Focus moving to a pane that is in one** — by click, by `mod+]` or `mod+[`, by
  switching tabs, or by closing the pane in front of it. The trigger is the focused
  pane's directory rather than a list of the setters that can change it, because that
  list was written once and was already missing four of them.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_of_the_pane_now_being_looked_at`,
  `moves_the_window_when_the_keyboard_moves_focus_to_another_projects_pane`,
  `moves_the_window_when_a_tab_switch_puts_another_projects_pane_in_front`,
  `moves_the_window_when_closing_a_pane_hands_focus_to_another_projects_pane`)
- **_Open a different project_**, from the palette or a `tervin://project/…` link, which
  then holds until the focused pane next reports a directory the root was not decided
  from. (`environment: { ...s.environment, project_root: root }` in `adoptProject`;
  `does_not_undo_a_project_chosen_by_hand_when_that_pane_is_clicked_again`)
- **And a root that has not changed is not a move**, in any of the three: it says nothing
  and takes nothing down. Otherwise every prompt would be an index rebuild, and picking
  the project already open — one press in the palette — would announce a change nobody
  made and delete the line about an earlier one to do it. `follow_project` refuses it in
  Rust for the typed route; this is the same refusal for the two that arrive already
  done. (`previousRoot !== undefined && previousRoot !== root` in `adoptProject`;
  `does_not_announce_a_move_when_the_project_chosen_is_the_one_already_open`)

**What does not move it.** Each clause names the guard that refuses it, the function that
guard is in, and the test that is the claim.

- **A `cd` into a subdirectory.** `cd crates/inner` is a move inside one project, and
  re-rooting the window there is exactly the risk the decision was taken against: a
  directory deep in a tree silently redefining the project. (`enclosing_project` in
  `project_root_for`; `a_cd_into_a_subdirectory_keeps_the_repository_as_the_root`)
- **A pane nobody is looking at.** A background pane's `cd` is its own business. Following
  it would move the file index, `@path` completion and the directory the next Thread
  writes in, with nothing on screen having changed to account for it.
  (`tab.activePaneId !== paneId` in `followFocusedPane`;
  `does_not_move_the_window_when_the_pane_is_not_the_focused_one`)
- **A remote pane.** `~/src` over ssh may also exist on this machine and be a different
  project, so there is nothing local to resolve that directory against and the walk would
  answer about a tree nobody is in. (`pane.remote` in `followFocusedPane`;
  `does_not_resolve_a_remote_panes_directory_against_this_machine`)
- **A pane inside a Thread's worktree.** Those checkouts are outside the project on
  purpose, and the worktree registry is the only thing that widens `confined_to_project`.
  Following a pane into one would hand the window's own confinement to a directory Tervin
  cut for an agent. (`worktrees.iter().any(|root| is_within(cwd, root))` in
  `project_root_for`; `a_cd_into_a_thread_worktree_does_not_move_the_root`)
- **`/`, the home directory, and everything above it.** `cd ~` is how a person gets out
  of the way, not how they ask for their whole account to be indexed — and `cd ..` from
  there is one keystroke further, at `/Users`, which is every account on the machine
  rather than one. The refusal is the whole ancestry rather than the two paths, and it is
  one function shared with `default_project_root`, so following cannot reach a root
  launching would have declined. (`carries_no_intent(cwd, home)` in `project_root_for`;
  `a_cd_to_the_home_directory_does_not_move_the_root`,
  `a_cd_above_the_home_directory_does_not_move_the_root`)
- **A directory that is no longer there.** A pane whose working directory was removed
  under it keeps the root where it is, rather than pointing the file index and every
  confinement check at nothing. (`root.is_dir()` in `project_root_for`;
  `a_cwd_that_no_longer_exists_does_not_move_the_root`)
- **A Thread that is already running.** Nothing re-parents a live process: a Thread keeps
  the directory it was spawned with, and the move applies to the next one started. That is
  a difference nobody can see, so a root moving while something is working puts one line
  on the notice rail naming both directories. (`runningThreads` in `adoptProject`;
  `names_the_directory_the_thread_keeps_and_the_root_the_next_one_starts_in`)

That list is machine-checked rather than decorative. `ui/src/lib/docs.projectroot.test.ts`
reads each clause back out of this section, finds the guard inside the body of the
function named beside it and the test by its name, and fails on either — and reads
`project_root_for` in the other direction, so a refusal added to the code and not written
down here fails too. A grep for a sentence would only have proved the document agrees with
itself, which is the state it was already in when it was wrong.

## Rules

**Compound commands are split before classification.** `echo hi && rm -rf /` is not
judged on `echo`. Splitting happens on `&&`, `||`, `;`, `|`, and inside `$()` and
backticks, before any pattern runs.

**Unparseable is `Moderate` and unenforceable, never `Low`.** A command Tervin cannot
inspect is not a safe command.

**Grants key on the exact normalised action.** Approving `rm -rf build` never licenses
`rm -rf /`. This is the whole reason approvals are keyed on the action rather than a
tool name.

### A level cannot say where a command is pointed

`rules-engine/src/blast.rs` answers a different question about the same string, and it
exists because the risk level cannot answer the one a person actually has in front of an
Approve button. `rm -rf node_modules` inside the worktree an agent was handed and the
same line two directories up are the same program with the same flags, so they classify
identically — and they are not the same decision. `../thr2/src` is one character from
safe and is another Thread's checkout.

**It reports what a command *names*, never what it will touch**, and the type has two
halves so that stays true. `rm -rf build` names one path and destroys everything beneath
it; a glob is expanded by the shell long after Tervin has looked; `$OUT` is the shell's
too. So beside the placed paths sit the `Widening`s — the named reasons the real reach is
larger than the list — and a surface that renders the paths without them is showing a
floor as though it were a ceiling. There is deliberately **no count anywhere in the
type**: a number like "17 files" is a claim Tervin cannot support from a string, and
false precision under an Approve button is what makes somebody stop reading the rest of
the sheet.

Resolution is lexical, and that is a limit rather than an unfinished edge. Asking the
filesystem would mean `canonicalize`, which fails for a path that does not exist yet —
most of what a write names — so the answer would be missing for exactly the cases a
person most wants placed, and it would put a syscall per argument inside the agent's
blocking path. The cost is symlinks, and it is paid in the safe direction: a path outside
the worktree is reported as outside.

What counts as a path is deliberately narrow. `origin` in `git push origin main` is not
one, and a rule that read every bare operand as a relative filename would put invented
locations under the most ordinary commands there are — one invented row costs the reader
their belief in every real one. Every form that reaches *outside* a worktree is written
with a `/`, a `~` or a `..`, so the narrowness costs nothing that matters.

### Guided mode says one sentence, or says nothing

`DESIGN.md` allows Guided mode *"exactly one plain-English sentence under a command: no
jargon, no second sentence"*, and `rules-engine/src/explain.rs` returns `Option<String>`
so that the absence is expressible. The `None` is the feature. A mode that always has
something to say has to start guessing at the first line it does not understand, and a
line under every command is furniture where a line under some of them is information.

**Nothing in it parses anything**, which is the constraint that keeps it from becoming a
second opinion. A sentence is either the classifier's own `reason` for the most dangerous
thing it found — the same strings the approval sheet already shows verbatim, so restating
one *is* the classifier rather than a paraphrase of it — or a fixed clause from a small
table keyed on the program and subcommand `classify::inspect` has already identified. A
prettier parser written for readable English would eventually disagree with the one that
gates an agent's commands, and the disagreement would be invisible in the one place a
person is being told what a command does.

The table is not a command dictionary and must not become one: every entry is a program
whose work Tervin *already does or already reads*, which is what stops it turning into a
partial, stale copy of a set of man pages. What is deliberately missing is the part worth
recording, because it looks like an oversight. `git push` is out because `git push origin
:main` deletes a branch on the remote and carries no flag saying so, and no single clause
about pushing commits is true of both; `git restore` and `git branch` are out because
`--staged` and `-d` invert them; `git commit --amend` rewrites the commit it appears to
add. Each of those gets no sentence, and that is the correct answer rather than a gap —
`a_recognised_program_is_described_by_the_table_and_an_unrecognised_one_is_not` and
`a_reason_that_grew_into_two_sentences_is_declined_rather_than_cut_in_half` hold both
edges.

## Agent adapters

`AgentRuntime` + `AgentSession` are the only interface. An adapter translates its
runtime's dialect and reports honestly what it cannot do.

Locks are never held across an `await`. An earlier version held a `parking_lot` guard
across one and produced `!Send` futures and a real deadlock risk; `ThreadRuntime`
holds `Arc<dyn AgentSession>` and the registry hands out snapshots so discovery never
holds a lock while spawning processes.

A related trap, found by a test: two `lock()` calls in one struct literal deadlock,
because the temporaries live to the end of the statement and `parking_lot` is not
reentrant. Read everything under one guard.

### `LaunchConfig.env` uses empty values as removals

A profile clears account-selecting variables so an ambient value cannot decide which
account runs. Passing those pairs to `Command::envs` sets them to empty strings:
`CLAUDE_CONFIG_DIR=""` is an empty *path*, not absence, and it silently selected the
wrong account. `apply_env` calls `env_remove` for empty values and exists so no
adapter can reintroduce the bug.

### An instruction file is reported with who will read it

Thirty-odd tools write instructions into a repository, so a user arrives with `AGENTS.md`,
`CLAUDE.md`, `.cursorrules` and three more already in place. Finding them is trivial and
almost worthless. `agent-runtime/src/instructions.rs` exists for the part that is not:
whether the runtime you are about to launch will actually read the one you are looking at.

Both ways of getting that wrong are quiet and expensive. Injecting a file the runtime
already reads gives the agent its instructions twice, which burns context and makes its
behaviour depend on something invisible; assuming a file is in force when the runtime
ignores it costs an hour of wondering why the agent keeps doing the thing the file forbids.
So every file carries a `Readership` **per runtime**, and the fourth arm is the point:
`Unknown` is a generic ACP agent, which may read anything or nothing. Inventing an answer
there would be worse than admitting there is none. `Injectable` is deliberately not
`in_force()` either — the runtime *could* be given the file and has not been, and the two
are one word apart in the only reading that matters.

**The table is an observation, not a citation.** The obvious assumption is that Claude Code
reads `CLAUDE.md` and needs `AGENTS.md` passed in; that is false, and the shipped binary is
where it was checked rather than the documentation. The same binary knows about
`.cursorrules`, `GEMINI.md` and `.windsurfrules` only inside its `/init` prompt and its
migration adapter and not in discovery, which is why those are reported as ignored.
`VERIFIED_AGAINST` records the versions, so somebody else's release makes this a stale note
rather than a confident wrong answer.

Discovery reads names and sizes and never contents. Contents are read when a user asks to
see a file, or when Tervin injects one into a runtime that reads nothing, and both are
explicit actions — the same promise `mcp.rs` makes about servers. The search is bounded by
total directories visited rather than by depth, because the first version's depth limit of
three set `truncated` on every real repository, and a caveat that is always on stops
carrying information.

### A model endpoint is named by what answered, not by the port it was found on

The probed list in `agent-runtime/src/local/mod.rs` is a set of loopback addresses local
model servers document as their defaults, and the defaults collide: llama.cpp's server,
LocalAI, `mlx-lm` and Text Generation Inference all document `:8080`. Printing
"llama.cpp server" because something replied there is the honesty rule broken in the one
panel whose whole job is to report what is present.

`agent-runtime/src/local/identify.rs` is the answer, and the constraint on it is what
makes it worth a file. It asks a product's own route — `/api/version`, `/props`, `/info`
and one more — and names the row from a top-level key only that product's reply carries.
An entry may be written **only** when the route and the shape of the response were read
out of the product's published documentation, and each carries the document and the date
it was checked against; presence of the key is the whole test, never its value, so a
version bump cannot cost a row its name. Products whose response body could not be
checked are candidates rather than identifiers — they appear in a note that says outright
that Tervin did not establish which of them is there, and the row keeps its address.
Nothing is asked of an address until its `GET /v1/models` has answered, and nothing
carries the endpoint's key: the key was configured for the model API, not for a route
whose semantics Tervin does not know. `SECURITY.md`'s network enumeration lists it as its
own call site for that reason.

The same argument decides the *id*: a built-in endpoint is `local-<port>`, because an id
reaches `agents.toml`, a Thread's `runtime_id` and every table keyed on one, and a guess
there is the same guess one layer below the display name.

### The hook client is the same binary

Tervin's `PreToolUse` hook is Tervin itself, invoked as `tervin --tervin-hook <socket>`.
`main()` checks for the flag before any window or database opens. This avoids a second
artefact to install and makes the hook's path exact: `std::env::current_exe()` rather
than a `PATH` lookup that might resolve to something else.

`--tervin-daemon` is dispatched beside it and for the same reasons; [The daemon is the
same binary](#the-daemon-is-the-same-binary) says what changes when the process on the
other end of that argument is one holding the user's shells rather than one answering a
single question and exiting.

## Threads run in parallel, and a worktree is what keeps them apart

Two agents editing one repository land in each other's working tree, so a Thread gets a
git worktree of its own by default. Not every project can have one, and each case where
it cannot is a *value* rather than a silent fallback: `ThreadPlacement` is either
`Isolated` or `Shared { path, reason }`, because "the agent is editing a checkout of its
own" and "the agent is editing the files you are looking at" are different situations and
the interface has to be able to say which is happening.

There are two shared cases and both are stated. A directory that is not a git repository
has no worktree to make. A repository with **no commits** is the one that had to be found
rather than reasoned about: `git worktree add -b` does not fail there, it infers
`--orphan` and hands back an empty directory containing none of the project, and an agent
started in it would find nothing to work on — which is worse than sharing.
`a_repository_with_no_commits_gets_no_worktree_and_says_that_is_why` is that case pinned
to a real repository.

Branch names all begin `tervin/`, so `git branch --list 'tervin/*'` is a whole-set query
rather than a substring guess, and they carry eight hex characters of the Thread id
because a `git branch` listing of full ids is a wall of noise. The mapping back stays
exact anyway, because the worktree directory carries the whole id. A collision is not
silent either: `git worktree add -b` refuses a branch that exists, and the Thread is then
placed with git's own refusal as the stated reason.

**A Thread's directory cannot name its project, which is why `LaunchConfig` carries one.**
An isolated Thread runs in `<worktrees_dir>/<thread-id>`, so a project name read off the
running directory would file every prompt and every agent Block under a uuid — where
"this project" in universal search can never find them and History shows them as
belonging somewhere else. The name comes from the directory the Thread was *asked* to
work in, which is the same derivation a pane's directory gets, so a Block an agent ran
and a Block you ran agree about where they happened.

**Cleanup never passes `--force`, and that is the whole policy.** git's refusal to remove
a worktree that contains modified or untracked files is the only thing standing between a
Thread ending and an agent's uncommitted work being deleted, so the refusal is kept as
the mechanism rather than worked around. A worktree kept that way is listed with the
number of files in it and git's own words for why — counted *after* the refusal, never
before, since a count taken first would be a second opinion competing with the one that
decided. Both claims are driven against real temporary repositories and real `git`:
`a_thread_stopped_with_uncommitted_work_keeps_its_worktree_and_names_what_is_in_it`,
and `two_threads_editing_one_file_each_see_only_their_own_change` for the isolation
itself.

## Shell integration is injected, not requested

Blocks need the shell to report prompt boundaries. Asking a user to edit their rc file
first would mean the product does not work when they open it.

So Tervin injects: `ZDOTDIR` for zsh (with all four rc shims, sourcing the user's own
first and then restoring `ZDOTDIR`), `--init-file` for bash, `$ENV` for a bash invoked
as `sh`, `vendor_conf.d` for fish, `-NoExit -Command` for pwsh. **It never modifies a
file the user owns**, asserted by test, and a hook the user sourced themselves is
detected so it is not loaded twice.

bash also has a flag *removed*, and that asymmetry is worth knowing before touching
`Injection::apply_args`. A login bash reads neither `--init-file` nor `--rcfile` — only
`/etc/profile` and the first of `.bash_profile`, `.bash_login`, `.profile` — and every
pane is launched with `-l`, so for a long time a bash pane loaded no hook at all and
said nothing about it. `apply_args` takes `-l` off a bash launch and points it at a
second wrapper that reproduces the login sequence. `sh` keeps its `-l`: a POSIX-mode
shell reads the profile files itself and reads `$ENV` either way, so there is nothing
to gain and a profile to lose. What no wrapper can reproduce is `shopt login_shell`,
`$0` being `-bash`, and `~/.bash_logout` on exit; that is the price of the pane having
Blocks at all, and it is stated in Connections rather than hidden.

### A pane's integration state is read from the command line, not inferred from output

The obvious design is to watch for silence: a pane whose OSC 133 marks stop arriving
has lost the hook. It does not work, because there is no clock in a byte stream. A
shell sitting at an idle prompt and a shell inside `docker exec` produce the same
nothing, and any threshold that separates them turns a slow command into a false
report and a fast hop into a missed one. Nor is there a marker to notice the change
by: entering SSH or a container shell emits no OSC 7 and no OSC 133 at all, which was
the assumed signal and the first thing to turn out untrue.

What the shell does state, exactly, is the command it is about to run: `tervin.zsh`
base64-encodes the submitted line into OSC 7373 `cmd=` at `preexec`, and it reaches
the builder as `CommandMeta::command`. `block-engine/src/nested.rs` classifies that
text, so the decision is about something the shell said rather than about something
Tervin failed to hear. `Some(_)` means the prompt *after* this command belongs to a
shell Tervin did not launch; `ssh build-server uptime` and `docker exec api ls` are
deliberately `None`, because the local shell keeps its prompt and the Block around
them still forms correctly.

The three states are named for how much is known. `Entered` is a hypothesis about a
command line and is never rendered: an `ssh` may land on a host that already has the
hook, and the far side's first mark corrects it before anyone had to guess.
`Unreported` is confirmed — bytes came back from inside that command with no mark
attached — and it is the state the pane says out loud. A prompt start, or an exit
status reported for the command that held the prompt, puts it back to `Reporting`;
both are the mark a shell that is still reporting cannot help sending. There is no
timer and no threshold in any of it: every transition is driven by a byte or a mark
that actually arrived.

**OSC 7 deliberately causes no transition, in either direction.** That is the line a
refactor is most likely to delete, because a directory announcement looks like a
signal of life. It is not a prompt mark: plenty of shells that will never produce a
Block emit OSC 7, so reading it as integration would be a capability claimed from
configuration. The host a pane reports *for* is refreshed by the next mark instead,
which in the hook's own `precmd` is the very next sequence in the stream. `Block.host`
therefore comes from OSC 7 alone, and an SSH destination travels as `env.target` and
never becomes a Block's host.

The remote install is where the "never modifies a file the user owns" sentence above
needs its qualifier. `ZDOTDIR`, `--init-file` and `vendor_conf.d` all require the
launch command to be rewritten, which is not available across an `ssh` hop into
someone's own login shell — so the remote install takes the bargain the explicit
local *install* already makes (one fenced region in the startup file, a copy of it
taken first, Tervin's own hook in a directory Tervin owns) and adds consent: the whole
script is shown before a byte is typed, and it is typed into the prompt the user is
already sitting at rather than over a connection Tervin opened.
`shell-integration/src/remote.rs` renders that text and contacts nothing.

What has been driven end to end is a real nested `zsh` — offered the line, taking it,
and forming Blocks again with the exact command text, in
`tervin-app/tests/blocks_end_to_end.rs` — and real installs typed at real zsh, fish and
nushell prompts in `shell-integration/tests/remote_install.rs`. **No test opens an SSH
connection or starts a container**, which leaves a genuinely foreign host unobserved.

### Completion is the user's own shell answering, and three shells need three drivers

Two alternatives were weighed and both rejected: a shipped corpus
of completion specs goes stale and knows nothing about internal tools, and running
`--help` executes an arbitrary program out of `PATH` in order to find out what its flags
are — fish parses man pages specifically to avoid that. zsh's compsys already knows every
spec the user has installed and is already correct about them, so
`shell-integration/src/completion.rs` drives a real zsh and reads what it offers. Nothing
is guessed, nothing the user has not installed is consulted, and a private tool with its
own completion works for free.

It is in `shell-integration` rather than `terminal-core` because it reads *rendered*
output — columns, padding, a redrawn prompt. `terminal-core` is a scanner that
deliberately does not interpret the screen, so it has no screen lines to hand over.

**There is no common mechanism to abstract over, so there is no abstraction.** zsh has no
way to answer except by being driven interactively on a pty, because completion functions
only exist inside a widget context. fish answers a plain subprocess in one line,
`complete --do-complete=`. bash sits between them: it has the machinery, and on macOS
nothing registers a completion into it, so the bash driver reports what it *observed* —
candidates from a completion that ran, or `Partial` naming the fact that there was none.
`Supported` is written only where a completion actually ran, never because a shell was
found or a file existed, and a shell with no driver at all answers `Unsupported` with a
reason rather than failing. That distinction is a test:
`a_command_bash_has_nothing_for_is_partial_rather_than_an_empty_list`.

The zsh driver's awkward parts are worth knowing before touching it, because each fails
*silently* and the failure looks exactly like "this shell has no completions installed".
`-f` skips the user's rc files, so their plugins cannot change the answer and their
startup code does not run to service a keystroke; `compinit -u -D` is what stops zsh
prompting about insecure directories and stops it writing the user's `.zcompdump` behind
their back; `TERM=dumb` disables ZLE entirely and with it the whole completion system.
`LISTMAX` has to be large and `list-prompt` must *not* be set: with the pager on, a
24-row pty stops after 23 of git's 141 subcommands and ends `At Top: Hit TAB for more`,
which reads as a short but successful answer and is worse than an obvious failure.

Synchronisation is the actual problem, and it decided the design. **ZLE flushes the
completion display when the widget returns**, so a marker printed from inside the
completing widget lands *before* the candidates and the first version read back an empty
listing every time. The terminator therefore has to be a second keystroke rather than a
second statement. The same flush hands the opening edge over for free, which is why the
answer is what lies between two markers rather than what follows a row that looked like
the echo — an echo wider than the pty wraps, zsh's wrap workaround inserts a space, and a
search for the typed text then finds it nowhere. In front of all of that is a race that
is fatal on macOS rather than flaky: until ZLE takes the tty into raw mode the line
discipline still owns the control characters, and `^T` is `VSTATUS` there, so the kernel
eats it and prints `load: … cmd: zsh` where the candidates should be. The driver sends a
bare `^G` first and waits for the marker it prints, which is proof ZLE is running.
`git_commit_dash_returns_the_flags_the_users_own_compsys_knows` and
`a_command_line_wider_than_the_pty_still_returns_the_flags_the_shell_offered` are run
against a real zsh on a real pty.

**`--help` parsing exists and is off, and the setting says what turning it on means
rather than describing a feature.** Learning that `mytool` takes `--dry-run` means
*running* `mytool`, and Tervin has no way to know what that program does before it does
it. So `shell-integration/src/help_parse.rs` is built around one question — did anything
execute? — and the answer is readable from outside. `HelpParsing` is a type rather than a
`bool`, a decision that cannot be defaulted into a call by an argument that was already
there; the parser itself is a pure function over captured text that runs nothing; and the
one function that starts a process reports that it did not far more often than it does.
What runs is `<program> --help` and nothing
else: never `-h`, which is `--human-readable` on `df`, `du` and `ls`; nothing else the
user typed is passed, so a half-typed `rm -rf / -` runs `rm --help` and cannot run
anything else; there is no shell in the path; and a command word containing a path
separator is refused outright. The answer carries the name of the binary that was
started, so nothing downstream can present a program's own account of itself as something
the user's completion system knew. Output is bounded twice and both bounds have fired:
BSD `yes --help` prints `--help` for ever.
`nothing_is_executed_while_the_setting_is_off`,
`a_command_the_shell_answered_is_never_executed` and
`a_program_that_writes_without_end_is_cut_off_rather_than_waited_out` are the three
claims that matter here.

## Configuration a person edits by hand is watched, and keeps the last good value

Three files are read at startup and are meant to be opened in an editor: `agents.toml`
(agent profiles), `terminals.toml` (terminal profiles) and `mcp.json`. An edit that
changes nothing until the next launch is close enough to not having the file, so
`tervin-app/src/config_watch.rs` stats all three every 400ms.

The difficulty is not noticing the change. `ProfileConfig::load` answers a malformed
file with a bootstrap and `McpConfig::load` with an empty set, which is right at
startup, where there is nothing else to run with, and wrong on reload: a text editor is
*always* half-typed between keystrokes, so those semantics would replace a working
configuration with a default at the moment someone saved. The reload path goes through
`read`, which has no fallback at all, and a parse failure leaves the live value exactly
where it is and says so.

**What each file's reload delivers is different, and the difference is stated rather
than smoothed over.** `agents.toml` is held in `AppState::profiles`, so replacing it
changes the picker and the next Thread immediately. `terminals.toml` is held the same
way and reaches the *next* pane: a running pane is a process that was already started
with a program, a directory and an environment, and nothing can reach back into it.
`mcp.json` is held nowhere — every ACP session re-reads it — so what the watch adds
there is only *when* the user learns the file is broken, at the save rather than when a
session later turns out to have no tools.

**Two of those three hold something called a profile, and they are different things.**
`agent-runtime`'s profile names one install or account of an *agent* — which `claude`
binary runs, under which credentials — and `session-manager/src/terminal_profile.rs`
names one *terminal*: a program, its arguments, a directory, an environment and an
appearance, ready to open in a pane. Its `program` is an `Option`, and `None` means "the
user's login shell, resolved at launch" rather than the path `$SHELL` had when the
profile was saved — a shell that moves between `/usr/bin` and Homebrew would otherwise
leave the profile pointing at a binary that is gone, and the failure would arrive as a
pane that will not open. The one restriction that costs is refused out loud rather than
dropped: arguments need a program to belong to.

Its `env` is the mirror image of
[`LaunchConfig.env`](#launchconfigenv-uses-empty-values-as-removals) and the two are easy
to confuse, because both are `(name, value)` lists reaching a child process. A terminal
profile's pairs are *additions* on top of the environment Tervin inherited, so `FOO = ""`
sets `FOO` to the empty string and nothing here removes a variable at all. A terminal
profile has no removals to spell, so it does not spell one. The file is written
owner-only for the reason `agents.toml` and `mcp.json` are: `env` is exactly where
somebody puts an API token by hand.

A poll rather than a kernel watch, because `FSEvents`/`inotify` is a new dependency and
a per-platform surface bought to be woken sooner about a change a person is about to
look at. The comparison is modification time *and* length, since a filesystem that
rounds mtimes to the second reports two saves a few hundred milliseconds apart as one.
`tervin-app/tests/config_reload.rs` drives this over a real `AppState` and a real
config directory with `HOME` pointed somewhere disposable, and asserts the live
profiles are byte-identical after a malformed save rather than merely that something
was reported.

## The files the panel has open are watched; the tree is not

`tervin-app/src/open_files.rs` is the second watcher, and the first thing to say about it
is what it is not. The file explorer refuses to watch a directory — its own comment and
the notice its Refresh control prints both say there is no file watching and no
auto-reveal — because a watcher on a repository is a permanent background cost for
something you look at occasionally, and rows that move while you are reading them are
worse than rows a few seconds old. **That decision is about the tree and it stands.**
Nothing here is recursive, nothing here walks a directory, and the only thing it can make
move on screen is a line about the file you already have open.

The gap it closes is a real one. `fs_write_text` compares the whole file against the
bytes the panel read and refuses a write over somebody else's edit — but that check runs
when Save is pressed, so ten minutes of typing against a file an agent rewrote in the
first thirty seconds ended in a refusal with all of that work behind it. The refusal is
right and stays; arriving at the end is the problem. Registration is explicit at both
ends — `fs_watch_open` on open, `fs_watch_close` on close — so the watch set is exactly
what is on screen, and it is bounded as well: a caller that stops closing files is
refused with a sentence rather than silently unwatched.

**A watch that could not be established is reported as not established.** `WatchedFile`
carries `watching: false` and the operating system's own sentence when the file could not
be stat-ed or read, and nothing is registered. The panel then knows the only protection
left is the check at Save, which is exactly as strong as it was before this module
existed. Nothing degrades quietly and nothing claims to be watching a file it is not.

What "changed" means here is what it means at Save: a SHA-256 of the bytes against the
digest of the text the caller passed in, so an event is *what is on disk is no longer
what you opened* and not "the mtime moved". A stamp comparison would have reported a
`touch`, or a formatter that rewrote a file with the bytes it already had, as a conflict
Save would then accept. The baseline is the caller's own copy and never a fresh read: a
read taken at registration would hash whatever is on disk at that instant, so a change
made between the panel's read and the registration would quietly become the baseline and
never be reported — the one failure the module exists to prevent, reintroduced by the
convenience of not passing the text. Tervin's own save moves that baseline with it, which
is why `save_project_text` exists beside `write_project_text` rather than inside the
command.

**Attribution is three answers and deliberately not one scale.** A file inside a checkout
`place_thread` cut names that Thread, because Tervin created that directory for it and
gave it to no other — a statement about the tree rather than a guess about the writer, so
the sentence names the checkout and stops there. A file in a directory a *running* Thread
shares says *may have*, because the user's own panes and every other sharing Thread write
to the same tree. A file nothing can be placed against is not attributed at all: an
unattributed change is as likely to be a `git checkout` in a pane as anything an agent
did. `AppState::thread_locations` is what makes the middle case answerable — `worktrees`
alone names only the isolated Threads and has to guess about the rest, which is why
`ThreadRuntime` now records the directory its Thread was started in.

`tervin-app/tests/open_file_watch.rs` drives all of it against real files, a real second
writer, a real `git worktree add` and the real save path;
`a_file_another_writer_changes_is_reported_while_it_is_still_open` and
`tervins_own_save_is_not_reported_as_somebody_elses_change` are the two halves that have
to hold together, and
`a_checkout_whose_thread_has_stopped_does_not_claim_that_thread_made_the_change` is the
attribution the honesty rule is most likely to lose.

### The text cap is an editor's number now

`MAX_TEXT_FILE` was a mebibyte, chosen when the panel rendered markdown and the largest
document in the repository was about 120 KB. The largest file in the tree is
`crates/tervin-app/src/commands.rs` at about 651 KB — within a factor of 1.6 of that cap
— so one crate's ordinary growth would have put the file this panel is most likely to be
pointed at out of reach. Four mebibytes admits every source file here six times over and
the generated files that sit beside source and are legitimately opened, and still refuses
a core dump, a database, a heap snapshot, a recording or a model checkpoint by size
alone, before a byte is read: those are orders of magnitude above the line rather than
just over it. What is *not* measured, and is written in the constant rather than implied,
is how a file near the cap behaves in the panel's `<textarea>`, which is handed its whole
value again on every keystroke — so the number is the point past which Tervin refuses,
not a promise about how everything under it feels to edit.

Over the cap is a refusal naming both figures and what can still be done, never a
truncation: truncating in an editor means saving part of a file over the whole of it. A
file that is not UTF-8 is refused by name for the same reason — a lossy decode
round-trips wrongly, and a wrong round trip through Save is data loss with a green tick
on it.

## Sessions that are not Tervin's: tmux, zellij, and a saved connection

Three ways into a session this process did not create, and they end in three different
places: a protocol Tervin speaks, a CLI Tervin calls, and a record Tervin stores. What
they share is that the far side is somebody else's program and Tervin may not claim to
know more about it than the far side actually said.

### tmux control mode is spoken, not reimplemented

`session-manager/src/tmux_control.rs` is the one deliberate exception to that crate's
"attach, do not reimplement" rule, and a narrow one. Tervin still runs the user's own
`tmux` binary — their config, their keybindings, their server — but speaks the
control-mode protocol (`tmux -C`) to it over pipes instead of rendering its screen into
a single pane, which is what lets a tmux window become a Tervin tab and a tmux pane a
Tervin split. The protocol is implemented; the multiplexer is not. What stage one covers
and what it does not is stated once, in the module's own `capability_for`, and shown to
the user verbatim. The wire format was established against a real tmux rather than from
documentation, which is why the module reads the stream as bytes and never as `String`
lines: `%output` octal-escapes bytes below 0x20 and the backslash, and everything else —
including raw non-UTF-8 — passes through untouched.

`tervin-app/src/tmux_cc.rs` is the other half of the same decision, and it exists so the
boundary above could stay where it is: `session-manager` speaks the protocol and knows
nothing about panes or tabs, and `tmux_cc` owns the live connections and the maps between
tmux's names and Tervin's — each tmux pane is minted a `PaneId` at attach, and
`AppState::pane_write`/`pane_resize`/`pane_close` ask this host *before* the PTY registry,
which is what lets a control-mode pane share the ordinary `pty_write` door instead of
growing a write path of its own. The router lives in `AppState` rather than in either
registry because neither may know the other exists. When the stream ends, the panes are
told control mode ended and nothing more — the `pane://supervisor-lost` honesty pattern,
because no process was observed exiting.

### zellij gets its CLI, because there is no protocol to speak

`session-manager/src/zellij.rs` is the section above with its central decision taken
away, and upstream is who took it. zellij has no control-mode equivalent — no
machine-readable protocol that streams pane output and layout events the way `tmux -C`
does — so the window-becomes-tab mapping has nothing to be built on. It can be claimed
and it cannot be spoken, which is why this module holds a capability where
`tmux_control.rs` holds a protocol.

The bound is therefore stated in zellij's name and not in Tervin's, and that is the
decision rather than the manners. "Tervin does not map zellij windows to tabs" names the
wrong party, reads as a backlog item, and does not survive the reader who asks when it
will be done. What is true is that there is nothing for such a mapping to speak, so the
note ends at "until zellij ships one", and
`the_stated_bound_is_zellijs_missing_protocol_and_not_a_tervin_limitation` holds the
subject of that clause where it belongs. The four `Located` arms are answered the way
`tmux_control::capability_for` documents at length and for the same reason: collapsing
an unproven absence into an established one told a user with a Homebrew install to go
and install one.

What zellij does offer from outside a session is its CLI, carried here as a `Verb` — new
tab, new pane, rename, go-to, and the two read verbs anything outside a session needs in
order to see what it did. `args_for` builds the argv and nothing else may. An audit row,
a gate and a spawn that each render "the same" command for themselves will drift, and
the drift stays invisible until the words that were approved and the words that ran are
different — the failure `ctl.rs` is built around further down. The verbs are proven
against a real zellij: `session-manager/tests/zellij.rs` stands up its own session inside
one tempdir that is both `TMPDIR` and `HOME`, because 0.44.3 keys the socket off the
first and the resurrection metadata off the second and was observed ignoring
`ZELLIJ_SOCK_DIR`; the client is given a PTY, since zellij's client refuses a pipe; and a
machine without zellij returns early. The tempdir is made under `/tmp` rather than in the
ambient one because the socket path is a `sockaddr_un` with 104 bytes for everything, and
from a per-user temp dir 0.44.3 refused every name with "session name must be less than 0
characters" — its budget arithmetic gone negative.

**A verb reaches a session through Tervin Rules or it does not reach one at all.** The
palette offers the four to a pane *Tervin opened* onto a session — `zellijSessionOf` reads
the name off the pane's own `LaunchSpec` rather than asking zellij — and `runZellijVerb`
is the single caller of the actuator: it asks the host to render the line, puts that line
through `rules_evaluate` as a user action, waits for the sheet when one is required, and
calls `zellij_action` only on a final allow. The command is rendered once, on the host,
from the same argv the spawn uses, so what is approved and what runs cannot be two
different sentences. That route is also why the capability note names the verbs now and
did not before: the code existing was never the thing that made the claim true.

"A pane Tervin opened" and not "a pane attached to a session", which is what the note said
first and is a different set. Typing `zellij attach work` at a Tervin prompt gets you a
pane every bit as attached and no rows at all: that pane's `program` is the shell, what is
running inside it is bytes on a PTY, and reading a session name out of those would be a
guess about somebody else's screen — a row aimed at the wrong session being worse than no
row. So the note names the route, and tells the reader to open the session from
Connections instead.

What that gate is worth today is smaller than the paragraph above sounds, and is written
here rather than left to be discovered. **The audit records none of it.**
`evaluate_action` writes its `requested` and `decided` rows only for a trigger — a person
is present and can see the answer, an unattended actor is not — and a `zellij action` line
classifies `Low` with no shipped rule naming zellij, so the usual decision is `Allow` and
nothing is written anywhere. What *is* recorded is a decision somebody took:
`resolve_request` writes that row when a held request is answered.

**A sheet can be raised for one of these rows, and the way it happens is unobvious.** The
shipped `RequireApproval` rules are unanchored patterns read against the whole line
(`policy.rs` step 2), and a tab name is part of the line — so renaming a tab to
`git push --force` is held, under the "Force push" rule's own sentence, for an action that
talks to a local socket and pushes nothing. `commands::tests::zellij_gate` pins both that
and the shape of the sheet it produces: the risk chip says **low** because `risk` is still
the classifier's, while the reason says "Overwrites history on the remote." Reading inside
a quoted argument is deliberate and stays — `sh -c 'git push --force'` has to be caught
and is the same shape — and over-matching fails towards asking, which is the right
direction. What is documented rather than fixed is that the sentence on that sheet
describes the phrase and not the rename; the palette's rename box says so before the name
is typed.

So the claim the route earns is that the line judged is the line run and that the deny,
denied-at-the-sheet, edited-command and word-we-do-not-know paths each send nothing. All
four are exercised in `palette.zellij.dom.test.tsx`, together with an approval that
arrives from the macOS banner rather than from the sheet. The half that needs a person
and a real session has not been driven.

A zellij pane is the one consent case in the interface where a picker's own safeguard —
the line landing at your prompt, where you can read it — is unavailable, because there is
no Tervin prompt inside somebody else's client. The consent moves to the gate, over one
host-rendered command that is never composed from pane state, and `CommandPalette.tsx`
carries that argument at the rows rather than leaving it to be inferred.

### A zellij layout is geometry, and geometry is portable

`session-manager/src/zellij_layout.rs` reads a KDL layout file into a pane tree. It is
the one zellij route that never touches zellij: a layout is the artefact zellij users
commit and share, and what Tervin takes from one is the arrangement — tabs, splits,
fractions and directories — opened as Tervin's own local panes, with Blocks, the shell
hook and everything else a pane opened by hand has. Emulating zellij was never on the
table; reading the part of the file that means the same thing in any terminal is.

Two decisions carry the module. The first is that the tree crosses IPC in
`ui/src/lib/panes.ts`'s own vocabulary — `row`/`column`, a `type` tag, one fraction per
child — so that no translation step stands between the parser and the tree the window
draws. A translation step is exactly where a pair like row/column gets one arm swapped,
and a swapped arm draws a plausible layout that is not the file's; the mapping is
counter-intuitive enough to invite that, since zellij's `split_direction="vertical"`
describes the *divider* and produces panes side by side. The second is that everything in
the file that is not geometry is either named in a note or refused by name. A plugin
pane, a floating pane, a swap layout and an absolute `size=5` each come back as a
sentence; a `pane_template` refuses the whole file, because expanding one is running
zellij's layout engine and a reader that guessed would produce a shape the user never
wrote. That refusal names the route that does work — import what `zellij action
dump-layout` writes, which arrives fully expanded — and that route was observed rather
than assumed.

The window's half is `openZellijLayout`, which builds each tab through `fromShape` in
`panes.ts`: the one way to build a tree from outside that module, and the only place its
two invariants are restored. Building the nesting out of `splitPane` calls would have
flattened the file's real shape, because that operation splits a *leaf* and a tab whose
root is a column of two rows has no leaf to split at the top. A command a layout carries
is typed at its pane's prompt and never submitted — the layouts rule, applied to a file
that arrives with a `git clone`.

### A saved connection is stored, and a row this version cannot read survives the write

`session-manager`'s discovery keeps nothing: `Connections::discover` re-reads
`~/.ssh/config`, `/etc/shells`, tmux, zellij and `/dev` on every call, which is right for a
list of what exists on the machine and useless for a list of what the user chose to keep.
So a named connection is the first thing in that crate Tervin has to remember, and
`tervin-app/src/connection_profiles.rs` is where it goes: the workspace database's
key-value table, the one behind `settings_get`/`settings_set`, rather than a fourth config
file to find, migrate and explain. What is stored is an id, a label, a kind and a
directory. No host, user, port or credential is copied, because `ssh` re-reads the same
config and a copy taken at save time diverges the moment a `Match` block applies. The
launch spec on a row is resolved on read, so the row previews the command the current
config produces rather than one from whenever it was saved.

**The stored value is parsed one element at a time, and a row that fails is carried through
the next write untouched.** The obvious implementation reads `Vec<ConnectionProfile>` and
writes back what it read, which silently deletes anything it did not understand — written
by a later version, or hand-edited — the first time somebody renames an unrelated profile.
That is "do not drop what you cannot classify" applied to storage rather than to events,
and it is the same answer: the row is kept, and `SavedConnections::unreadable` carries one
sentence per row that did not parse, rendered verbatim. A stored connection that has
stopped working is exactly the thing a user would otherwise notice only by its absence.

## The project's `.tervin/` is somebody else's text

The three files above are ones the user wrote on their own machine. `.tervin/` is not.
It is committed to the repository — that is the entire point of it, because the synced
half of a hosted equivalent is refused and git is the answer offered instead — so it
arrives with `git clone`, from whoever wrote it, and every file
in it is a command line. The boundary is therefore drawn around the directory rather
than around any one surface that reads it.

**Discovery cannot run or write anything, structurally rather than carefully.**
`block-engine/src/workspace_dir.rs` walks `.tervin/{workflows/*.yaml, notebooks/*.md,
commands.toml, layouts/*.json}` from a root passed in as an argument and returns plain
values; `workflow.rs` parses Warp's published format field for field, plus Tervin's own
`steps:` for the multi-step case Warp's format cannot express; `notebook.rs` parses a
markdown document in which a fence is a cell only when its info string carries the token
`tervin`, because a repository's markdown is full of fences that are examples. None of
the three has a write path or a process route, and
`no_route_here_writes_or_runs_anything` scans the shipped half of all three and fails the
build if one appears. That guard was checked the only way such a guard can be: by
injecting `std::process::Command::new` into `discover` and watching it go red.

Bounds exist because the input is somebody else's: 512 members, 256 KiB per member
checked from the directory entry so an enormous file is *named* without being read, and
four levels of nesting. Hitting one sets `truncated` rather than presenting a partial
listing as complete, and an over-cap file is reported as over-cap with both numbers
rather than omitted. Directory symlinks are not followed, because a cloned repository
can link to `/`. The YAML parser underneath is `serde_norway`, whose transitive
`unsafe-libyaml-norway` means the code reading a cloned repository's files is not
memory-safe Rust; that is written down beside the dependency in `Cargo.toml` rather than
left to be discovered.

**Consent is recorded over a digest, not as a flag.** `Workspace::digest` is a SHA-256
over each member's name and its own bytes — or, for a file that could not be used, the
sentence saying why — every field length-prefixed so a file named `ab` beside one named
`c` cannot feed the hasher what `a` beside `bc` does. It is computed inside the same read
that produced the listing, so the fingerprint is of the bytes the user was shown. It covers file *contents* rather than parsed documents on
purpose: a notebook's fenced commands and a layout's panes are not parsed at that stage
and would otherwise be free to change under an answer. A cheap hash would do if the input
were the user's own; it is not, so a collision found by the person who wrote the workflow
would let a rewritten one inherit an answer.

The states are `unasked`, `given` and `stale`, and there is deliberately no `declined`:
withdrawal deletes the row, because "never asked" and "taken back" have to lead to the
same place. An unreadable record reads as `unasked`, which errs toward asking twice
rather than toward approving bytes nobody vouched for. A `git pull` that rewrites a
workflow therefore reads as `stale` and is refused exactly like never having been asked.

**The gate is on submission, not on reading.** `workflow_plan` and `notebook_plan` — the
routes that turn a committed file into the exact lines a run would submit — refuse with
`workspace_not_enabled` until consent is on record for the directory *as it is now*.
`notebook_open` and both export commands are ungated, and the line between them is the
one worth keeping: consent gates a committed command line reaching a prompt, and reading
a document, or copying a file the user can already open, is not that.

**A path from the UI is matched, never joined.** `workflow_plan`'s `path` is compared
against what discovery found rather than resolved against the filesystem, so
`../../../etc/passwd`, a notebook and a workflow that did not parse are all
`no_such_workflow` rather than traversals to catch. `notebook_save` is the one write
route and the one path that cannot be matched against a listing, so it is checked
component by component. What none of this is: containment of a webview that can call
`pty_write` anyway. What it removes is a path where a cloned directory's contents reach a
shell with nobody having read them.

**A notebook's output is never in the notebook.** The file is committed, and output
routinely carries a token, an internal hostname and somebody's home directory. A run is
recorded as a `tervin-run` fence holding a Block id, a time, an exit code, a status and
the command; the output resolves through the Blocks store, where `history_set_retention`
already governs its lifetime. A reference the store cannot resolve is reported as
unresolved and never as "aged out" — retention dropping an id and a reference arriving
with somebody else's commit are indistinguishable from here. Export is where output may
be written into a document, and the sentence saying so goes *in the exported file*, not
only in the window that made it, because the file outlives the window.

Two consequences elsewhere. `.tervin/` is invisible to the file index by construction —
`file-index` builds its walker with `.hidden(true)` — so the palette's workflow and
notebook rows read the discovery listing rather than search results, and a query aimed at
the index would come back empty without saying why. And a layout in `.tervin/` is JSON
rather than TOML, because a launch configuration *is* a `SessionSnapshot` and re-encoding
it would need a second Rust implementation of the pane tree; Rust reads only the
identifying header from one — id, name, version, saved-at, pane count — so `block-engine`
never acquires an opinion about what a pane is.

## Compiling is not running, and one enum says which

`tervin-core/src/platform/` answers two questions that used to be answered separately:
*which machine is this*, and *what is it honest to claim here*.

There were two `Platform` enums before it. The one in `macos.rs` had two arms — macOS, and
a string for everywhere else — because the only thing that file needed to know was whether
it was on a Mac. That is the wrong shape for a second caller: a control socket does not
want "not macOS", it wants to know whether it is a Unix socket or a named pipe, and two
enums for one question is how a build ends up believing it is on Linux for one decision and
merely not-macOS for another. There is one now, with named arms and an `Other` that keeps
anything unlisted from being rounded to the nearest neighbour.

**The honest half is `exercised`, and it is a fact about people rather than about code.**
Tervin compiles for any Unix and has been run on one platform. A pseudo-terminal layer with
no macOS-specific assumptions will very likely work on Linux, and *very likely* is not what
`Supported` means anywhere else in this codebase — it means something was observed working.
So on a platform nobody has run, **nothing reaches `Supported`**, however portable the
implementation plainly is. Flipping a platform to exercised is a claim somebody makes in a
commit with their name on it, not a consequence of the code building.

That is the honesty rule applied to the largest claim the product could make. It also
turns the Linux and Windows work into something that can be done honestly: a row moves when
somebody runs it, and the table says what is missing and what stands in for it in the
meantime — ConPTY for the pseudo-terminal, a named pipe with a security descriptor for the
socket, Windows Hello for Touch ID, WSL for tmux and zellij.

### Three traits, and what a trait is not

The table is what a reader is told. `platform/pty.rs`, `platform/control_socket.rs` and
`platform/biometrics.rs` are the same three answers written as the shape a port has to
fill, and `PlatformCapabilities` is the pair held together: three levels, taken from the
same three functions the rows are built from, so the trait a contributor implements and
the row a user reads cannot drift apart.

**Three rather than seven, and the cut is not arbitrary.** A window close, a
notification, a multiplexer and a shell hook all degrade to a sentence Tervin can say
plainly while still being a terminal — the four of them are rows and stay rows. The other
three cannot be routed around. A pane with no pseudo-terminal is not a terminal at all; a
control socket with the wrong access control is a security claim rather than a missing
feature, because the thing on the far side of it can answer a permission gate; and a
biometric gate that cannot ask has to refuse rather than pass, which means "cannot ask"
has to be a value somebody can hold.

Each trait is implemented today by the one implementation there is —
`terminal-core`'s `PtySession`, `tervin-app`'s `CtlServer`, and `macos.rs`'s
`touch_id::platform::Device` in both of its arms. Writing them against existing code is
the only way to find out whether the seam is in the right place, and it did find one
thing worth knowing: all six `Pty` methods fit `PtySession` unchanged. A seam that had
needed the session to grow a method would have been a seam drawn somewhere else.

**A trait is structure and never a claim.** Nothing about writing ConPTY's shape down
moves Windows one level, `Platform::exercised` is untouched, and
`writing_the_traits_down_did_not_upgrade_a_single_claim` is the test that says so — every
seam on a platform nobody has run is still short of `Supported`. A description of a port
is not a port. What the traits buy is that the second implementation is a file somebody
fills in rather than a `#[cfg]` fork inside `terminal-core::pty`, and the arm that is not
built is the arm nobody reads.

Two of the three have an obligation a test holds rather than a shape a compiler holds.
`the_socket_reports_the_access_control_it_actually_applied` stats the socket and its
directory and compares them with what `ControlSocket::access_control` returns, because
those numbers are constants and a constant is a claim; a Windows implementation owes the
same of its security descriptor. And `Biometrics` is deliberately *not*
`macos::touch_id::Sensor`: that trait is the injection point, with the single method a
test double may answer, and this one is the platform seam with both — a Settings row
claiming a machine has a sensor because a double said so is the fake feature parity the
whole section exists to avoid.

### Windows has boundaries and nothing behind them

Worth stating plainly, because three traits with a Windows arm described in every one of
their doc comments is exactly the shape of work that gets read as a port in progress. It
is not one. **Nothing in this repository runs on Windows, nothing is being written to, and
`platform/mod.rs` still says the application does not start there** — the pseudo-terminal row
is `Unsupported`, and every pane depends on it.

What the traits buy is that the work is now four separable pieces with a named shape each,
rather than one large unscoped thing:

- **ConPTY behind `Pty`.** `CreatePseudoConsole` and a pipe pair, driven by a reader
  thread pushing into the same sink. This is the one that decides whether the application
  starts at all.
- **A named pipe behind `ControlSocket`.** Not a port of the ctl server: the listener, the
  bounded line read, the verb table and the audit row are already portable. What is
  Windows' is the address and the access control, which is a security descriptor rather
  than two sets of mode bits — a different object, granted to a different set of
  principals, with a different failure mode when it is wrong. Guessing at the translation
  would be guessing about who can connect, and the thing on the far side answers permission
  gates.
- **Windows Hello behind `Biometrics`.** `UserConsentVerifier`, whose availability and
  three-way verdict already match the trait's shape — Hello refuses, is cancelled and is
  unavailable in the same three ways Touch ID does.
- **A Job Object where a process group is.** The only one of the four with no trait,
  because it is not a seam: `Pty::kill` promises only that the child was *asked* to end,
  and on Unix that is a signal to a process group a process may catch. Windows' equivalent
  ends a Job Object, which is a different guarantee, and the honest place for that
  difference is the sentence on `kill` rather than a fifth trait nobody could implement
  separately.

Each is weeks rather than days, and none has been started.

### The one decision a Linux build takes for you, and where it says so

`tervin-app/src/linux.rs`. macOS hands Tauri a `WKWebView` and there is nothing to
configure; Linux hands it WebKitGTK, whose DMA-BUF renderer draws **a blank window**
— not a slow one, nothing at all — on a machine running NVIDIA's proprietary driver.
`WEBKIT_DISABLE_DMABUF_RENDERER=1` turns that renderer off, and a person looking at an
empty window has no way to guess that an environment variable is the fix.

So Tervin looks, at the top of `run` and before any thread exists to race the write: the
markers are `/proc/driver/nvidia/version` and `/sys/module/nvidia/version`, files the
proprietary module creates and `nouveau` does not. It is in Rust rather than in each
package's launcher because four launchers are four copies of one decision, three of them
exercised only by whoever installs that format and none of them covering `cargo run`.

Two things about it are the honesty rule rather than the feature. **A value you set is
never overwritten**, in either direction — `1` because your machine needs it for a reason
Tervin cannot see, or `0` because you want the fast path — and *"the user already answered"*
is the first branch rather than the last. And `Nvidia` has three arms, not two: a container
with neither `/proc` nor `/sys` mounted answers "no marker" to every question ever put to
it, and reporting that as *no NVIDIA here* would be stating a hardware fact nothing
established. `Unreadable` changes nothing and names the variable in the log, which is the
same distinction `binaries::Located` draws between `Unproven` and `NotInstalled`.

The `webview_rendering` row in `platform/mod.rs` is where that is said out loud. A decision
taken on the user's behalf about how their window is drawn belongs in the table whether or
not anybody would otherwise notice it, and the row is `Partial` on Linux for the reason
every row there is: nobody has run it.

## Tervin as an MCP server, and the page it had to argue with

`tervin-app/src/mcp_server.rs` hands an agent the ledger over stdio. It exists because an
agent working in a repository has what it read a moment ago and what it was told, and does
not have what *actually happened* — which commands ran, which failed, what a gate refused.
Tervin has all of that and had no way to pass any of it on except a person copying it into
a prompt.

**`EXTENSIBILITY.md` refuses a plugin API and states a four-condition bar for revisiting an
out-of-process one. This is written against that page rather than around it**, and the
conditions are met: MCP is a published protocol Tervin does not own and cannot quietly
change, which is the condition nothing had met before — the stability promise is somebody
else's. It runs in a separate process over stdio. It draws no chrome. And every answer is
attributed in the Ledger as an external actor, which is the third condition met literally:
an outside caller is a named actor there and never the user, because a process on the far
end of a pipe cannot prove who it is — only that it runs as this user.

**Every tool is read-only, and that is the design rather than the first slice.** It keeps
the whole surface on one side of the gate: nothing to classify, nothing to approve, and no
route from a misbehaving client to a shell. A gated *action* over MCP is a separate
argument to have with the same page, and the shape that argument has to take is the page's
own growth path — *more verbs on the socket, each added one at a time, because each is a
permanent promise.*

**It is off by default, and by its own switch rather than `ctl`'s.** Turning on external
control — a socket that can type at a prompt — and turning on the handing of history to an
agent are two different decisions, and a user who made the first must not discover they had
made the second.

What it will not send is the egress rule in code rather than in review: no command output,
no file contents, no environment. A ledger row is a fact about the machine's history rather
than its contents. Rows are built field by field instead of derived, because a
`#[derive(Serialize)]` sends whatever the struct grows next, and the next field added to a
ledger row will not be chosen with a model's context in mind.

The one thing it states rather than leaves to be inferred is whether a gate was real. A
client that had to know the gate vocabulary to work that out would eventually guess, and
"was anything actually stopping this" is the one thing an agent must not get wrong about
Tervin.

## The ledger is a table nothing may change

`block-engine/src/run.rs` holds what a Run is and how it is sealed; `tervin-app/src/ledger.rs`
holds the narrower question of **when Tervin knows enough to write one**. They are separate
because the first has no opinion about Tervin and the second is nothing but opinion — every
function in it is an argument about what can honestly be claimed from what was observed.

A Run is one thing that ran, with three fields nothing else in the tree carries together:
**who** asked, **whether the gate was real**, and a position in a hash chain. It is not a
second copy of a Block — a command Run points at the `blocks` row holding its output, and
`blocks` remains the mutable, in-flight view. The two have different lifetimes, which is
why they are different tables.

**A row is written once, at the moment the outcome is known, and never updated.** That
follows from the chain rather than being a preference: a row written when a command started
and updated when it finished would break every seal after it. The cost is that work in
flight is not in the ledger, which is the honest shape — "what is running now" is a
question about live state, and the fleet view owns it.

There are exactly two moments where an outcome becomes known: a Block finishing, and a gate
refusing. A refusal is *in* the ledger rather than absent from it, because a record only of
what executed would be a record with the refusals edited out, and "an agent asked to do this
and was told no" is what somebody opens the ledger to find.

**Append-only is a mechanism, not a promise.** Two SQLite triggers abort any `UPDATE` or
`DELETE` on `runs` with a sentence. Every other table in the schema is append-only by
convention and the convention is enforced by nobody; a future `UPDATE` would compile, read
like every other write in the crate, and silently break every seal after the row it touched
— surfacing as a ledger that reports itself broken, which reads as tampering. The triggers
are not a security boundary and must never be described as one: anything that can write the
file can drop them. They defend the chain against Tervin's own future code, which is the
realistic threat to it.

**Tamper-evident, not signed, and the distinction is load-bearing.** An intact result means
the file has not been edited by something that did not know how. It proves nothing against a
determined local attacker, because that attacker can recompute the whole chain. Signing would
need somewhere to keep a key and there is nowhere honest to put one in an application that
ships unsigned — `SECURITY.md` carries why it does. Nothing in Tervin may describe an export
from the ledger as signed until that changes.

The gate on a command Run is read back out of the `audit` table, where the arbiter already
wrote it, rather than kept in a second place that could disagree with the first. When no
audit row is found the Run says `Ungated` — "no rule asked" — which is exactly true for a
command a person typed and is the weakest thing that can be said about anything else. That
direction is deliberate: a ledger that occasionally understates its own involvement is
recoverable, and one that overstates it is the whole product broken.

### An under-claim is still a false sentence, and there were two keys' worth of them

`Store::gate_for` keys on a **Thread**, which is what an agent's command has. A trigger's
command and a `send-text --submit` arriving over the control socket have none: both are
gated by the same arbiter, both write the same `requested`/`decided` pair, and both write
it with `thread_id` NULL. So an enforceable rule would hold a trigger's `cargo fmt`, allow
it, record that it had — and the Run said `Ungated`, *no rule asked about this*, with the
decision sitting three columns away in the same table. Nothing could ask for it.

`Store::gate_of_decision` is the second key, and it is the **row's own id**, kept by
whichever dispatcher wrote it and carried on the origin until the ledger claims it. The
narrowness is the argument. Two decisions about one command line are ordinary — two panes,
two directories, two rules — so a key made of the action text and a window cannot tell them
apart, and the pair it confuses is an `allowed` and a `denied`. Reporting `EnforcedDeny`
beside a command that ran, or `EnforcedAllow` beside one nothing let through, is a
confident wrong verdict in the one table the product asks to be believed about;
`two_decisions_about_one_command_line_do_not_cross_onto_each_others_rows` is that case.

**The origin carries a pointer and never a verdict.** The gate a Run reports is still read
out of the arbiter's own row at the moment the row is written, so the queue cannot become a
second opinion about what was allowed — it says only which row to believe. What bounds it
is what bounds every other claim there: a dispatch is matched in the pane its bytes went
to, spent once, and inside five seconds, so a person retyping the command a trigger just
ran gets `human` *and* `Ungated`, with the trigger's allow still in the audit table under
that byte-identical line.

Every way of failing to find a decision lands back on `Ungated`: a dispatch whose audit
write failed carries no id, an id naming the `requested` half of a pair has no verdict in
it, and a row from a build that spelled the decision differently parses as nothing. None of
those is a licence to say a gate ran, and `Gate::Observed` still has no producer anywhere —
it is what the enum reserves for an action Tervin watched and could not have stopped, and
inventing one to fill the arm would be the claim this whole section exists to prevent.

### There is no under-claiming direction for a name

That safeguard is about the **gate**, and it never covered the **actor**. `Ungated` on
something Tervin did gate says less than the truth and can be corrected later; `human` on a
command a trigger dispatched says something else entirely — *a person at a prompt in this
window* — about work nobody was present for. A row may under-claim. It may not
mis-attribute.

A Block carries a `thread_id` when an agent ran it and carries nothing when anything else
did, so the ledger had two answers where there are four actors, and gave `human` to a
trigger's command and to a `send-text --submit` arriving over the control socket alike.
`Actor::Trigger` had no producer anywhere in the workspace, while `LedgerSurface`'s
`whoRan` carried an arm for it and the *Not you* filter offered to find it.

`tervin-app/src/origin.rs` is the missing half of that join, and it is a sibling of
`trigger_capture.rs` rather than a new mechanism: a bounded in-memory queue written by the
thing that dispatched and drained by the thread that writes the ledger row. **It is not a
second copy of the audit trail.** The actor *is* in the `audit` table, and it cannot come
from there for two reasons — a claim has to be consumed and that table is append-only by
contract, and the actor it stores is a rendered sentence (`trigger “Rust error”`) that a
structured `Actor` could only be *parsed* back out of, which is guessing at a format.

**The hazard is the join, not the queue.** A trigger dispatching `pnpm build` and a person
typing `pnpm build` a moment later are the same string, and filing the second under the
first's name would be a worse defect than the wrong default it replaces. So a claim
requires all of: no Thread on the Block, the same command line, the same directory, the
pane the bytes were written to, a start inside five seconds of the dispatch, and nothing
having claimed it already. Any one of them failing leaves the row `human`, which is what it
was for all of them before.
`a_person_running_the_same_command_after_a_trigger_did_is_still_the_person` is the claim
that matters most, and
`a_command_the_socket_submitted_is_recorded_in_the_ledger_as_the_tool_and_not_as_the_user`
drives the other half over a real socket into a real shell.

**An allow is not a dispatch, and that distinction is the whole safeguard.** `evaluate_action`
is the gate, and between it and a pty is a whole renderer: `lib/steprunner.ts` re-checks
that the line is still one command, that the pane is still observed and that the run has
not been cancelled — all *after* the answer — and any of those ends the run with nothing
written. An origin filed on the strength of the allow then sits there with a trigger's name
on it waiting for the command the user runs themselves, which is the ordinary thing to do
after watching a trigger propose one. That is a person's command under something else's
name: the failure this whole section exists to prevent, arriving through the fix for it.

So an origin is born **gated** — not claimable by anything, at any age — and only a write to
a pane promotes it to **dispatched**. `ctl::send_text` is born dispatched because it writes
the pane itself and files only when the write returns `Ok`; a trigger is promoted by
`pty_write`, the single door every renderer-side write goes through. What tells that write
apart from somebody typing is an invariant CLAUDE.md already states — *"`steprunner` appends
the carriage return; nothing else in `ui/src` does"* — so a person's Return is one byte with
no command attached and a submitted step is the whole line and its return in one write. The
promotion also supplies the pane, which is the narrowing a trigger's dispatch could not
otherwise have: `rules_evaluate` is not told one.

**What that leaves, which is written here rather than left to be found.** Three things, each
bounded by the window, by the pane and by consumption, and none of them zero. A person
typing the byte-identical line *at that same prompt* inside the window — into the gap
between the write and the shell announcing it, where type-ahead lands behind the dispatch
rather than in front of it. Another single write of exactly that line arriving before the
dispatch's own: a paste of the command with a trailing newline, or a `.tervin/` workflow
step that is the same line in the same directory, which asks the gate as the user and so
leaves no origin of its own to take. And two triggers proposing one line in one directory
whose writes land in the opposite order to their gates, which swaps their two names — both
rows still say a trigger ran it, and neither names a person or an agent. Nothing on this
path may be described as attribution that cannot be wrong.

### The third unattended route is a person, and that is the answer

A `.tervin/` workflow or notebook step asks Tervin Rules as `ActionContext::user`, so its
Run is `human`. That is a decision rather than a default, and the argument for it is worth
more than the line of code it does not become.

**A step is the one thing in `ui/src` allowed to press Return, and the reason it is
allowed is the reason it is the user.** CLAUDE.md's invariant — *"`steprunner` appends the
carriage return; nothing else in `ui/src` does"* — is not a licence handed to that module.
It is the conclusion of an argument about consent: a picker's safeguard is reading the line
at your own prompt, a sequence's second step is meaningless until the first has run, so the
consent moves earlier and is given over every line at once, in a surface that lists them.
An actor is the answer to *who is asking*. The person who read that list and pressed Run is
who is asking for step three.

**Every route in is that press, and it was checked rather than assumed.** Four call sites
reach `startStepRun`: `Workflows.tsx`, `Notebook.tsx` and `TasksSurface.tsx`, each a button
under a listed sequence, and `lib/triggers.ts`, which is the one caller with nobody at the
keyboard and the one that sets `trigger`. Nothing else starts one. A trigger's own
vocabulary cannot reach a committed sequence — `TriggerAction` is `Highlight`, `Notify`,
`Capture`, `Run { command }` and `StartThread`, and `Run` carries a command line rather
than a workflow's name. The palette's workflow and notebook rows open the surface. And the
verb that looks most like the exception is the strongest case for the rule: AppleScript's
`run workflow` resolves a name and *opens that workflow's consent surface*, submitting
nothing, because — as `macos.rs` puts it — a verb that ran around the surface would be the
one dishonest form of the feature.

**The person is present while it runs, which is this codebase's own test for the
question.** `evaluate_action` wrote its audit pair only for an actor that was not the user,
and the reason it gave for the asymmetry was that *a person putting a command to the gate
is present and can see the answer on screen*. A step passes that test. A request raised at
step three opens the approval sheet and `waitForAnswer` is deliberately untimed because
there is somebody on the other end; a denial halts the sequence and says so in the rail;
every transition is reported into the store. A trigger fails it, which is why a trigger's
rows are the only record its command was ever proposed. A step's rows exist for a different
reason and were added later — see *What the answer cost* below — and being present for the
answer is still why the actor is who it is.

**What was considered and declined.** A fifth `Actor` arm — `Workflow { name }` — is the
shape this looks like it wants, and it is the thing this repository declines. `Actor` is
documented as *the same four actors `rules_engine::ActionContext` already distinguishes*,
because a ledger that grouped them differently from the gate that classified them would
answer "who did this" in a vocabulary the decision was never taken in; so an arm here means
an arm there, and there is no fifth *kind* of asker to add — there is a person using a
tool. `External { tool: "workflow release.yaml" }` is worse rather than cheaper: that arm
means a process outside Tervin, and its `tool` is documented as a self-report from
something a socket cannot identify, where this is Tervin's own renderer acting on a click
it watched. Recording *which* sequence beside a `human` actor is the honest version of the
impulse and it has nowhere to go: a `Run` has `intent`, `cwd` and a `thread_id`, and a new
field changes the sealed canonical form of every row ever written.

**What the answer cost.** Because a step asks as the user, `evaluate_action` wrote no
audit row for it, so its Run carried `Gate::Ungated` — *no rule asked about this* — beside
a command Tervin held and enforceably allowed. An under-claim is still a false sentence in
the one table this product asks to be believed about, so the pair is written for a step
now, and the origin it leaves carries the id to the Run:
`PendingOrigins::gated_for_a_step`, the third caller of machinery
`Store::gate_of_decision` already had. **The actor did not move with it, and that is the
whole shape of the change:** that origin names `Actor::Human`, which is the value
`ledger::actor_of` reaches for a Block nothing claimed at all, so a step's claim can only
agree with the answer this section argued for. Actor and Gate are two columns and this
changed one.

**What it is not is "the user path now writes audit rows".** The distinction
`commands::Asker` draws is not who is asking — two of its three arms ask as `user` — but
whether Tervin writes bytes into a pane if the answer is yes, because that is what decides
whether there is a ledger Run for the decision to be read back beside. A step submits and
gets rows; the command palette's zellij verbs send an argv to a session's socket, form no
Block, and get none. That cost is stated where it is paid, in `runZellijVerb` and in
`session-manager`'s `zellij` module, and it did not change.

**What is still under-claimed, and it is the same in all three routes.** A step held for
approval is answered by `rules_resolve` minutes later and reaches a prompt outside the
window an origin lives in, so its Run says `Ungated`. A step whose audit write failed
carries no id and says the same. And a step gated but never submitted — `steprunner`
re-checks the line, the pane and the cancellation flag after the allow — lends its gate to
nothing, because a gated origin is not claimable at any age.
`a_step_the_rules_allowed_and_nothing_submitted_lends_its_gate_to_nothing` is that last one:
`EnforcedAllow` beside a command a person then typed themselves is the over-claim this
whole area is arranged to avoid, and it is worse than saying too little.

**What holds the argument up.** All of it rests on one fact that nothing enforced: a caller
of `startStepRun` that does not set `trigger` is a caller a person pressed. A fifth call
site added by something running unattended would be filed as the user, silently, with
nothing red. `every_sequence_a_person_did_not_start_names_who_did` is that check — set
equality between the callers on disk and a table naming how each one's consent was given,
which is the shape `empty.dom.test.tsx` uses for components.

## One query, several stores, and no order between them

Universal search asks every store Tervin keeps and labels each answer with where it came
from. It can only live in `tervin-app`: `Store`, `GitService` and `FileIndex` meet on
`AppState` and nowhere below it, and giving a lower crate a second one of them would be
exactly the dependency the layout exists to prevent.

**Ranking between sources is deliberately absent.** Hits come back source by source,
because a single merged order needs a score comparable across an FTS5 rank, a fuzzy path
score and a commit date, and there is no such score. Grouping is the honest shape of that,
not a stage on the way to something better.

The spec's ten sources are not ten indexes, and collapsing them is the honest reading
rather than a shortcut: commands, output and errors are three *columns of one Block*, and
three fan-out arms over one index would return the same Block three times and call it
three findings. They are content-type filters instead, which is where a filter belongs.

**A source that found nothing and a source that could not be asked are different facts.**
`SourceReport` carries `unavailable` and `partial` separately, and `partial` is set only
where the search was bounded *before* matching began — FTS5 and the fuzzy matcher consider
every row and hand back the best of them, while `git log` and the project index walk stop
early, so a miss there is not evidence of absence. `Sessions` is a declared absence rather
than a source at all: the history schema has no session record to search and
`blocks.session_id` is a column with no table behind it, so reporting zero matches would
be a claim about data Tervin does not keep. `nothing_claims_a_session_source` and
`outside_a_git_repository_commits_are_unavailable_with_a_reason_rather_than_empty` hold
both halves.

**Live scrollback is searched in the renderer, and that follows from an invariant rather
than from convenience.** A pane's buffer lives inside its xterm instance and never crosses
IPC, so the host cannot be asked about it; the search box scans the panes in this process
and merges the group in. It takes five lines per pane against the twenty a host source
gets, because this group is divided between panes and the others are not — six panes at
twenty apiece would be one source stacked over four, and the pane that happened to be
printing a build log would be nearly all of it.

## Tasks have a count, and no denominator

A Block is one command in one pane and a Thread is an agent conversation with a permission
surface. A task is the third thing: work Tervin started that outlives the keystroke asking
for it, has a beginning and an end, and is worth looking at while it runs. The model is
`tervin-core/src/task.rs` and the registry is `tervin-app/src/tasks.rs`; indexing a
project and pruning old history are the two producers that exist, and both wrap work
Tervin already did silently rather than being invented for the sake of having a row.

`TaskProgress` has `done` and a `unit` and deliberately **no `total`**, and that single
absence is why the type exists rather than a fraction. A denominator is a claim about the
future, and none of the sources Tervin has can make it: a directory walk does not know how
many files it will find until it has found them, a `DELETE` reports the rows it removed,
and `subagent.progress` — the closest thing in the event vocabulary — reports `tool_uses`,
`total_tokens` and `elapsed_ms` with no denominator for any of them. A determinate bar
drawn over an invented denominator is a picture of a number Tervin does not have, and it
is read as a promise about when the work will end, so the model cannot express one.
`progress_is_a_count_that_no_bar_can_be_drawn_from` asserts that on the wire format, which
is where the interface reads it.

Two smaller consequences of the same rule. Neither producer can be asked partway through —
`FileIndex::rebuild` returns one snapshot at the end and a `DELETE` reports its count when
it commits — so a task is `Running` with no number and then finished with one, said out
loud rather than papered over with an estimate. And `TaskKind` is a closed enum, short on
purpose: a variant is added together with the code that produces it, so nothing in the
rail can describe work that cannot happen.

## macOS integration is a table of levels, not a panel of switches

The mockup's Settings has a macOS tab with four groups and nineteen switches. This build
has two Tauri plugins and one window. Drawing those switches would be the fake feature
parity `DESIGN.md` rejects by name, and leaving the tab out would make the largest
designed-and-unbuilt surface in the project a silent absence rather than a stated one.

So the section exists, in `tervin-app/src/macos.rs`, and every row carries a
`CapabilityLevel` instead of a toggle. The type is what makes that more than a
convention: `Unsupported` cannot be constructed without a reason and `Partial` cannot be
constructed without a note, so a row added here has to say what it does not do and where
the thing is instead. Twenty-two rows against the mockup's nineteen, and the four
differences are deliberate. "Shortcuts.app and URL scheme" is *split*, because one is
blocked by code signing for ever and the other is a bundle declaration with a security
constraint attached, and a single reason covering both would be true of neither; that is
the twentieth row. "Screen Time and Sleep" is *renamed* to what the row actually
describes — Screen Time is parental controls and has no bearing on whether a build
finishes. And "AppleScript" answers no mockup switch at all: slice 32.2's scripting
dictionary is a surface other processes can drive, and a table that did not state it
would be hiding a capability rather than declining to draw a switch; that is the
twenty-first row. And "Close, hide and quit" is the twenty-second, added when the red
button stopped ending the process and started putting the window away: a convention that
reversed underneath the table is the mirror of what this table is for — not a capability
overclaimed, but one nobody was told about, on the control every user presses. It is
`Partial` rather than `Supported`, because a close request reaches an application from
the window server and no binary `cargo test` builds has a connection to one; the suite
holds the rule in `tervin-app/src/window.rs` and the button itself is a manual check.
`the_section_answers_every_switch_the_mockup_drew_and_names_each_difference` holds the
count, so a fifth difference has to be argued for before it can land.

The table is declarative, and one row is not: following the system light/dark setting is
`Supported` only once this window has answered the question. That is the honest split,
because Tervin cannot probe for a Dock badge it never sets. What stops the declarations
drifting is `tervin-app/tests/macos_capabilities.rs`, which reads the crate's own manifest
and holds each notification row to what the build can reach — a row may claim a banner
only while something here posts one, and may claim it as `Partial` only while the delivery
cannot be observed from a test.
`away_from_the_mac_the_section_is_one_stated_absence_rather_than_twenty_wrong_rows` and
`a_notification_row_cannot_claim_a_banner_while_nothing_here_can_post_one` are the two
that would fail first.

**Touch ID lives in `commands::resolve_request`, not in the approval sheet.** It runs
before `RulesEngine::resolve`, whose first act is to take the request out of the pending
set — a confirmation asked after that point would already have destroyed the thing a
refusal exists to leave standing, which is the request still waiting for the same decision
to be taken again. Putting it in the sheet would also make the approval banner and the
menu bar extra two ways around it; both inherit it instead, and a decision the sensor did
not confirm comes back as ignored, with the sentence, rather than as a decision carrying
the word. The prompt itself needs the thread that draws every window, and the call blocks,
so the menu handler hops off that thread before calling in — from it, the window would
freeze waiting for a prompt that could never appear.

**A `tervin://` link may say what to look at, and may not say what to do.** macOS hands
one to this process from whatever produced it, with no gesture behind it beyond a click on
text that need not say where it goes. That sentence is true by construction rather than by
review: `Navigation` has two variants, each naming something already on this machine — a
directory, and a Thread already on record — and there is no variant carrying a command, a
prompt, a program, a setting or bytes for a pane, so nothing downstream of the parser has
anything to run even if the parser is wrong. What the parser adds is that everything else
is refused *by name*, so a link that did something surprising can be found in the log
rather than reasoned about afterwards. `nothing_on_the_link_path_can_run_a_command` scans
for the second half and `the_allowlist_is_two_verbs_and_neither_of_them_is_a_thing_to_do`
for the first. The Services entry is the same parser reached with a mouse: it builds the
link naming the folder and hands it to the route a real link takes, so it inherits every
refusal rather than being a second one with answers of its own.

### The global hotkey is registered by the host, never by the webview

`tauri-plugin-global-shortcut` ships commands of its own, and calling them from
JavaScript would mean granting `global-shortcut:allow-register` to the web content — the
power to take any chord on the machine *and* to choose what pressing it does. None of it
is granted: the plugin's commands appear in no capability file, the chord is registered
by `tervin-app/src/hotkey.rs`, and the only thing a press can reach is the toggle and the
window it decides about.

It is unset by default, which is a decision rather than an omission: a chord chosen for
the user on first run takes it from whichever application already had it, without asking
and without saying so.

**"Registered" means the operating system accepted it, and nothing beyond that.** The
status flag is set from the return of the registration call and never from the fact that a
chord is stored, so a chord the OS refused stays visible in Settings with the refusal
beside it rather than sitting there looking live. What acceptance does not prove is that
the chord will ever arrive — a combination the window server keeps for itself can be
accepted here and swallowed before any application sees it, and nothing on this side can
observe that. So the copy says "registered with the system", never "working", and pressing
it is something a person checks by hand rather than something a test claims.
`nothing_is_registered_until_the_system_has_taken_it` holds the flag to the call.

## What Tervin can see of the machine it was opened on

`tervin-app/src/onboarding.rs` is one read-only survey, composed from the subsystems that
already answer these questions — `agent-runtime` for installs and agents,
`shell-integration` for the hook,
`session-manager` for shells, SSH hosts and multiplexers, `file-index` for the project
walk. Nothing in it re-implements any of them; `tervin-app` is the only crate allowed to
depend on all four at once, which is why the composition is there rather than in one of
them. Nothing in it writes, and nothing in it leaves the machine.

Three rules shape it, and all three are the honesty rule wearing different clothes.

**A source that is not there is absent from the answer, never present with zero.** Every
field is an `Option` omitted from the JSON entirely when nothing was found, so there is no
shape the interface could use to draw a row reading "VS Code: 0 settings".

**The items, never the counts.** Nothing reports a quantity on its own: "six folders
added" can only ever be the length of a list of six real paths that came back with it,
which is the only way the sentence can be checked by the person reading it. The one thing
that costs is the index's file count — a number with no list beside it — so it stays where
it already lives rather than being copied onto a screen that promises observations.
`every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns` is that rule as
a test.

**A probe that failed is not an absence.** A discovery result reports `available: false`
both for an agent that is not installed and for one whose search could not reach a
conclusion, and only the first is an observation. The second arrives as
`Presence::Unknown` carrying its reason — the four-way `Located` answer above, reaching a
screen — because reporting it as missing would be a claim about the user's machine that
Tervin never made.

**Reading and applying are two halves, and they are deliberately not connected.** A survey
does not become a plan: there is no shape in `Choices` meaning "everything you found", the
apply path writes only what it was handed, and it names the file for each thing it wrote.
An import that re-read the machine and applied whatever it found the second time would be
applying something nobody was shown. `declining_every_item_changes_nothing_on_disk` is the
case that matters most.

The ANSI palette is the part of this most likely to be mistaken for decoration. oh-my-zsh,
powerlevel10k, starship and spaceship all draw themselves out of the sixteen ANSI colours,
so **the palette is the user's prompt**: carrying a font across without it moves someone's
prompt onto colours that are not theirs, and their prompt is wrong however good the chrome
looks. `session-manager/src/palette.rs` reads iTerm2, Ghostty and Alacritty and converts
**only from sRGB**, because a palette held in Display P3 rendered unchanged is a colour on
screen that is not the one the user tuned, presented as though it were. A file naming
another colour space is refused with the space quoted from it. Terminal.app is named and
not read — its colours are archived `NSColor` objects, which is a different job and not a
smaller one — and a refusal is an *entry* rather than a silence, because a terminal listed
nowhere reads as a terminal that was checked and found empty. Only the sixteen are taken:
a Tervin chrome is fourteen surface tokens with no equivalent in any of those files, and a
theme built half from the user's terminal and half from guesses would be legible by luck.
Nothing here adopts a palette either — it is offered, and the theme registry in the UI is
where a choice makes it real.
`a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed` and
`terminal_app_is_named_as_a_shortfall_rather_than_left_out` are read from real fixtures.

## The update check is consented, Rust-side, and never a download

`tervin-app/src/update.rs` is one `GET` to the GitHub releases API and the sentence
composed from its answer — "vX.Y.Z is available, you run vA.B.C" with the upgrade
command for the route this copy came through. Three decisions shaped it, and each one
is a boundary rather than a feature.

**The gate is inside the module, not in front of it.** The stored consent —
off on a fresh install, a Settings toggle to change — is read by `update::check`
itself before any HTTP client exists, so no caller, including a compromised webview,
can put a request ahead of the answer. It is in Rust at all because the production
CSP pins `connect-src` to the app's own origin; loosening that for one request would
hand every future XSS the same reach, so the one outbound call lives where the
OUTBOUND enumeration in `tests/nothing_leaves_this_machine.rs` names it, and
`no_request_leaves_before_consent` counts connections against a real listener to
prove the off state opens none.

**The route is observed or admitted unknown, never guessed.** A canonical executable
path through `Cellar/tervin` is evidence of a formula install — that route was run end
to end and its layout recorded — so that copy is told `brew upgrade tervin`. Every
other location proves nothing: the `curl` installer and a dragged `.dmg` both leave a
bundle in `/Applications`, so the sentence says the route cannot be told and lists
all three. Two arms, not three, is the honesty rule applied to a path.

**Nothing is downloaded, on any answer.** An unsigned app replacing itself is a
security decision nobody made, and the module is shaped so it cannot drift into
making it: there is no code in it that writes a file.

## The CLI surface is one table, and the binary documents itself

`tervin-app/src/cli.rs` holds every word the binary answers before the app starts —
`daemon start|status|stop`, `ctl list-panes|send-text|read-block|open-tab|list-threads|
read-thread|read-plan|list-runs|disclosure`, `man`,
`completions zsh|bash|fish` — as one table of constants, and everything that speaks
about that surface is a function of it: the usage text a refusal prints, the roff
`tervin man` emits, and the completion scripts for the three shells. This is the
`SURFACES` lesson one layer down. Four descriptions of the same words were four chances
to disagree, so the dispatches in `daemon.rs`, `ctl.rs` and `cli.rs` match on the
table's own constants, and `tests/man_and_completions.rs` holds both directions: every
table word is fed through the real binary and must be recognised, and the dispatch
sources are scanned for a word matched as a literal — the route around the table — so a
verb added to either side alone is a failure that names it.

`tervin-app/src/ctl.rs` is the external control surface, and it holds both ends of the
wire on purpose: the socket server the window runs, and the `tervin ctl` client the
table above documents, so the verb constants that spell the words are the ones both
ends use. The decision that produced the module is the gate: Tervin could be driven by
agents inside it and by nothing outside it, and the deliberate opening is off by
default (off means no socket file, not a socket that says no), 0600 in the 0700 socket
directory, `send-text` filling a prompt without ever running it — a payload carrying
its own return, or any other control character, is refused whole — and `--submit`
evaluated by the real `RulesEngine` as its own external actor, framed so the audit
table can never attribute a script's command to the user or an agent. An allowed
command is written after a kill-line, because the gate reads one line and the audit
records that line: without it the shell runs the allowed command appended to whatever
was already at the prompt, and the record names something that never ran. An approval it would need is resolved as a refusal
rather than left pending, because the caller is a script that will not be there when a
person answers. `tests/external_control.rs` drives all of it, client included, over the
real socket against real `/bin/sh` PTYs.

Five more verbs on the same socket — `list-threads`, `read-thread`, `read-plan`,
`list-runs` and `disclosure` — **answer and never act**, and they are ungated for the
reason `read-block` is: nothing reaches a pane, and a process that can connect to a 0600
socket inside a 0700 directory can open the database file itself. Reading is free and
acting is gated, and the reason the two can be treated so differently is that a verb
which cannot act cannot be denied — so making it safe is a question about *which fields
leave* rather than about policy.

`tervin-app/src/disclosure.rs` is where that question is answered, once. Both readers
outside this process go through it: the control socket, and `mcp_server.rs`, which used
to build its own ledger row and now calls `disclosure::run_row`. Two builders for one row
is the `SURFACES` defect pointed at egress — the copies drift, and the drift is a field
that leaves the machine because nobody was looking at both at once. What the module
serves is **structured state**: a Thread and the state it reached, a plan's steps, ledger
rows, gate decisions, refusals, and the diffs Tervin had already computed. What it does
not serve is contents — no scrollback, no file contents, no environment. Every payload is
projected onto its fields by a `match` rather than serialised, so a variant added to
`EventPayload` fails to compile until somebody decides what of it may leave.

Widening is a setting rather than a patch, and the table has two kinds of row. Three
entries — prompt text, agent messages, the body of a plan document — have a stored key
and are off. The other three have no code path at all and report themselves as **not
built** rather than as off, because CLAUDE.md refuses all three outright and a switch
that appeared to enable one would be a control claiming a capability the product has
deliberately declined. `tervin ctl disclosure` prints the whole table, which is what lets
a script tell "there was none" from "you are not shown that".

The manual and the completions are *emitted* by the binary rather than shipped as
files, because an emitted page cannot describe a build other than the one that wrote
it. The Homebrew formula runs the freshly built binary during its install step to
write `man1/tervin.1` and the three completion files into the prefix, guarded on
`cli.rs` existing in the tree it just compiled: a build of a tag that predates these
words answers them by opening the workspace, which inside Homebrew's sandbox is a
hang rather than an error. The other routes print where the files go instead of
placing them — `install.sh`'s closing message names the in-bundle path and the exact
commands — because writing into a user's `fpath` or `bashrc` is the same class of act
as editing an rc file, which Tervin refuses everywhere.

## The UI

**State that changes per frame does not live in React.** Scrollback lives inside each
xterm instance. Putting bytes into a store would mean re-rendering on every frame of
output.

**Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as
an `ArrayBuffer`. Encoding a build log as a JSON string array costs several times the
bytes and a parse per frame.

**A Thread's first events are held, not dropped.** `thread_start` spawns the task that
emits `thread://event` immediately after `runtime.launch()` returns, which is before its
own response has been serialised — so a Thread's opening events cross to the webview while
the call that will register that Thread is still returning. The window is one round trip
behind its own agent, structurally and on every launch. `appendThreadEvent` used to answer
an event for a Thread it had not heard of with `{}`, and `upsertThread` then wrote
`events: []` over anything that had landed anyway: two ways to lose the same rows, and the
second is why repairing only the first would have looked like a fix and not been one. They
wait in `heldThreadEvents` instead, keyed by Thread id, and the registration that follows
delivers them whole — in front of what arrives after, because in front is where they
happened.

Both of that buffer's bounds are stated and neither is silent, which is what makes this an
honest fix rather than a bigger buffer. `MAX_HELD_EVENTS_PER_THREAD` keeps the **first**
256 and counts the rest: the events worth holding are a Thread's opening ones, so making
room by dropping the oldest would discard exactly what the race takes, and the count is
said on the rail against that Thread's own title the moment there is a Thread to say it
about. `MAX_HELD_THREADS` bounds the map at eight and discards the oldest bucket, which is
`trigger_capture.rs`'s rule one level up — that loss has no Thread to be reported against,
so it is said as it happens, in a sentence that names the bound and no count so the rail's
de-duplication collapses a run of them into the one row true of all of them.
`thread://state` travels the same route for a reason of its own: the state that loses this
race is frequently the *last* one, and a window that dropped it registered `starting` a
moment later and then never heard another word, so the Deck showed a session that had
ended as working for as long as it stayed open.

**Panes are a tree, not a list.** The moment someone splits one half of an existing
split, the second thing anyone does in a terminal, a list cannot express it.

**There are seven surfaces and exactly one list of them.** Terminal, Plan, Agents, Review,
Debug, Tasks and History; `SURFACES` in `App.tsx` is exported and the palette reads it.
That is not tidiness, it is a defect that already happened: the palette used to build its
Surface rows from a literal of its own, that copy had four members to this one's five, and
History — bound to a chord, present in the nav, carried in the keymap's own action table —
was the one surface a search could not find. Two lists cannot disagree if there is one,
which is why adding Debug and Tasks to this one was the whole of adding them to the
palette as well. They went in before History rather than after it, which is what moved
History's chord — and the chord moving is the visible part of there being one list.

**Chrome and palette are two types, and the well belongs to the chrome.** They were one
`Theme` and are now two. A `ChromeTheme` is the workspace furniture and there
are exactly two, Paper and Graphite; a `TerminalPalette` is the sixteen ANSI colours,
the foreground and the cursor, and fifteen ship. A palette carries **no background at
all** — the terminal well is `ChromeTheme.tokens.well`, which is what stops a palette
putting a light rectangle in the middle of the workspace. There are two of them:
`tokens.wellAlt` replaces the well while a program owns the alternate screen, and it, not
the ordinary well, is the darkest colour either chrome writes. The two are chosen independently and "follow the system light/dark
setting" moves the chrome alone, because the palette is what a prompt framework draws
itself out of and a user whose room gets dark must not watch powerlevel10k change
colour. A component never branches on which chrome is active; only tokens do, and
`app.chromeswitch.dom.test.tsx` walks the mounted workspace under both to hold it.

**The palette registry is module state, and its load order is load-bearing.** A user can
register palettes beyond the fifteen, and the two lists are resolved by one function.
That function is called from `TerminalPane` and from the store, neither of which is
inside a component, so the registry is a module-level list rather than React state. The
price is that registration has an order and the order matters: custom palettes are
registered *before* the stored appearance record is read, because a record written
before the split names no chrome and the migration derives one from the palette it was
showing — an unregistered palette would put a light-theme user into a dark workspace on
upgrade with nothing said.

A registered palette is validated field by field rather than cast, because it comes from
a file a person can edit — a cast would let `foreground: 42` reach xterm.js and produce
a terminal with invisible text and nothing anywhere saying why. Every colour is required
to be a hex value so that every palette in the picker is *measurable* by
`design/contrast.ts`, and a custom palette may not take a shipped one's id: that would
shadow `tervin-dark` with no way back to it from inside a palette you cannot read. A
stored entry that is still a *fused* theme is brought forward rather than refused — its
sixteen colours, foreground and cursor are kept, its chrome colours are dropped, and the
drop is reported, because a background that vanishes silently is a setting somebody
spends an afternoon looking for.

**Renderer fallback survives a GPU crash.** A marker is written before WebGL is
created and cleared only after a frame is painted. A surviving marker on next launch
steps down `webgl → canvas → dom`. Without this, a driver crash makes the app
permanently unopenable.

**Unhandled keys reach the terminal.** `runAction` returns a bool; only a handled
action calls `preventDefault`. This is what keeps `vim` and `emacs` usable, and it is
why the keymap is data with context scoping rather than a chain of `if` statements.

**Overlays take the keyboard, and the terminal gives it up.** A pane holding focus
under a dialog sends the dialog's keystrokes to the shell, and `Return` in an
approval sheet would run a command instead of answering a question about running one.
`overlayOpen()` is the single guard.

**A picker fills the pane; only a sequence consented to in full submits.** This is the
invariant most likely to be misread, because for a long time its short form — "Enter
fills the pane and does not run" — was true of everything in the product. It is still
the rule for every picker: the directory jump, saved commands, command and paste
history, the palette, the file explorer and a launch configuration's stored command all
put text on a prompt with no newline, because the command was written at one time and
read at another and the person at the keyboard gets the last word.

The exception is not "some surfaces are trusted". It is that a picker's own safeguard —
you read the line at your prompt before you send it — is unavailable for a thing that
cannot be read there, and in exactly that case the consent moves earlier and is given to
the whole of what will be sent. There are two, and there is no third:
`RemoteIntegration.tsx`, where the install is four kilobytes carried as one encoded
command and the script is rendered in full above the button that sends it; and
`ui/src/lib/steprunner.ts`, where a sequence's second step is meaningless until the first
has run, so typing step one and waiting for a Return would not be a smaller claim — it
would be the same sequence with the user made into its scheduler. The review screen lists
every line the run will submit, rendered by the host rather than assembled in the UI, and
`steprunner` appends the carriage return. Nothing else in `ui/src` does, and
`writeToPane`'s own doc comment names that as its single exception so the rule and the
exception are read together.

The palette's four zellij rows are where that count is easy to get wrong, and the section
above argues them at length. They are not a third exception to this rule: nothing is
written to a pane and no carriage return is appended, because a `zellij action` is an argv
on a socket rather than text at a prompt. They are a third surface that *acts* on a press,
and they hold because they make the same argument — the consent moves earlier and covers
the whole of one host-rendered command. Two lists, two questions: this one is about
submitting to a prompt, and it still has exactly two members.

One carriage return per step is also a claim about the *shell*, and it is the half that
is easy to get wrong: a Warp `command:` is frequently several lines, and a newline at a
prompt is accept-line to both zsh's ZLE and readline — so the obvious write runs the
first line, queues the rest, and leaves the run watching for a Block that names all of
them. A multi-line step is therefore submitted inside bracketed-paste framing, which puts
it in the line editor's buffer as text and makes the Return that follows run it once; a
pane whose program has not turned that mode on has no framing to offer, so the sequence
is refused with nothing submitted rather than degraded into a line at a time. The two
shells then *name* that one command differently — zsh's `preexec` receives the whole
buffer, bash's DEBUG trap the first line of it — which is measured in
`crates/shell-integration/tests/real_shells.rs` and is why the run recognises both.

### The window does not take the operating system's drag handler

`dragDropEnabled` is **false** in `tauri.conf.json`, and it is the one window option
whose default this product overrides.

With it on — the default — wry installs the platform's own drag-and-drop handler on the
webview, and that handler sees a drag before the page does. The consequence is not a
degraded drag: it is no drag at all. `dragstart` fires, `dragover` never does, and every
HTML5 drag inside the window silently does nothing.

Two of them had been doing nothing for as long as they have existed: **reordering tabs**
and **reordering the steps of a plan**. Both were written correctly, both are `draggable`
with a `dataTransfer` payload — the tab strip's comment even records that Gecko refuses a
drag whose payload is empty — and neither has ever worked in a Tervin window. It was
reported as "reordering steps is not doing anything, order remains the same", which is
exactly what it does.

What turning it off costs is the thing nothing here uses: a file dragged from Finder onto
the window no longer raises a `tauri://drag-drop` event. **No code in this repository
listens for one.** If attachments ever grow a drop target, this is the line that has to be
weighed again — and the weighing is between a feature that does not exist yet and two that
do.

## Testing standard

The rule: **test against the real thing, or say plainly that you did not.**

- Real PTYs with real `vim`, `less`, `zsh`, `/bin/sh`.
- Real temporary Git repositories, not a mocked porcelain parser.
- A real `sshd` for Blocks over SSH: `session-manager/src/sshd_fixture.rs` stands one
  up on loopback with throwaway keys in a `TempDir`, feature-gated and killed on
  `Drop`, and a machine that cannot run it skips rather than failing — the remote
  integration is proven against the real protocol or not claimed.
- A real Python ACP agent over a real pipe: 15 scenarios including permission denial.
- A hand-written HTTP server with real chunked SSE for the model adapter, because a
  framework would tidy up exactly the awkward framing that breaks parsers.
- The real `claude` CLI for the hook gate, behind `TERVIN_LIVE_CLAUDE=1`.

This standard has repeatedly paid for itself. Bugs found by these tests and not by
review: the `permissions()` double-lock deadlock; `shutdown()` not closing the child's
stdin, leaking the agent process; command endings missing from the timeline when
nobody was watching; a cancelled model turn hanging forever when the server went
quiet; partial escape sequences leaking into Block output.

When something cannot be verified, it is written down as unverified rather than
assumed: see the deferred Codex adapter, which is deferred *because* its event
schema could not be checked against a real binary.
