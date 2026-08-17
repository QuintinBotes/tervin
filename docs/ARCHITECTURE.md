# Architecture

This document is about *why*. The code says what it does; this says which decisions
were load-bearing and what the alternatives cost.

> **In development.** Tervin has not been released and its local data formats are not
> stable. This document describes the code as it stands, including the parts that are
> deliberately incomplete. See the [status notice](../README.md#status) in the README.

## The shape

Ten Rust crates and one React app. The dependency direction is strictly one-way: no
crate below `tervin-app` knows about the UI, and no crate knows which agent is
running except the adapter for it.

```
tervin-core        ids, the event vocabulary, capabilities, risk, paths
  ├── terminal-core       PTY, OSC/CSI scanning, alternate-screen detection
  ├── shell-integration   zsh/bash/fish/pwsh hooks, alias expansion, injection
  ├── block-engine        commands → Blocks, diagnostics, tests, triggers, .tervin/, SQLite
  ├── git-service         porcelain v2, hunk-level diffs and apply
  ├── file-index          gitignore-aware walk, fzf-style fuzzy matching
  ├── session-manager     shells, terminal profiles, SSH config, tmux/zellij, serial
  ├── rules-engine        risk classification, policy, approvals, audit
  └── agent-runtime       the AgentRuntime interface and every adapter
        └── tervin-app    Tauri host, IPC, application state
              └── ui/     React workspace
```

`tervin-core` has no dependencies on the others by design. Everything shared, the 27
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

Two events exist beyond the specified 27. `thread.state` so the UI can render state
without re-deriving it from every event, and `runtime.unclassified` so an unmodelled
message is *kept and labelled* rather than dropped or guessed at.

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

Everything `PERFORMANCE.md` and this document say about the pump stays true because none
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
  being close. `COMPETITIVE-SPEC.md` §3.8 records the decision not to build it and what
  it would take.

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
`block-engine` instead, and the reason is that a match has to be able to say *where* it
happened.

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
in the live pane.** COMPETITIVE-SPEC.md §3.6 makes the argument in full for hand-written
notes and it holds unchanged here: a pane's scrollback lives inside xterm, is re-wrapped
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

## Rules

**Compound commands are split before classification.** `echo hi && rm -rf /` is not
judged on `echo`. Splitting happens on `&&`, `||`, `;`, `|`, and inside `$()` and
backticks, before any pattern runs.

**Unparseable is `Moderate` and unenforceable, never `Low`.** A command Tervin cannot
inspect is not a safe command.

**Grants key on the exact normalised action.** Approving `rm -rf build` never licenses
`rm -rf /`. This is the whole reason approvals are keyed on the action rather than a
tool name.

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

### The hook client is the same binary

Tervin's `PreToolUse` hook is Tervin itself, invoked as `tervin --tervin-hook <socket>`.
`main()` checks for the flag before any window or database opens. This avoids a second
artefact to install and makes the hook's path exact: `std::env::current_exe()` rather
than a `PATH` lookup that might resolve to something else.

`--tervin-daemon` is dispatched beside it and for the same reasons; [The daemon is the
same binary](#the-daemon-is-the-same-binary) says what changes when the process on the
other end of that argument is one holding the user's shells rather than one answering a
single question and exiting.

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
connection or starts a container**; `docs/TESTING.md` says what that leaves unobserved.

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

A poll rather than a kernel watch, because `FSEvents`/`inotify` is a new dependency and
a per-platform surface bought to be woken sooner about a change a person is about to
look at. The comparison is modification time *and* length, since a filesystem that
rounds mtimes to the second reports two saves a few hundred milliseconds apart as one.
`tervin-app/tests/config_reload.rs` drives this over a real `AppState` and a real
config directory with `HOME` pointed somewhere disposable, and asserts the live
profiles are byte-identical after a malformed save rather than merely that something
was reported.

## The project's `.tervin/` is somebody else's text

The three files above are ones the user wrote on their own machine. `.tervin/` is not.
It is committed to the repository — that is the entire point of it, since
`COMPETITIVE-SPEC.md` §4.4 refuses Warp Drive's synced half and offers git as the
answer instead — so it arrives with `git clone`, from whoever wrote it, and every file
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

## The UI

**State that changes per frame does not live in React.** Scrollback lives inside each
xterm instance. Putting bytes into a store would mean re-rendering on every frame of
output.

**Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as
an `ArrayBuffer`. Encoding a build log as a JSON string array costs several times the
bytes and a parse per frame.

**Panes are a tree, not a list.** The moment someone splits one half of an existing
split, the second thing anyone does in a terminal, a list cannot express it.

**Chrome and palette are two types, and the well belongs to the chrome.** Spec 20.4
split what used to be one `Theme`. A `ChromeTheme` is the workspace furniture and there
are exactly two, Paper and Graphite; a `TerminalPalette` is the sixteen ANSI colours,
the foreground and the cursor, and fifteen ship. A palette carries **no background at
all** — the terminal well is `ChromeTheme.tokens.well` and is the darkest colour either
chrome writes, which is what stops a palette putting a light rectangle in the middle of
the workspace. The two are chosen independently and "follow the system light/dark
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

## Testing standard

The rule: **test against the real thing, or say plainly that you did not.**

- Real PTYs with real `vim`, `less`, `zsh`, `/bin/sh`.
- Real temporary Git repositories, not a mocked porcelain parser.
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
