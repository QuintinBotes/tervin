# Architecture

This document is about *why*. The code says what it does; this says which decisions were
load-bearing and what the alternatives cost.

> **Tervin v2.2.0 is released**, the `curl` installer and Homebrew work, and local data
> formats are not stable. This document describes the code as it stands, including the
> parts that are deliberately incomplete.
> See the [status notice](../README.md#status) in the README.

## What is in here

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

Ten Rust crates and one React app. The dependency direction is strictly one-way: no crate below
`tervin-app` knows about the UI, and no crate knows which agent is running except the adapter for
it.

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

`tervin-core` has no dependencies on the others by design. Everything shared, the 32 event names,
`Tier`, `CapabilityLevel`, `RiskAssessment`, lives there so a change to the vocabulary is a compile
error everywhere it matters rather than a runtime mismatch.

## The event vocabulary is the product

Every runtime normalises into exactly the same events, and everything else follows: adding an agent
never touches a view, since the ACP adapter and the Claude Code adapter emit the same
`command.proposed`, `patch.applied`, `test.completed`; a Thread's history is provider-neutral, so it
can be handed to a different agent; and auditing is one store, one query, one export, regardless of
who acted. The vocabulary is append-only, so a superseded plan is a new `plan.proposed` rather than
an edit of the old one, because a timeline you cannot trust to be a record is not worth having.

It has grown past the list the product spec named, and this document does not say by how much: that
list is not held in this repository, so a count of it is a number nothing here can check. Two of the
added names are not an agent's actions at all. `thread.state` lets the UI render state without
re-deriving it from every event, and `runtime.unclassified` keeps an unmodelled message labelled
rather than dropped or guessed at.

`reasoning.progress` is a meter rather than a message: an estimated token total and the delta that
arrived with this report, and no text, because the runtime feeding it sends none. It is the one
member of the vocabulary deliberately left out of `is_notable`, since hundreds arrive in an ordinary
turn and a heartbeat that raises the Deck is an alarm with nothing behind it. Reasoning a reader can
read stays on `agent.message` with `is_reasoning` set.

### Provider-specific things do not become events

Claude Code hook runs are session metadata, except the two cases that changed what happened. A hook
that
*blocked* something becomes a `permission.denied` attributed to `ProviderNative`, because the user's
hook decided and not Tervin. A hook that *failed* becomes a `diagnostic.detected`, because the
session is now running differently than configured and nothing else would say so. Inventing
`hook.ran` would have broken the neutrality that makes the vocabulary worth having.

## Capability honesty is mechanical, not aspirational

`CapabilityLevel` is `Supported | Partial{note} | Unsupported{reason} | Unknown`, not a bool. A note
is *required* to express a caveat, so the UI can always explain a limit.

**A capability is upgraded by evidence, never by configuration.**
`native_permission_bridge` for Claude Code starts `Partial` and becomes `Supported` only when a hook
has actually called in or an inbound `can_use_tool` has been observed. `claude --help` states that
settings files failing validation are *silently ignored* in print mode, so a gate that was installed
but never consulted is indistinguishable from no gate.

`RiskAssessment.enforceable` carries the same distinction per action. When it is false the UI says
"observed", and the approval sheet says Tervin could not prevent this.

## Tier is not a ranking

`Structured` (1), `EnhancedCli` (2), `GenericTerminal` (3), and `Conversational`, numbered 0 rather
than 4. A model endpoint answers and cannot act; numbering it below a generic terminal would read as
"a worse agent" when it is a different kind of thing. Its label says `Answers · cannot act`, and
every capability implying action is `Unsupported` with a reason.

## A binary Tervin cannot see is not a binary that is not there

A macOS `.app` opened from Finder, the Dock or Spotlight inherits launchd's PATH,
`/usr/bin:/bin:/usr/sbin:/sbin`, not the one the user's shell builds, so every Homebrew, npm-global,
MacPorts and Nix install is invisible to a process that reads only `std::env::var_os("PATH")`. The
released build found none of its agents and reported each as "not found on PATH": Tervin's own short
PATH, worded as the user's mistake.

`tervin-core/src/binaries.rs` is the fix, and where it lives is half of it: an earlier home in
`agent-runtime` repaired the agents and left `session-manager` resolving over the inherited PATH
alone, and a later hardcoded list of six directories left a shell in `~/.nix-profile/bin` absent
with nothing said. `tervin-core` is the crate everything already depends on, which is what makes
"one resolution" true rather than aspirational.

**Discovery enumerates and every other caller resolves, and they read the same list.** `search_dirs`
exists for that one difference: shell discovery asks which shells are on this machine rather than
where `fish` is, and a machine can have two installs of one shell with `$SHELL` naming the second,
which `locate` would hide by answering with the first.
`a_shell_outside_the_inherited_path_is_still_discovered` and
`shell_discovery_searches_what_every_other_lookup_searches` hold both halves.

**`Located` has four arms because the failures need different things from the reader.** `OnPath` is the
ordinary case; `OnLoginPath` says Tervin's own PATH does not reach the binary; `NotInstalled` is an
observation, reached only when the login shell *did* answer; and `Unproven { reason }` is absent
from the inherited PATH with the login shell's PATH unknown. A discovery result carries `available:
false` for the last two alike, so the sentence separating them is a named constant the onboarding
survey matches on rather than a string written twice, held by
`a_shell_that_will_not_answer_leaves_absence_unproven`.

The probe asks an interactive login shell to print its PATH, and nushell needs a second spelling: it
accepts the POSIX probe and *succeeds* at it, printing `$PATH` back literally, which is worse than
no answer, and `the_real_nushell_answers_the_probe_written_for_it` drives the real binary.
`agent-runtime/src/path.rs` is a thin wrapper and deliberately not a second implementation: every
caller there arrives from an `async fn` behind a `#[tauri::command]`, and the probe waits up to five
seconds for a shell sourcing somebody's nvm init, so the wrapper moves the blocking call off the
Tauri IPC worker. `a_slow_login_shell_does_not_park_the_worker_its_caller_runs_on` fails if the hop
goes.

## Terminal correctness

### The OSC scanner is hand-rolled, and non-destructive

Tervin *observes* escape sequences (OSC 7 cwd, OSC 133 prompt marks, OSC 8 hyperlinks, DEC private
modes) while passing the byte stream through to xterm.js untouched. A VT parser crate would consume
the stream and hand back a screen model: the wrong shape, and a second source of truth about what
the terminal shows.

The scanner handles CSI, DCS, APC and PM specifically so that `]` (0x5D, a legal CSI final byte) is
not mistaken for the start of an OSC sequence. Getting that wrong corrupts output in a way that only
appears with certain prompts.

### Markers can split across reads

A PTY read can end mid-escape-sequence. `OscHit.start_offset`, a `PendingMarker` on each chunk and a
`marker_carry` in the builder keep partial marker bytes out of Block output.

A read and a chunk are not the same thing. `OscScanner` reports no start offset for a sequence that
began in an earlier *call*, and the pump coalesces several reads into one chunk, so a marker split
across two reads of one chunk arrived with its head bytes inside `chunk.bytes` and no offset naming
them; the builder read that as "the head is in an earlier chunk" and silently discarded the output
in front of the marker. The head is now carried across reads by `ChunkAssembler`, which is also what
`block-engine`'s tests build chunks with, since they used to hand-write the same arithmetic.

### The alternate screen pauses capture

When a full-screen program takes over (`vim`, `less`, `htop`), Block capture stops and the Block
notes how much was skipped: *"195 KB of screen redraws were not captured"*. Storing a megabyte of
cursor movement as a command's output would make the Block useless.

### `vim` is the test

`crates/terminal-core/tests/editors.rs` drives real `vim -u NONE -N` and real `less`:
alternate-screen enter and leave, editing and writing a file, surviving a resize, keeping screen
state across the mode run `:set mouse=a` emits, Escape reaching the program, and correct geometry.
Nothing is scripted: the binaries decide whether it passes.

Mouse reporting is not decoded. Nothing above `terminal-core` ever read it, because xterm owns the
pointer inside a pane and reports the tracking mode to the UI directly.

## The pane supervisor

`crates/terminal-core/src/daemon/` is a supervisor owning the pseudo-terminals and a client driving
them over a Unix socket; `crates/tervin-app/src/daemon.rs` is the process around it, `tervin daemon
start|status|stop`. A pane can now outlive the window that drew it.

It is opt-in, and the shape of the subsystem follows from that. **Tervin never starts a daemon on
your behalf.** A window that finds one listening opens its panes through it; a window that finds
none owns them itself and says which in Settings, in every pane it restores, and in the sentence the
restore setting states in advance (`ui/src/lib/session.ts`). Auto-spawn was declined rather than
deferred: starting a process that keeps a user's shells alive changes what their machine does after
they close a window.

### The registry did not move; it gained a second implementation

`TerminalRegistry` still opens panes in-process. `AppState::terminals` is a `Terminals` enum over it
and `DaemonSupervisor` with the same four calls, so every call site in `commands.rs` is unchanged
and the fallback path is the same code rather than a degraded imitation. What could not be kept
identical is `spawn`'s return: the registry hands back the `PtySession`, and the daemon arm returns
the supervisor's own observed `PaneStatus`, because a handle on this side would answer `is_alive()`
with a guess.

### The PTY is not split across the socket

The 6 ms/32 KiB coalescing, the 120 ms synchronized-output ceiling and the `tcgetattr` input gate
all live inside `PtySession::spawn`, and the daemon calls that function unchanged. The benchmark
finds the same median chunk count on both paths, which makes "the socket is not re-splitting what
the pump coalesced" a measurement. The supervisor is OS threads and a blocking `UnixListener` for
the same reason: an async runtime would have to be threaded through `PtySession`, where the timing
lives.
**Terminal bytes never become JSON on this socket either.** Control is one JSON object per line, always
opening `{`; terminal bytes are a binary frame carrying the chunk's own bytes verbatim, with the
non-byte half of `PtyChunk` omitted when empty. `a_plain_chunk_carries_no_json_at_all` asserts that
on the wire.

### Disconnecting is not closing, and a client that falls behind is told

A client going away removes a subscriber and does nothing else, because `impl Drop for PtySession`
kills the child and only an explicit `Close` should do that: a reload that tidied up after itself
would kill the build the daemon exists to keep. When a child does exit, the supervisor records the
pane and its status before reaping, so a client attaching afterwards is told the pane finished
rather than refused. A subscriber's queue is bounded, and a full one is not drained quietly: the
backlog is discarded, a refusal *naming the loss* is queued in its place, and the connection ends.

### The replay is bytes, and there is no screen model behind it

The supervisor keeps each live pane's most recent 256 KiB of output and replays it before any live
frame, closing it with a control message that is the boundary. Without it, a pane that is live and
blank cannot be told from a build that has said nothing.

Three constraints make that safe, and they are one constraint three times. The buffer holds *whole
chunks*, because every offset a `PtyChunk` carries indexes its own bytes. Eviction is from the
front, because a suffix is the only shape that cannot paint a screen that never existed. And a chunk
that changes the alternate screen is dropped whole and takes the buffer with it, because `1049h` and
`1049l` are only meaningful as a pair and a ring that evicted the enter would hand a fresh terminal
a sequence with nothing to take it out. `Replay.missing` is `Option<String>`: `None` claims the
daemon held all of it, and anything else names the bytes and the cause as observed when each loss
happened.

### The daemon is the same binary

`tervin --tervin-daemon <socket>` *is* the daemon, dispatched in `main()` before any window,
database or Tauri context exists. This is [the hook client's
arrangement](#the-hook-client-is-the-same-binary) for the same reasons: `current_exe()` is exact
where a `PATH` lookup is a guess, and a second executable would have to be bundled, signed and kept
in step.

Single instance is an `flock` on `<socket>.lock`, taken before anything is bound, which makes "is
another daemon running?" a question about a live process rather than about a file: the kernel drops
the lock however the holder died, so a socket left by a `kill -9` no longer looks like an incumbent.
Detachment is `setsid` between `fork` and `exec`, and a `setsid` that fails is an error rather than
something to carry on past, since a daemon that only looks detached dies with the terminal that
started it. **Nothing kills a daemon to make room for a newer one:** version skew is refused by both
halves with a sentence naming both protocol versions, and the incumbent keeps running, because it
holds the user's builds.

### A lost connection is not an exit

When a daemon goes while panes are live, the window knows it can no longer reach them and does not
know whether the children are running. So `pane://supervisor-lost` is its own event,
`Pane.supervisorLost` its own field and the strip its own component, rather than a reuse of the exit
path: `pane://exited` and the Disconnected strip are about a process Tervin watched finish, with a
status it was given. The pane writes the connection's reason, hides its cursor, stops accepting
input, and offers to look for the session again. `no_pane_looks_live_after_its_supervisor_goes`
asserts the recorded reason contains none of "exited", "exit status" or "finished". The pane writes
the connection's reason, hides its cursor, stops accepting input, and offers to look for the session
again.

### What the daemon still does not do

- **A Thread the app started is not in it.** Only pseudo-terminals moved. An agent Tervin launched is a
  child of the window, is never written to a session snapshot, and cannot be reattached to;
  `pty_attach` deliberately builds its pane with no thread id.
- **Blocks resume from the reattach, and the pane says so.** Replayed bytes are never fed to a fresh
  `BlockBuilder`, so the command someone reattached in order to watch is the one that will not be
  captured. The line under the replay states that.
- **A second window is not built, and nothing decides who would own a pane if there were one.**
  `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither` shows the
  supervisor takes more than one subscriber and prefers neither, so nothing chooses which window's
  `BlockBuilder` records the command. Two windows in two processes would each record it into one
  database; two in one process would collide, because `AppState::panes` is keyed on the pane id alone.
  An ownership rule on the socket is what a second window would take.

## Blocks

A PTY merges stdout and stderr into one stream, so `block-engine` does not claim to separate them:
the model documents it, and the UI never shows a stderr filter it cannot honour. Output is inline up
to 256 KB and spills to disk beyond that, capped at 64 MB; diagnostics, test summaries, ports and
paths are parsed out, with path existence capped at 200 checks so a pathological line cannot stall a
build. FTS5 queries sanitise user input, because typing `foo(` mid-search would otherwise error
rather than matching nothing yet.

**The store carries a schema version.** `block-engine/src/store.rs` keeps it in SQLite's own
`PRAGMA user_version` rather than in a table of its own, so it is readable before any query runs,
and upgrades are an ordered seam each migration is added to. A file whose version is *ahead* of this
build is refused with both numbers named: an older binary reading a newer schema half-works on a
user's history, which is worse than not opening it.

### A trigger matches where the Block is assembled, not where the bytes arrive

A trigger is a user's regular expression run over output a line at a time. It lives in
`block-engine/src/trigger.rs` rather than in `terminal-core`, which already touches every byte,
because a match has to say *where* it happened and a raw stream has neither escape sequences
stripped nor a line number that means the same thing to everyone. `parse::AnsiStrip` is the one
stripper and `BlockBuilder::append_output` is where marker bytes have already been split out, so
`TriggerHit::line` is the number `BlocksPanel` draws. The trigger also inherits the Block's two
suspensions: the alternate screen pauses matching, and `start_command` restarts the line count.

**A trigger's highlight is anchored to a Block, and there is deliberately no decoration in the live
pane.** A pane's scrollback lives inside xterm, is re-wrapped on every resize and is keyed by a pane
id minted per process, so a row index points at different text after the next restore; and a match
is an event, which cannot be ordered against the bytes it matched. The mark that *is* drawn is on
the Block, written once when the command ends.

**A trigger's command waits for the Block it matched in to close, and that wait is not an
optimisation.** A match arrives *during* a command by construction, so the pane's foreground process
at that moment is the command that matched and not the shell, and nothing in Tervin knows what a
pane's foreground process is. `block://finished` is the shell's own hook saying it is back at a
prompt, and that is the whole of the evidence there is. A match with no Block is refused by name.

### A capture waits for the Block it will be written on

A Block reaches the database when it *finishes*, and until then `Store::add_annotation` and the
foreign key both refuse it, while a match happens *during* a command. So
`tervin-app/src/trigger_capture.rs` holds captures in memory and writes them from the thread doing
the upsert, before `block://finished` is emitted. The queue is filled by somebody else's program, so
both bounds are stated: past a hundred marks on one command the count is written down as one, at the
line where the marks stopped, and a second bound evicts the oldest Block still waiting, since a pane
killed mid-command never finishes one. `matches_past_the_cap_are_counted_rather_than_queued` and
`a_block_that_never_finished_is_evicted_rather_than_kept_forever` are the claims. The note names the
trigger that wrote it and `annotations_fts` indexes the text, so a trigger's name typed into
History's filter finds the run it fired on.

### The index does not walk protected folders

macOS guards `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Music`, `~/Pictures`, `~/Movies` and
`~/Library` behind permission prompts, and rooting the file index at the home directory produced a
burst of them on launch, including one asking a terminal for access to Apple Music. `filter_entry`
refuses incidental descent, while a root *inside* one of those folders still indexes normally: a
user who opened `~/Documents/project` asked for it. `default_project_root` prefers `~/Projects` and
its siblings over `~`.

### The project root follows the focused pane

Four surfaces disagreed about which project was open, and the one deciding where an agent wrote was
the wrong one: the pane footer read the pane's own working directory, while the project tag, the
file explorer, the status bar and a Thread's launch directory all read `environment.project_root`,
resolved once at startup and never revisited.

**The decision, taken on 2026-08-22: the project root follows the focused pane's working directory.** A
root fixed at launch and moved only by *Open a different project* was rejected because it keeps the
footer and the tag disagreeing *by design*, which is the whole of the incident.

The root is not only a label. It is the boundary `confined_to_project` compares against, so it
decides which directories the explorer may enumerate, which paths a question from the webview may
reach, and where the next Thread is started. That is why the refusals below are as long a list as
the decision.

**What the root is.** The outermost repository enclosing the focused pane's directory, outermost rather
than nearest because a submodule or nested package is still part of it, and the directory itself
when there is no repository around it. `enclosing_project` answers both, and it is the walk
`default_project_root` already used at launch.

**What moves it.** Three routes, all arriving at `open_project`, the single body for the index rebuild,
the remembered project and the `.tervin/triggers.toml` reload. Each clause names the code and the
test, because this list is the half that was wrong with nothing failing: it said focus moved the
root while the code moved it only for a *click*.

- **A `cd` in the focused pane that lands in a different project.** The pane's own
  directory is the one truth and every other surface is its consequence.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_the_host_resolves_around_it`)
- **Focus moving to a pane that is in one** by click, by `mod+]` or `mod+[`, by switching
  tabs, or by closing the pane in front of it. The trigger is the focused pane's directory
  rather than a list of the setters, because that list was already missing four of them.
  (`focusedPane(s)`, `focusedPane(previous)` in `followFocusChanges`;
  `moves_the_window_to_the_project_of_the_pane_now_being_looked_at`,
  `moves_the_window_when_the_keyboard_moves_focus_to_another_projects_pane`,
  `moves_the_window_when_a_tab_switch_puts_another_projects_pane_in_front`,
  `moves_the_window_when_closing_a_pane_hands_focus_to_another_projects_pane`)
- **_Open a different project_**, from the palette or a `tervin://project/…` link, which
  then holds until the focused pane next reports a directory the root was not decided from.
  (`environment: { ...s.environment, project_root: root }` in `adoptProject`;
  `does_not_undo_a_project_chosen_by_hand_when_that_pane_is_clicked_again`)
- **And a root that has not changed is not a move**, in any of the three: otherwise every
  prompt would be an index rebuild, and picking the project already open would announce a
  change nobody made. `follow_project` refuses it in Rust for the typed route; this is the
  same refusal for the two that arrive already done.
  (`previousRoot !== undefined && previousRoot !== root` in `adoptProject`;
  `does_not_announce_a_move_when_the_project_chosen_is_the_one_already_open`)

**What does not move it.** Each clause names the guard that refuses it, the function that guard is
in, and the test that is the claim.

- **A `cd` into a subdirectory.** `cd crates/inner` is a move inside one project, and
  re-rooting the window there is exactly the risk the decision was taken against.
  (`enclosing_project` in `project_root_for`; `a_cd_into_a_subdirectory_keeps_the_repository_as_the_root`)
- **A pane nobody is looking at.** Following a background pane's `cd` would move the file
  index, `@path` completion and the next Thread's directory with nothing on screen changed.
  (`tab.activePaneId !== paneId` in `followFocusedPane`;
  `does_not_move_the_window_when_the_pane_is_not_the_focused_one`)
- **A remote pane.** `~/src` over ssh may also exist on this machine and be a different
  project, so there is nothing local to resolve that directory against.
  (`pane.remote` in `followFocusedPane`;
  `does_not_resolve_a_remote_panes_directory_against_this_machine`)
- **A pane inside a Thread's worktree.** Those checkouts are outside the project on purpose,
  and the worktree registry is the only thing that widens `confined_to_project`.
  (`worktrees.iter().any(|root| is_within(cwd, root))` in `project_root_for`;
  `a_cd_into_a_thread_worktree_does_not_move_the_root`)
- **`/`, the home directory, and everything above it.** `cd ~` is how a person gets out of
  the way, not how they ask for their account to be indexed, and `cd ..` from there is every
  account on the machine. The refusal is the whole ancestry, in one function shared with
  `default_project_root`. (`carries_no_intent(cwd, home)` in `project_root_for`;
  `a_cd_to_the_home_directory_does_not_move_the_root`,
  `a_cd_above_the_home_directory_does_not_move_the_root`)
- **A directory that is no longer there.** A pane whose working directory was removed under
  it keeps the root where it is, rather than pointing the file index and every confinement
  check at nothing. (`root.is_dir()` in `project_root_for`;
  `a_cwd_that_no_longer_exists_does_not_move_the_root`)
- **A Thread that is already running.** Nothing re-parents a live process: a Thread keeps
  the directory it was spawned with. That is a difference nobody can see, so a root moving
  while something is working puts one line on the notice rail naming both directories. (`runningThreads` in `adoptProject`;
  `names_the_directory_the_thread_keeps_and_the_root_the_next_one_starts_in`)

`ui/src/lib/docs.projectroot.test.ts` reads each clause back out of this section, finds the guard
inside the body of the function named beside it and the test by its name, and reads
`project_root_for` in the other direction, so a refusal added to the code and not written down here
fails too.

## Rules

**Compound commands are split before classification.** `echo hi && rm -rf /` is not judged on `echo`.
Splitting happens on `&&`, `||`, `;`, `|`, and inside `$()` and backticks, before any pattern runs.

**Unparseable is `Moderate` and unenforceable, never `Low`.** A command Tervin cannot inspect is not a
safe command. **Grants key on the exact normalised action**, so approving `rm -rf build` never
licenses `rm -rf /`.

### A level cannot say where a command is pointed

`rules-engine/src/blast.rs` answers a different question about the same string, because the risk
level cannot answer the one a person has in front of an Approve button: `rm -rf node_modules` inside
the worktree an agent was handed and the same line two directories up classify identically and are
not the same decision.

**It reports what a command *names*, never what it will touch**, and the type has two halves so that
stays true. `rm -rf build` names one path and destroys everything beneath it, and a glob is the
shell's, so beside the placed paths sit the `Widening`s, the named reasons the real reach is larger
than the list. What counts as a path is deliberately narrow, since reading every bare operand as a
filename would put invented locations under ordinary commands; every form reaching *outside* a
worktree carries a `/`, a `~` or a `..`. There is deliberately **no count anywhere in the type**:
"17 files" is a claim Tervin cannot support from a string, and false precision under an Approve
button is what makes somebody stop reading the rest of the sheet.

Resolution is lexical, and that is a limit rather than an unfinished edge. `canonicalize` fails for
a path that does not exist yet, so the answer would be missing for exactly the cases a person most
wants placed, and it would put a syscall per argument inside the agent's blocking path. The cost is
symlinks, paid in the safe direction: a path outside the worktree is reported as outside.

### Guided mode says one sentence, or says nothing

`DESIGN.md` allows Guided mode *"exactly one plain-English sentence under a command: no jargon, no
second sentence"*, and `rules-engine/src/explain.rs` returns `Option<String>` so that the absence is
expressible. The `None` is the feature: a mode that always has something to say has to start
guessing at the first line it does not understand.

**Nothing in it parses anything.** A sentence is either the classifier's own `reason` for the most
dangerous thing it found, which the approval sheet already shows verbatim, or a fixed clause from a
small table keyed on the program and subcommand `classify::inspect` has already identified. A
prettier parser written for readable English would eventually disagree with the one that gates the
command.

The table is not a command dictionary and must not become one: every entry is a program whose work
Tervin *already does or already reads*. What is deliberately missing looks like an oversight and is
not. `git push` is out because `git push origin :main` deletes a branch on the remote and carries no
flag saying so; `git restore` and `git branch` are out because `--staged` and `-d` invert them; `git
commit
--amend` rewrites the commit it appears to add.
`a_recognised_program_is_described_by_the_table_and_an_unrecognised_one_is_not` and
`a_reason_that_grew_into_two_sentences_is_declined_rather_than_cut_in_half` hold both edges.

## Agent adapters

`AgentRuntime` + `AgentSession` are the only interface. An adapter translates its runtime's dialect
and reports honestly what it cannot do.

Locks are never held across an `await`: an earlier version held a `parking_lot` guard across one and
produced `!Send` futures and a real deadlock risk, so `ThreadRuntime` holds `Arc<dyn AgentSession>`.
A related trap, found by a test: two `lock()` calls in one struct literal deadlock, because the
temporaries live to the end of the statement and `parking_lot` is not reentrant.

### `LaunchConfig.env` uses empty values as removals

A profile clears account-selecting variables so an ambient value cannot decide which account runs.
Passing those pairs to `Command::envs` sets them to empty strings, and `CLAUDE_CONFIG_DIR=""` is an
empty *path*, not absence, which silently selected the wrong account. `apply_env` calls `env_remove`
for empty values and exists so no adapter can reintroduce the bug.

### An instruction file is reported with who will read it

A user arrives with `AGENTS.md`, `CLAUDE.md`, `.cursorrules` and three more already in place.
Finding them is trivial; `agent-runtime/src/instructions.rs` exists for the part that is not,
whether the runtime you are about to launch will read the one you are looking at. So every file
carries a `Readership` **per runtime**, and the fourth arm is the point: `Unknown` is a generic ACP
agent, which may read anything or nothing. `Injectable` is deliberately not `in_force()` either.

**The table is an observation, not a citation.** The obvious assumption is that Claude Code reads
`CLAUDE.md` and needs `AGENTS.md` passed in; that is false, and the shipped binary is where it was
checked rather than the documentation, which also showed that `.cursorrules`, `GEMINI.md` and
`.windsurfrules` are known only inside its `/init` prompt and its migration adapter, so those are
reported as ignored. `VERIFIED_AGAINST` records the versions, making somebody else's release a stale
note rather than a confident wrong answer.

Discovery reads names and sizes and never contents; contents are read when a user asks to see a
file, or when Tervin injects one into a runtime that reads nothing, and both are explicit actions.
The search is bounded by directories visited rather than by depth, because a depth limit of three
set `truncated` on every real repository, and a caveat that is always on stops carrying information.

### A model endpoint is named by what answered, not by the port it was found on

The probed list in `agent-runtime/src/local/mod.rs` is a set of loopback addresses local model
servers document as their defaults, and the defaults collide: llama.cpp's server, LocalAI, `mlx-lm`
and Text Generation Inference all document `:8080`.

`agent-runtime/src/local/identify.rs` asks a product's own route (`/api/version`, `/props`, `/info`
and one more) and names the row from a top-level key only that product's reply carries. An entry may
be written **only** when the route and the shape of the response were read out of the product's
published documentation, and each carries the document and the date it was checked against; presence
of the key is the whole test, never its value, so a version bump cannot cost a row its name.
Products whose response body could not be checked are candidates rather than identifiers, in a note
saying Tervin did not establish which is there. Nothing is asked of an address until its `GET
/v1/models` has answered, and nothing carries the endpoint's key, because the key was configured for
the model API and not for a route whose semantics Tervin does not know; `SECURITY.md`'s network
enumeration lists it as its own call site for that reason. The same argument decides the *id*: a
built-in endpoint is `local-<port>`, because an id reaches `agents.toml`, a Thread's `runtime_id`
and every table keyed on one.

### The hook client is the same binary

Tervin's `PreToolUse` hook is Tervin itself, invoked as `tervin --tervin-hook <socket>`, and
`main()` checks for the flag before any window or database opens. This avoids a second artefact to
install and makes the hook's path exact: `std::env::current_exe()` rather than a `PATH` lookup that
might resolve to something else. `--tervin-daemon` is dispatched beside it;
[The daemon is the same binary](#the-daemon-is-the-same-binary) says what changes when the process on
the other end holds the user's shells.

## Threads run in parallel, and a worktree is what keeps them apart

Two agents editing one repository land in each other's working tree, so a Thread gets a git worktree
of its own by default. Where it cannot, that is a *value* rather than a silent fallback:
`ThreadPlacement` is either `Isolated` or `Shared { path, reason }`, because "the agent is editing a
checkout of its own" and "the agent is editing the files you are looking at" are different
situations.

There are two shared cases and both are stated. A directory that is not a git repository has no
worktree to make. A repository with **no commits** had to be found rather than reasoned about: `git
worktree add
-b` does not fail there, it infers `--orphan` and hands back an empty directory containing none of the
project, so an agent started in it would find nothing to work on
(`a_repository_with_no_commits_gets_no_worktree_and_says_that_is_why`).

Branch names all begin `tervin/`, so `git branch --list 'tervin/*'` is a whole-set query rather than
a substring guess, and they carry eight hex characters of the Thread id because a listing of full
ids is a wall of noise; the mapping back stays exact because the worktree directory carries the
whole id. A collision is not silent either: `git worktree add -b` refuses a branch that exists, and
the Thread is placed with git's own refusal as the stated reason. **A Thread's directory cannot name
its project, which is why `LaunchConfig` carries one:** an isolated Thread runs in
`<worktrees_dir>/<thread-id>`, so a project name read off the running directory would file every
prompt and every agent Block under a uuid.

**Cleanup never passes `--force`, and that is the whole policy.** git's refusal to remove a worktree
containing modified or untracked files is the only thing between a Thread ending and an agent's
uncommitted work being deleted, so the refusal is kept as the mechanism. A worktree kept that way is
listed with the number of files in it and git's own words for why, counted *after* the refusal
rather than as a second opinion.
`a_thread_stopped_with_uncommitted_work_keeps_its_worktree_and_names_what_is_in_it` and
`two_threads_editing_one_file_each_see_only_their_own_change` run against real repositories and real
`git`.

## Shell integration is injected, not requested

Blocks need the shell to report prompt boundaries, and asking a user to edit their rc file first
would mean the product does not work when they open it. So Tervin injects: `ZDOTDIR` for zsh (with
all four rc shims, sourcing the user's own first and then restoring `ZDOTDIR`), `--init-file` for
bash, `$ENV` for a bash invoked as `sh`, `vendor_conf.d` for fish, `-NoExit -Command` for pwsh. **It
never modifies a file the user owns**, asserted by test, and a hook the user sourced themselves is
detected so it is not loaded twice.

bash also has a flag *removed*, and that asymmetry is worth knowing before touching
`Injection::apply_args`. A login bash reads neither `--init-file` nor `--rcfile`, only
`/etc/profile` and the first of `.bash_profile`, `.bash_login`, `.profile`, and every pane is
launched with `-l`, so for a long time a bash pane loaded no hook at all and said nothing about it.
`apply_args` takes `-l` off a bash launch and points it at a wrapper reproducing the login sequence;
`sh` keeps its `-l`, since a POSIX-mode shell reads the profile files and `$ENV` either way. What no
wrapper can reproduce is `shopt login_shell`, `$0` being `-bash`, and `~/.bash_logout` on exit,
which is the price of the pane having Blocks at all and is stated in Connections rather than hidden.

### A pane's integration state is read from the command line, not inferred from output

The obvious design is to watch for silence, and it does not work, because there is no clock in a
byte stream: a shell at an idle prompt and a shell inside `docker exec` produce the same nothing,
and any threshold turns a slow command into a false report and a fast hop into a missed one.

What the shell does state is the command it is about to run: `tervin.zsh` base64-encodes the
submitted line into OSC 7373 `cmd=` at `preexec`, and `block-engine/src/nested.rs` classifies that
text, so the decision is about something the shell said. `Some(_)` means the prompt *after* this
command belongs to a shell Tervin did not launch; `ssh build-server uptime` and `docker exec api ls`
are deliberately `None`, because the local shell keeps its prompt and the Block around them still
forms.

The three states are named for how much is known. `Entered` is a hypothesis about a command line and
is never rendered, since an `ssh` may land on a host that already has the hook. `Unreported` is
confirmed, meaning bytes came back from inside that command with no mark attached, and it is the
state the pane says out loud. A prompt start, or an exit status for the command that held the
prompt, puts it back to `Reporting`. There is no timer and no threshold anywhere in it.

The three states are named for how much is known. There is no timer and no threshold anywhere in it.

**OSC 7 deliberately causes no transition, in either direction.** That is the line a refactor is most
likely to delete, because a directory announcement looks like a signal of life. It is not a prompt
mark: plenty of shells that will never produce a Block emit OSC 7, so reading it as integration
would be a capability claimed from configuration. The host a pane reports *for* is refreshed by the
next mark instead, so `Block.host` comes from OSC 7 alone and an SSH destination travels as
`env.target`.

The remote install is where "never modifies a file the user owns" needs its qualifier, because
`ZDOTDIR`, `--init-file` and `vendor_conf.d` all require the launch command to be rewritten, which
is not available across an `ssh` hop into someone's own login shell. So the remote install takes the
bargain the explicit local *install* already makes (one fenced region in the startup file, a copy
taken first, Tervin's own hook in a directory Tervin owns) and adds consent: the whole script is
shown before a byte is typed, and it is typed into the prompt the user is already sitting at rather
than over a connection Tervin opened. `shell-integration/src/remote.rs` renders that text and
contacts nothing.

What has been driven end to end is a real nested `zsh` in `tervin-app/tests/blocks_end_to_end.rs`
and real installs typed at real zsh, fish and nushell prompts in
`shell-integration/tests/remote_install.rs`. **No test opens an SSH connection or starts a
container**, which leaves a genuinely foreign host unobserved.

### Completion is the user's own shell answering, and three shells need three drivers

Two alternatives were rejected: a shipped corpus of completion specs goes stale and knows nothing
about internal tools, and running `--help` executes an arbitrary program out of `PATH` to find out
what its flags are. zsh's compsys already knows every spec the user has installed, so
`shell-integration/src/completion.rs` drives a real zsh and reads what it offers. It is in
`shell-integration` rather than `terminal-core` because it reads *rendered* output, which a scanner
that does not interpret the screen cannot hand over.

**There is no common mechanism to abstract over, so there is no abstraction.** zsh can only answer by being driven interactively on a pty, because
completion functions exist only inside a widget context; fish answers a plain subprocess, `complete
--do-complete=`; and bash has the machinery but nothing registers into it on macOS, so its driver
reports either candidates from a completion that ran or `Partial` naming that there was none. A
shell with no driver answers `Unsupported` with a reason rather than failing.
`a_command_bash_has_nothing_for_is_partial_rather_than_an_empty_list` is that distinction.

The zsh driver's awkward parts each fail *silently*, and the failure looks exactly like "this shell
has no completions installed". `-f` skips the user's rc files; `compinit -u -D` stops zsh prompting
about insecure directories and stops it writing the user's `.zcompdump`; `TERM=dumb` disables ZLE
and with it the whole completion system;

Synchronisation decided the design. **ZLE flushes the completion display when the widget returns**,
so a marker printed from inside the completing widget lands *before* the candidates, and the first
version read back an empty listing every time; the terminator therefore has to be a second keystroke
rather than a second statement. In front of all that is a race that is fatal on macOS rather than
flaky: until ZLE takes the tty into raw mode the line discipline owns the control characters, and
`^T` is `VSTATUS` there, so the kernel eats it and prints `load: … cmd: zsh` where the candidates
should be. The driver sends a bare `^G` first and waits for the marker it prints, which is proof ZLE
is running. `git_commit_dash_returns_the_flags_the_users_own_compsys_knows` and
`a_command_line_wider_than_the_pty_still_returns_the_flags_the_shell_offered` run against a real zsh
on a real pty.

**`--help` parsing exists and is off, and the setting says what turning it on means.** Learning that
`mytool` takes `--dry-run` means *running* `mytool`, so `shell-integration/src/help_parse.rs` is
built around one question, did anything execute, and the answer is readable from outside.
`HelpParsing` is a type rather than a `bool`, so it cannot be defaulted into a call by an argument
that was already there. What runs is `<program> --help` and nothing else: never `-h`, which is
`--human-readable` on `df`, `du` and `ls`; nothing else the user typed is passed, so a half-typed
`rm -rf / -` runs `rm --help` and can run nothing else; there is no shell in the path; and a command
word containing a path separator is refused outright. The answer names the binary that was started,
so nothing downstream can present a program's own account of itself as something the user's
completion system knew. Output is bounded twice and both bounds have fired, because BSD `yes --help`
prints `--help` for ever. `nothing_is_executed_while_the_setting_is_off`,
`a_command_the_shell_answered_is_never_executed` and
`a_program_that_writes_without_end_is_cut_off_rather_than_waited_out` are the three claims.

## Configuration a person edits by hand is watched, and keeps the last good value

Three files are read at startup and are meant to be opened in an editor: `agents.toml`,
`terminals.toml` and `mcp.json`. An edit that changes nothing until the next launch is close enough
to not having the file, so `tervin-app/src/config_watch.rs` stats all three every 400ms.

The difficulty is not noticing the change. `ProfileConfig::load` answers a malformed file with a
bootstrap and `McpConfig::load` with an empty set, which is right at startup and wrong on reload,
because a text editor is *always* half-typed between keystrokes and those semantics would replace a
working configuration with a default at the moment someone saved. The reload path goes through
`read`, which has no fallback, and a parse failure leaves the live value where it is and says so.

**What each file's reload delivers is different, and the difference is stated.** `agents.toml` is held
in `AppState::profiles`, so replacing it changes the picker and the next Thread immediately;
`terminals.toml` is held the same way and reaches the *next* pane, since a running pane is a process
already started with a program, a directory and an environment; `mcp.json` is held nowhere, so what
the watch adds there is only *when* the user learns the file is broken.

**Two of those three hold something called a profile, and they are different things.**
`agent-runtime`'s profile names one install or account of an *agent*;
`session-manager/src/terminal_profile.rs` names one *terminal*: a program, its arguments, a
directory, an environment and an appearance. Its `program` is an `Option`, and `None` means "the
user's login shell, resolved at launch" rather than the path `$SHELL` had when the profile was
saved. Its `env` is the mirror image of
[`LaunchConfig.env`](#launchconfigenv-uses-empty-values-as-removals): a terminal profile's pairs are
*additions*, so `FOO = ""` sets `FOO` to the empty string and nothing here removes a variable at
all. The file is written owner-only for the reason `agents.toml` and `mcp.json` are: `env` is where
somebody puts an API token by hand.

A poll rather than a kernel watch, because `FSEvents`/`inotify` is a new dependency and a
per-platform surface bought to be woken sooner about a change a person is about to look at. The
comparison is modification time *and* length, since a filesystem that rounds mtimes to the second
reports two saves a few hundred milliseconds apart as one. `tervin-app/tests/config_reload.rs`
drives this over a real `AppState` and asserts the live profiles are byte-identical after a
malformed save.

## The files the panel has open are watched; the tree is not

`tervin-app/src/open_files.rs` is the second watcher, and the first thing to say is what it is not.
The file explorer refuses to watch a directory, because a watcher on a repository is a permanent
background cost for something you look at occasionally, and rows that move while you are reading
them are worse than rows a few seconds old. **That decision is about the tree and it stands.**
Nothing here is recursive or walks a directory, and the only thing it can make move on screen is a
line about the file you already have open.

The gap it closes is real. `fs_write_text` compares the whole file against the bytes the panel read
and refuses a write over somebody else's edit, but that check runs only when Save is pressed, so ten
minutes of typing against a file an agent rewrote in the first thirty seconds ended in a refusal
with all of that work behind it. Registration is explicit at both ends, `fs_watch_open` and
`fs_watch_close`, so the watch set is exactly what is on screen, and a caller that stops closing
files is refused with a sentence rather than silently unwatched. **A watch that could not be
established is reported as not established:** `WatchedFile` carries `watching: false` and the
operating system's own sentence, so the panel knows the only protection left is the check at Save.

What "changed" means here is what it means at Save: a SHA-256 of the bytes against the digest of the
text the caller passed in, so an event is *what is on disk is no longer what you opened* rather than
"the mtime moved", which would have reported a `touch`, or a formatter that rewrote a file with the
bytes it already had, as a conflict Save would then accept. The baseline is the caller's own copy
and never a fresh read, because a read taken at registration would hash whatever is on disk at that
instant and quietly adopt a change made between the panel's read and the registration. Tervin's own
save moves that baseline with it, which is why `save_project_text` exists beside
`write_project_text`.

**Attribution is three answers and deliberately not one scale.** A file inside a checkout `place_thread`
cut names that Thread, because Tervin created that directory for it and gave it to no other, which
is a statement about the tree rather than a guess about the writer. A file in a directory a
*running* Thread shares says *may have*, because the user's own panes and every other sharing Thread
write to the same tree. A file nothing can be placed against is not attributed at all.
`AppState::thread_locations` is what makes the middle case answerable.

`tervin-app/tests/open_file_watch.rs` drives all of it against real files, a real second writer, a
real `git worktree add` and the real save path;
`a_file_another_writer_changes_is_reported_while_it_is_still_open` and
`tervins_own_save_is_not_reported_as_somebody_elses_change` are the two halves that have to hold
together, and `a_checkout_whose_thread_has_stopped_does_not_claim_that_thread_made_the_change` is
the attribution the honesty rule is most likely to lose.

### The text cap is an editor's number now

`MAX_TEXT_FILE` was a mebibyte, and the largest file in the tree,
`crates/tervin-app/src/commands.rs`, is about 651 KB, within a factor of 1.6 of it. Four mebibytes
admits every source file here six times over and still refuses a core dump, a database, a heap
snapshot or a model checkpoint by size alone, before a byte is read. What is *not* measured, and is
written in the constant, is how a file near the cap behaves in the panel's `<textarea>`, which is
handed its whole value again on every keystroke.

Over the cap is a refusal naming both figures, never a truncation, because truncating in an editor
means saving part of a file over the whole of it. A file that is not UTF-8 is refused by name for
the same reason: a wrong round trip through Save is data loss with a green tick on it.

## Sessions that are not Tervin's: tmux, zellij, and a saved connection

Three ways into a session this process did not create, ending in a protocol Tervin speaks, a CLI
Tervin calls, and a record Tervin stores. What they share is that the far side is somebody else's
program, and Tervin may not claim to know more about it than the far side said.

### tmux control mode is spoken, not reimplemented

`session-manager/src/tmux_control.rs` is the one deliberate exception to that crate's "attach, do
not reimplement" rule. Tervin still runs the user's own `tmux` binary, config, keybindings and
server, but speaks `tmux -C` over pipes instead of rendering its screen into a single pane, which is
what lets a tmux window become a Tervin tab and a tmux pane a Tervin split. The protocol is
implemented and the multiplexer is not, which the module's own `capability_for` states and the user
is shown verbatim.

`tervin-app/src/tmux_cc.rs` exists so that boundary could stay where it is. `session-manager` speaks
the protocol and knows nothing about panes or tabs; `tmux_cc` owns the live connections and the maps
between tmux's names and Tervin's, minting a `PaneId` per tmux pane at attach.
`AppState::pane_write`/`pane_resize`/`pane_close` ask this host *before* the PTY registry, which
lets a control-mode pane share the ordinary `pty_write` door, and the router lives in `AppState`
because neither registry may know the other exists. When the stream ends, the panes are told control
mode ended and nothing more, the `pane://supervisor-lost` pattern, because no process was observed
exiting.

### zellij gets its CLI, because there is no protocol to speak

zellij has no machine-readable protocol streaming pane output and layout events the way `tmux -C`
does, so the window-becomes-tab mapping has nothing to be built on and
`session-manager/src/zellij.rs` holds a capability where `tmux_control.rs` holds a protocol. The
bound is stated in zellij's name and not in Tervin's, and that is the decision rather than the
manners: "Tervin does not map zellij windows to tabs" names the wrong party and reads as a backlog
item, so the note ends at "until zellij ships one" and
`the_stated_bound_is_zellijs_missing_protocol_and_not_a_tervin_limitation` holds the subject of that
clause where it belongs. The four `Located` arms are answered the way `tmux_control::capability_for`
documents, because collapsing an unproven absence into an established one told a user with a
Homebrew install to go and install one.

What zellij offers from outside a session is its CLI, carried here as a `Verb`: new tab, new pane,
rename, go-to, and the two read verbs. `args_for` builds the argv and nothing else may, because an
audit row, a gate and a spawn that each render "the same" command will drift, and the drift stays
invisible until the words approved and the words run are different.

**A verb reaches a session through Tervin Rules or it does not reach one at all.** `runZellijVerb` is
the single caller of the actuator: it asks the host to render the line, puts that line through
`rules_evaluate` as a user action, waits for the sheet when one is required, and calls
`zellij_action` only on a final allow. The palette offers the four to a pane *Tervin opened* onto a
session, reading the name off the pane's own `LaunchSpec`, because a pane where somebody typed
`zellij attach work` is running bytes on a PTY and reading a session name out of them would be a
guess. That is also the one consent case where a picker's safeguard, reading the line at your
prompt, is unavailable, so the consent moves to the gate over one host-rendered command never
composed from pane state.

Two limits are written here rather than left to be found. **The audit records none of it:**
`evaluate_action` writes its rows only for a trigger, and a `zellij action` line classifies `Low`
with no shipped rule naming zellij, so the usual decision is `Allow` and nothing is written; what
*is* recorded is a decision somebody took, by `resolve_request`. And **a sheet can be raised for an
unobvious reason:** the shipped `RequireApproval` rules are unanchored patterns read against the
whole line (`policy.rs` step 2) and a tab name is part of the line, so renaming a tab to `git push
--force` is held under the "Force push" rule's own sentence for an action that pushes nothing.
`commands::tests::zellij_gate` pins the sheet it produces, with the risk chip at **low** because
`risk` is still the classifier's while the reason says "Overwrites history on the remote." Reading
inside a quoted argument is deliberate and stays, since `sh -c 'git push --force'` has to be caught,
and over-matching fails towards asking; the palette's rename box says so before the name is typed.

So the claim the route earns is that the line judged is the line run, and that the deny,
denied-at-the-sheet, edited-command and word-we-do-not-know paths each send nothing, all four
exercised in `palette.zellij.dom.test.tsx`. The half that needs a person and a real session has not
been driven.

### A zellij layout is geometry, and geometry is portable

`session-manager/src/zellij_layout.rs` reads a KDL layout file into a pane tree, and it is the one
zellij route that never touches zellij: a layout is the artefact zellij users commit and share, and
what Tervin takes from one is the arrangement, opened as Tervin's own local panes with Blocks and
the shell hook.

The tree crosses IPC in `ui/src/lib/panes.ts`'s own vocabulary, `row`/`column`, a `type` tag, one
fraction per child, so no translation step stands between the parser and the tree the window draws;
Everything in the file that is not geometry is either named in a note or refused by name: a plugin
pane, a floating pane, a swap layout and an absolute `size=5` each come back as a sentence, while a
`pane_template` refuses the whole file, because expanding one is running zellij's layout engine and
a reader that guessed would produce a shape the user never wrote. That refusal names the route that
does work, importing what `zellij action dump-layout` writes. Building the nesting out of
`splitPane` calls would have flattened the file's shape, because that operation splits a *leaf*.

The window's half is `openZellijLayout`, which builds each tab through `fromShape` in `panes.ts`:
the one way to build a tree from outside that module, and the only place its two invariants are
restored. Building the nesting out of `splitPane` calls would have flattened the file's real shape,
because that operation splits a *leaf* and a tab whose root is a column of two rows has no leaf to
split at the top. A command a layout carries is typed at its pane's prompt and never submitted.

### A saved connection is stored, and a row this version cannot read survives the write

`Connections::discover` re-reads `~/.ssh/config`, `/etc/shells`, tmux, zellij and `/dev` on every
call, which is right for a list of what exists on the machine and useless for a list of what the
user chose to keep. So `tervin-app/src/connection_profiles.rs` puts a named connection in the
workspace database's key-value table rather than in a fourth config file to find, migrate and
explain. What is stored is an id, a label, a kind and a directory: no host, user, port or
credential, because `ssh` re-reads the same config and a copy taken at save time diverges the moment
a `Match` block applies. The launch spec is resolved on read, so the row previews the command the
current config produces.

**The stored value is parsed one element at a time, and a row that fails is carried through the next
write untouched.** That is "do not drop what you cannot classify" applied to storage: the row is
kept, and `SavedConnections::unreadable` carries one sentence per row that did not parse, rendered
verbatim.

## The project's `.tervin/` is somebody else's text

The three files above are ones the user wrote on their own machine. `.tervin/` is committed to the
repository, which is the point of it, so it arrives with `git clone` from whoever wrote it, and
every file in it is a command line. The boundary is drawn around the directory rather than around
any one surface that reads it.

**Discovery cannot run or write anything, structurally rather than carefully.**
`block-engine/src/workspace_dir.rs` walks `.tervin/{workflows/*.yaml, notebooks/*.md, commands.toml,
layouts/*.json}` from a root passed in and returns plain values; `workflow.rs` parses Warp's
published format field for field, plus Tervin's own `steps:` for the multi-step case Warp's format
cannot express; `notebook.rs` parses a markdown document in which a fence is a cell only when its
info string carries the token `tervin`, because a repository's markdown is full of fences that are
examples. None of the three has a write path or a process route, and
`no_route_here_writes_or_runs_anything` scans the shipped half of all three and fails the build if
one appears.

Bounds exist because the input is somebody else's: 512 members, 256 KiB per member checked from the
directory entry so an enormous file is *named* without being read, and four levels of nesting.
Hitting one sets `truncated` rather than presenting a partial listing as complete, and directory
symlinks are not followed, because a cloned repository can link to `/`. The YAML parser underneath
is `serde_norway`, whose transitive `unsafe-libyaml-norway` means the code reading a cloned
repository's files is not memory-safe Rust; that is written beside the dependency in `Cargo.toml`.

**Consent is recorded over a digest, not as a flag.** `Workspace::digest` is a SHA-256 over each
member's name and its own bytes, or for a file that could not be used the sentence saying why, every
field length-prefixed so a file named `ab` beside one named `c` cannot feed the hasher what `a`
beside `bc` does. It is computed inside the same read that produced the listing, so the fingerprint
is of the bytes the user was shown, and it covers file *contents* rather than parsed documents,
because a notebook's fenced commands and a layout's panes are not parsed at that stage. The states
are `unasked`, `given` and `stale`, with deliberately no `declined`: withdrawal deletes the row,
because "never asked" and "taken back" have to lead to the same place. An unreadable record reads as
`unasked`, which errs toward asking twice, and a `git pull` that rewrites a workflow reads as
`stale`.

**The gate is on submission, not on reading.** `workflow_plan` and `notebook_plan`, the routes that turn
a committed file into the exact lines a run would submit, refuse with `workspace_not_enabled` until
consent is on record for the directory *as it is now*. `notebook_open` and both export commands are
ungated: consent gates a committed command line reaching a prompt, and reading a document is not
that.

**A path from the UI is matched, never joined.** `workflow_plan`'s `path` is compared against what
discovery found rather than resolved against the filesystem, so `../../../etc/passwd`, a notebook
and a workflow that did not parse are all `no_such_workflow` rather than traversals to catch.
`notebook_save` is the one write route and the one path that cannot be matched against a listing, so
it is checked component by component. What none of this is: containment of a webview that can call
`pty_write` anyway. What it removes is a path where a cloned directory's contents reach a shell with
nobody having read them.

**A notebook's output is never in the notebook.** The file is committed, and output routinely carries a
token, an internal hostname and somebody's home directory. A run is recorded as a `tervin-run` fence
holding a Block id, a time, an exit code, a status and the command, and the output resolves through
the Blocks store, where `history_set_retention` governs its lifetime. A reference the store cannot
resolve is reported as unresolved and never as "aged out", since retention dropping an id and a
reference arriving with somebody else's commit are indistinguishable from here. Export is where
output may be written into a document, and the sentence saying so goes *in the exported file*,
because the file outlives the window.

Two consequences elsewhere. `.tervin/` is invisible to the file index by construction, since
`file-index` builds its walker with `.hidden(true)`, so the palette's workflow and notebook rows
read the discovery listing rather than search results. And a layout there is JSON rather than TOML,
because a launch configuration *is* a `SessionSnapshot` and re-encoding it would need a second Rust
implementation of the pane tree; Rust reads only the identifying header, so `block-engine` never
acquires an opinion about what a pane is.

## Compiling is not running, and one enum says which

`tervin-core/src/platform/` answers two questions that used to have two enums between them: *which
machine is this*, and *what is it honest to claim here*. A control socket wants to know whether it
is a Unix socket or a named pipe, not merely that it is not macOS, and two enums for one question is
how a build ends up believing both at once. There is one now, with named arms and an `Other` that
keeps anything unlisted from being rounded to the nearest neighbour.

**The honest half is `exercised`, and it is a fact about people rather than about code.** Tervin
compiles for any Unix and has been run on one platform. A pseudo-terminal layer with no
macOS-specific assumptions will very likely work on Linux, and *very likely* is not what `Supported`
means anywhere else here, so on a platform nobody has run **nothing reaches `Supported`**, however
portable the implementation plainly is. A row moves when somebody runs it, and the table says what
stands in meanwhile: ConPTY for the pseudo-terminal, a named pipe with a security descriptor for the
socket, Windows Hello for Touch ID, WSL for tmux and zellij.

### Three traits, and what a trait is not

`platform/pty.rs`, `platform/control_socket.rs` and `platform/biometrics.rs` are those answers
written as the shape a port has to fill, and `PlatformCapabilities` takes its three levels from the
same three functions the rows are built from.

**Three rather than seven, and the cut is not arbitrary.** A window close, a notification, a multiplexer and a shell hook all
degrade to a sentence Tervin can say plainly while still being a terminal. The other three cannot be
routed around: a pane with no pseudo-terminal is not a terminal, a control socket with the wrong
access control is a security claim rather than a missing feature, and a biometric gate that cannot
ask has to refuse rather than pass, so "cannot ask" has to be a value somebody can hold.

Each trait is implemented by the one implementation there is: `terminal-core`'s `PtySession`,
`tervin-app`'s `CtlServer`, and `macos.rs`'s `touch_id::platform::Device`.

**A trait is structure and never a claim.** Writing ConPTY's shape down moves Windows no levels,
`Platform::exercised` is untouched, and `writing_the_traits_down_did_not_upgrade_a_single_claim`
says so. What the traits buy is that the second implementation is a file somebody fills in rather
than a `#[cfg]` fork inside `terminal-core::pty`.

Two of the three carry an obligation a test holds rather than a compiler.
`the_socket_reports_the_access_control_it_actually_applied` stats the socket and its directory
against what `ControlSocket::access_control` returns, because those numbers are constants and a
constant is a claim; a Windows implementation owes the same of its security descriptor. And
`Biometrics` is deliberately *not* `macos::touch_id::Sensor`: that trait is the injection point a
test double may answer, and this one is the platform seam, because a Settings row claiming a machine
has a sensor because a double said so is fake feature parity.

### Windows has boundaries and nothing behind them

Three traits with a Windows arm in their doc comments is exactly the shape of work that gets read as
a port in progress, and it is not one. **Nothing in this repository runs on Windows, nothing is
being written to, and `platform/mod.rs` still says the application does not start there.** The
pseudo-terminal row is `Unsupported`, and every pane depends on it. What the traits buy is four
separable pieces with a named shape each, each weeks rather than days, and none started:

- **ConPTY behind `Pty`.** `CreatePseudoConsole` and a pipe pair, driven by a reader thread pushing into
  the same sink. This decides whether the application starts at all.
- **A named pipe behind `ControlSocket`.** Not a port of the ctl server, whose listener, bounded line
  read, verb table and audit row are already portable. What is Windows' is the address and the access
  control, a security descriptor rather than two sets of mode bits, granted to a different set of
  principals, with a different failure mode when it is wrong.
- **Windows Hello behind `Biometrics`.** `UserConsentVerifier`, whose availability and three-way verdict
  already match the trait's shape.
- **A Job Object where a process group is.** The only one with no trait, because it is not a seam:
  `Pty::kill` promises only that the child was *asked* to end, and on Unix that is a signal to a process
  group a process may catch. Windows' equivalent ends a Job Object, a different guarantee, and the
  honest place for that difference is the sentence on `kill`.

### The one decision a Linux build takes for you, and where it says so

`tervin-app/src/linux.rs`. macOS hands Tauri a `WKWebView` with nothing to configure; Linux hands it
WebKitGTK, whose DMA-BUF renderer draws **a blank window**, not a slow one, on a machine running
NVIDIA's proprietary driver, and a person looking at an empty window has no way to guess that
`WEBKIT_DISABLE_DMABUF_RENDERER=1` is the fix. So Tervin looks, at the top of `run` and before any
thread exists to race the write, for `/proc/driver/nvidia/version` and `/sys/module/nvidia/version`,
files the proprietary module creates and `nouveau` does not. It is in Rust rather than in each
package's launcher because four launchers are four copies of one decision, none covering `cargo
run`.

Two things about it are the honesty rule rather than the feature. **A value you set is never
overwritten**, in either direction, and *"the user already answered"* is the first branch rather
than the last. And `Nvidia` has three arms: a container with neither `/proc` nor `/sys` mounted
answers "no marker" to every question, and reporting that as *no NVIDIA here* would state a hardware
fact nothing established, so `Unreadable` changes nothing and names the variable in the log, the
distinction `binaries::Located` draws between `Unproven` and `NotInstalled`. The `webview_rendering`
row in `platform/mod.rs` says that out loud, and it is `Partial` on Linux because nobody has run it.

## Tervin as an MCP server, and the page it had to argue with

`tervin-app/src/mcp_server.rs` hands an agent the ledger over stdio. It exists because an agent
working in a repository has what it read a moment ago and what it was told, and does not have what
*actually happened*: which commands ran, which failed, what a gate refused.

**`EXTENSIBILITY.md` refuses a plugin API and states a four-condition bar for revisiting an
out-of-process one. This is written against that page rather than around it**, and the conditions
are met. MCP is a published protocol Tervin does not own and cannot quietly change, which is the
condition nothing had met before. It runs in a separate process over stdio. It draws no chrome. And
every answer is attributed in the Ledger as an external actor, because a process on the far end of a
pipe cannot prove who it is, only that it runs as this user.

**Every tool is read-only, and that is the design rather than the first slice.** It keeps the whole surface on one
side of the gate: nothing to classify, nothing to approve, and no route from a client to a shell.
**It is off by default, and by its own switch rather than `ctl`'s**, because turning on a socket
that can type at a prompt and turning on the handing of history to an agent are two different
decisions.

What it will not send is the egress rule in code rather than in review: no command output, no file
contents, no environment. Rows are built field by field instead of derived, because a
`#[derive(Serialize)]` sends whatever the struct grows next, and the next field added to a ledger
row will not be chosen with a model's context in mind. The one thing it states rather than leaves to
be inferred is whether a gate was real, because "was anything actually stopping this" is the one
thing an agent must not get wrong about Tervin.

## The ledger is a table nothing may change

`block-engine/src/run.rs` holds what a Run is and how it is sealed; `tervin-app/src/ledger.rs` holds
the narrower question of **when Tervin knows enough to write one**.

A Run is one thing that ran, with three fields nothing else carries together: **who** asked,
**whether the gate was real**, and a position in a hash chain. It is not a second copy of a Block; a
command Run points at the `blocks` row holding its output, and `blocks` remains the mutable,
in-flight view.

**A row is written once, at the moment the outcome is known, and never updated**, because a row written
at the start and updated at the end would break every seal after it. The cost is that work in flight
is not in the ledger, which is the honest shape: the fleet view owns live state. There are exactly
two moments where an outcome becomes known, a Block finishing and a gate refusing, and a refusal is
*in* the ledger, because a record only of what executed is one with the refusals edited out.

**Append-only is a mechanism, not a promise.** Two SQLite triggers abort any `UPDATE` or `DELETE` on
`runs`, defending the chain against Tervin's own future code. They are not a security boundary and
must never be described as one: anything that can write the file can drop them.

**Tamper-evident, not signed, and the distinction is load-bearing.** An intact result means the file has
not been edited by something that did not know how, and proves nothing against a determined local
attacker who can recompute the whole chain. Signing needs somewhere to keep a key, and there is
nowhere honest to put one in an application that ships unsigned, which `SECURITY.md` explains.

The gate on a command Run is read back out of the `audit` table rather than kept in a second place
that could disagree. With no audit row the Run says `Ungated`, "no rule asked", which is exactly
true for a command a person typed and the weakest thing that can be said about anything else. A
ledger that understates its own involvement is recoverable; one that overstates it is the whole
product broken.

### An under-claim is still a false sentence, and there were two keys' worth of them

`Store::gate_for` keys on a **Thread**, which only an agent's command has. A trigger's command and a
`send-text --submit` write the same `requested`/`decided` pair with `thread_id` NULL, so an
enforceable rule would hold a trigger's `cargo fmt`, allow it, and the Run still said `Ungated`.

`Store::gate_of_decision` is the second key, and it is the **row's own id**, kept by whichever
dispatcher wrote it and carried on the origin until the ledger claims it. **The origin carries a
pointer and never a verdict**, so the queue cannot become a second opinion about what was allowed, a
dispatch is matched in the pane its bytes went to, spent once, and inside five seconds, and every
way of failing to find a decision lands back on `Ungated`. `Gate::Observed` still has no producer
anywhere: it is what the enum reserves for an action Tervin watched and could not have stopped, and
inventing one to fill the arm would be the claim this section exists to prevent.

### There is no under-claiming direction for a name

`Ungated` on something Tervin did gate says less than the truth and can be corrected later; `human`
on a command a trigger dispatched says *a person at a prompt in this window* about work nobody was
present for. A row may under-claim. It may not mis-attribute.

A Block carries a `thread_id` when an agent ran it and nothing when anything else did, so the ledger
had two answers where there are four actors. `tervin-app/src/origin.rs` is the missing half of that
join, a sibling of `trigger_capture.rs`: a bounded in-memory queue written by the thing that
dispatched and drained by the thread that writes the ledger row. **It is not a second copy of the
audit trail.** The actor is in the `audit` table and cannot come from there, because a claim has to
be consumed and that table is append-only by contract, and because what it stores is a rendered
sentence (`trigger “Rust error”`) a structured `Actor` could only be *parsed* back out of.

**The hazard is the join, not the queue.** A trigger dispatching `pnpm build` and a person typing it a
moment later are the same string, so a claim requires all of: no Thread on the Block, the same
command line, the same directory, the pane the bytes went to, a start inside five seconds, and
nothing having claimed it already. Any one failing leaves the row `human`.
`a_person_running_the_same_command_after_a_trigger_did_is_still_the_person` and
`a_command_the_socket_submitted_is_recorded_in_the_ledger_as_the_tool_and_not_as_the_user` are the
two halves.

**An allow is not a dispatch, and that distinction is the whole safeguard.** `lib/steprunner.ts`
re-checks the line, the pane and the cancellation flag *after* the answer, and any of those ends the
run with nothing written, so an origin filed on the allow would wait there with a trigger's name on
it for the command the user then types. An origin is therefore born **gated**, not claimable at any
age, and only a write to a pane promotes it to **dispatched**: `ctl::send_text` writes the pane
itself, and a trigger is promoted by `pty_write`. What tells that write apart from somebody typing
is CLAUDE.md's own invariant, *"`steprunner` appends the carriage return; nothing else in `ui/src`
does"*.

Three residual cases remain, each bounded by the window, the pane and consumption, and none of them
zero: a person typing the byte-identical line at that same prompt inside the gap between the write
and the shell announcing it; another single write of that line arriving first, from a paste with a
trailing newline or a workflow step in the same directory; and two triggers proposing one line whose
writes land in the opposite order to their gates, which swaps their two names. Nothing on this path
may be described as attribution that cannot be wrong.

### The third unattended route is a person, and that is the answer

A `.tervin/` workflow or notebook step asks Tervin Rules as `ActionContext::user`, so its Run is
`human`, and that is a decision rather than a default. A picker's safeguard is reading the line at
your own prompt; a sequence's second step is meaningless until the first has run, so the consent
moves earlier and is given over every line at once, in a surface that lists them. The person who
read that list and pressed Run is who is asking for step three, which is also why a step is the one
thing in `ui/src` allowed to press Return. `evaluate_action`'s own test for the question agrees: it
wrote its audit pair only for an actor that was not the user, because a person putting a command to
the gate can see the answer on screen, and a step's approval sheet has somebody on the other end,
which is why `waitForAnswer` is untimed. A trigger fails that test.

**Every route in is that press, and it was checked rather than assumed.** Four call sites reach
`startStepRun`: `Workflows.tsx`, `Notebook.tsx` and `TasksSurface.tsx`, each a button under a listed
sequence, and `lib/triggers.ts`, the one caller with nobody at the keyboard and the one that sets
`trigger`. A trigger cannot reach a committed sequence, since `TriggerAction`'s `Run` carries a
command line rather than a workflow's name, and AppleScript's `run workflow` resolves a name and
*opens that workflow's consent surface*, submitting nothing.

**A fifth `Actor` arm was declined.** `Actor` is the same four actors `rules_engine::ActionContext`
distinguishes, because a ledger that grouped them differently from the gate that classified them
would answer "who did this" in a vocabulary the decision was never taken in, and there is no fifth
*kind* of asker, only a person using a tool. Recording *which* sequence beside a `human` actor has
nowhere to go: a new field on `Run` changes the sealed canonical form of every row ever written.

**What the answer cost.** Because a step asks as the user, no audit row was written for it and its Run
carried `Gate::Ungated` beside a command Tervin held and enforceably allowed. The pair is written
now, and the origin carries the id to the Run via `PendingOrigins::gated_for_a_step`. **The actor
did not move with it:** that origin names `Actor::Human`, the value `ledger::actor_of` reaches for a
Block nothing claimed.

**What is still under-claimed, in all three routes.** A step held for approval is answered minutes later
and reaches a prompt outside the window an origin lives in, so its Run says `Ungated`; a step whose
audit write failed carries no id and says the same; and a step gated but never submitted lends its
gate to nothing, which is
`a_step_the_rules_allowed_and_nothing_submitted_lends_its_gate_to_nothing`. All of it rests on one
fact nothing enforced: a caller of `startStepRun` that does not set `trigger` is a caller a person
pressed, and `every_sequence_a_person_did_not_start_names_who_did` is set equality between the
callers on disk and a table naming how each one's consent was given.

## One query, several stores, and no order between them

Universal search asks every store Tervin keeps and labels each answer with where it came from. It
can only live in `tervin-app`: `Store`, `GitService` and `FileIndex` meet on `AppState` and nowhere
below it, and giving a lower crate a second one of them would be exactly the dependency the layout
prevents.

**Ranking between sources is deliberately absent.** Hits come back source by source, because a single
merged order needs a score comparable across an FTS5 rank, a fuzzy path score and a commit date, and
there is no such score. Grouping is the honest shape of that, not a stage on the way to something
better. The spec's ten sources are not ten indexes either: commands, output and errors are three
*columns of one Block*, so they are content-type filters rather than three fan-out arms returning the
same Block three times.

**A source that found nothing and a source that could not be asked are different facts.**
`SourceReport` carries `unavailable` and `partial` separately, and `partial` is set only where the
search was bounded *before* matching began: FTS5 and the fuzzy matcher consider every row, while
`git log` and the project index walk stop early, so a miss there is not evidence of absence.
`Sessions` is a declared absence rather than a source at all, since the history schema has no
session record to search. `nothing_claims_a_session_source` and
`outside_a_git_repository_commits_are_unavailable_with_a_reason_rather_than_empty` hold both halves.

**Live scrollback is searched in the renderer**, which follows from an invariant rather than from
convenience: a pane's buffer lives inside its xterm instance and never crosses IPC, so the host
cannot be asked about it. The search box scans the panes in this process and merges the group in,
five lines per pane against the twenty a host source gets, because this group is divided between
panes and the others are not.

## Tasks have a count, and no denominator

A task is work Tervin started that outlives the keystroke asking for it, has a beginning and an end,
and is worth looking at while it runs. The model is `tervin-core/src/task.rs` and the registry is
`tervin-app/src/tasks.rs`; indexing a project and pruning old history are the two producers, and
both wrap work Tervin already did silently.

`TaskProgress` has `done` and a `unit` and deliberately **no `total`**, and that absence is why the
type exists rather than a fraction. A denominator is a claim about the future, and none of the
sources can make it: a directory walk does not know how many files it will find until it has found
them, a `DELETE` reports the rows it removed, and `subagent.progress` reports `tool_uses`,
`total_tokens` and `elapsed_ms` with no denominator for any of them. A determinate bar drawn over an
invented denominator is read as a promise about when the work will end.
`progress_is_a_count_that_no_bar_can_be_drawn_from` asserts that on the wire format. Neither
producer can be asked partway through, so a task is `Running` with no number and then finished with
one. `TaskKind` is a closed enum, short on purpose: a variant arrives with the code that produces
it.

Neither producer can be asked partway through, so a task is `Running` with no number and then
finished with one, said out loud rather than papered over with an estimate. And `TaskKind` is a
closed enum, short on purpose: a variant is added together with the code that produces it.

## macOS integration is a table of levels, not a panel of switches

The mockup's Settings has a macOS tab with four groups and nineteen switches; this build has two
Tauri plugins and one window. Drawing those switches would be the fake feature parity `DESIGN.md`
rejects by name, and leaving the tab out would make the largest designed-and-unbuilt surface in the
project a silent absence rather than a stated one.

So the section exists, in `tervin-app/src/macos.rs`, and every row carries a `CapabilityLevel`
instead of a toggle. The type makes that more than a convention: `Unsupported` cannot be constructed
without a reason and `Partial` cannot be constructed without a note. Twenty-two rows against the
mockup's nineteen, and four differences are deliberate: Shortcuts.app and the URL scheme are
*split*, since one is blocked by code signing for ever and the other is a bundle declaration with a
security constraint; "Screen Time and Sleep" is *renamed* to what the row describes, since Screen
Time is parental controls and has no bearing on whether a build finishes; "AppleScript" answers no
mockup switch at all, because a table that did not state a surface other processes can drive would
be hiding a capability; and "Close, hide and quit" was added when the red button stopped ending the
process and started putting the window away, a rule that lives in `tervin-app/src/window.rs` and is
`Partial` because a close request reaches an application from the window server and no binary `cargo
test` builds has a connection to one.
`the_section_answers_every_switch_the_mockup_drew_and_names_each_difference` holds the count.

One row is not declarative: following the system light/dark setting is `Supported` only once this
window has answered the question. `tervin-app/tests/macos_capabilities.rs` reads the crate's own
manifest and holds each notification row to what the build can reach, so
`away_from_the_mac_the_section_is_one_stated_absence_rather_than_twenty_wrong_rows` and
`a_notification_row_cannot_claim_a_banner_while_nothing_here_can_post_one` fail first.

**Touch ID lives in `commands::resolve_request`, not in the approval sheet.** It runs before
`RulesEngine::resolve`, whose first act is to take the request out of the pending set, and a
confirmation asked after that point would already have destroyed the thing a refusal exists to leave
standing. Putting it in the sheet would also make the banner and the menu bar extra two ways around
it, so both inherit it instead; the prompt blocks on the thread that draws every window, so the menu
handler hops off it before calling in.

**A `tervin://` link may say what to look at, and may not say what to do.** macOS hands one to this
process from whatever produced it, with no gesture behind it beyond a click on text that need not
say where it goes. That is true by construction: `Navigation` has two variants, a directory and a
Thread already on record, and no variant carries a command, a prompt, a program, a setting or bytes
for a pane. What the parser adds is that everything else is refused *by name*, so a link that did
something surprising can be found in the log. `nothing_on_the_link_path_can_run_a_command` scans for
the second half and `the_allowlist_is_two_verbs_and_neither_of_them_is_a_thing_to_do` for the first.

### The global hotkey is registered by the host, never by the webview

Calling `tauri-plugin-global-shortcut`'s own commands from JavaScript would mean granting
`global-shortcut:allow-register` to the web content: the power to take any chord on the machine
*and* to choose what pressing it does. None of it is granted. The plugin's commands appear in no
capability file, the chord is registered by `tervin-app/src/hotkey.rs`, and the only thing a press
can reach is the toggle and the window it decides about. It is unset by default, because a chord
chosen for the user on first run takes it from whichever application already had it.

**"Registered" means the operating system accepted it, and nothing beyond that.** The status flag is set
from the return of the registration call and never from the fact that a chord is stored, so a chord
the OS refused stays visible in Settings with the refusal beside it. What acceptance does not prove
is that the chord will ever arrive, since a combination the window server keeps for itself can be
accepted here and swallowed before any application sees it, so the copy says "registered with the
system", never "working". `nothing_is_registered_until_the_system_has_taken_it` holds the flag to
the call.

## What Tervin can see of the machine it was opened on

`tervin-app/src/onboarding.rs` is one read-only survey, composed from the subsystems that already
answer these questions: `agent-runtime` for installs and agents, `shell-integration` for the hook,
`session-manager` for shells, SSH hosts and multiplexers, `file-index` for the project walk.
`tervin-app` is the only crate allowed to depend on all four at once. Nothing in it writes, and
nothing in it leaves the machine.

Four rules shape it, and all four are the honesty rule wearing different clothes. **A source that is
not there is absent from the answer, never present with zero:** every field is an `Option` omitted
from the JSON entirely, so there is no shape the interface could use to draw a row reading "VS Code:
0 settings".
**The items, never the counts:** "six folders added" can only ever be the length of a list of six real
paths that came back with it, which is
`every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns`. **A probe that failed is
not an absence:** `available: false` covers both an agent that is not installed and one whose search
could not reach a conclusion, and only the first is an observation, so the second arrives as
`Presence::Unknown` carrying its reason. And **reading and applying are two halves, deliberately not
connected:** there is no shape in `Choices` meaning "everything you found", the apply path writes
only what it was handed and names the file for each thing it wrote, and
`declining_every_item_changes_nothing_on_disk` is the case that matters most.

The ANSI palette is the part most likely to be mistaken for decoration. oh-my-zsh, powerlevel10k,
starship and spaceship all draw themselves out of the sixteen ANSI colours, so **the palette is the
user's prompt**: carrying a font across without it moves someone's prompt onto colours that are not
theirs. `session-manager/src/palette.rs` reads iTerm2, Ghostty and Alacritty and converts **only
from sRGB**, because a palette held in Display P3 rendered unchanged is a colour on screen that is
not the one the user tuned, and a file naming another colour space is refused with the space quoted
from it. Terminal.app is named and not read, since its colours are archived `NSColor` objects, and
that refusal is an *entry* rather than a silence, because a terminal listed nowhere reads as one
that was checked and found empty. Only the sixteen are taken, since a Tervin chrome is fourteen
surface tokens with no equivalent in any of those files, and nothing here adopts a palette: it is
offered, and the theme registry in the UI is where a choice makes it real.
`a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed` and
`terminal_app_is_named_as_a_shortfall_rather_than_left_out` are read from real fixtures.

## The update check is consented, Rust-side, and never a download

`tervin-app/src/update.rs` is one `GET` to the GitHub releases API and the sentence composed from
its answer, with the upgrade command for the route this copy came through. Three decisions shaped
it, each a boundary rather than a feature.

**The gate is inside the module, not in front of it.** The stored consent, off on a fresh install, is
read by `update::check` itself before any HTTP client exists, so no caller including a compromised
webview can put a request ahead of the answer. It is in Rust at all because the production CSP pins
`connect-src` to the app's own origin, and loosening that for one request would hand every future
XSS the same reach; the one outbound call lives where the OUTBOUND enumeration in
`tests/nothing_leaves_this_machine.rs` names it, and `no_request_leaves_before_consent` counts
connections against a real listener to prove the off state opens none.

**The route is observed or admitted unknown, never guessed.** A canonical executable path through
`Cellar/tervin` is evidence of a formula install, so that copy is told `brew upgrade tervin`. Every
other location proves nothing, since the `curl` installer and a dragged `.dmg` both leave a bundle
in `/Applications`, so the sentence says the route cannot be told and lists all three.

**Nothing is downloaded, on any answer.** An unsigned app replacing itself is a security decision
nobody made, and the module is shaped so it cannot drift into making it: there is no code in it that
writes a file.

## The CLI surface is one table, and the binary documents itself

`tervin-app/src/cli.rs` holds every word the binary answers before the app starts, `daemon
start|status|stop`, `ctl list-panes|send-text|read-block|open-tab|list-threads|read-thread|
read-plan|list-runs|disclosure`, `man`, `completions zsh|bash|fish`, as one table of constants, and
everything that speaks about that surface is a function of it: the usage text a refusal prints, the
roff `tervin man` emits, and the completion scripts. This is the `SURFACES` lesson one layer down,
so the dispatches in `daemon.rs`, `ctl.rs` and `cli.rs` match on the table's own constants and
`tests/man_and_completions.rs` holds both directions.

`tervin-app/src/ctl.rs` is the external control surface, and it holds both ends of the wire on
purpose, so the verb constants that spell the words are the ones both ends use. The decision that
produced the module is the gate: Tervin could be driven by agents inside it and by nothing outside
it, and the deliberate opening is off by default (off means no socket file, not a socket that says
no), 0600 in the 0700 socket directory, `send-text` filling a prompt without ever running it (a
payload carrying its own return, or any other control character, is refused whole), and `--submit`
evaluated by the real `RulesEngine` as its own external actor, so the audit table can never
attribute a script's command to the user or an agent. An allowed command is written after a
kill-line, because the gate reads one line and the audit records that line: without it the shell
runs the allowed command appended to whatever was already at the prompt, and the record names
something that never ran. An approval it would need is resolved as a refusal rather than left
pending, because the caller is a script that will not be there when a person answers.
`tests/external_control.rs` drives all of it over the real socket against real `/bin/sh` PTYs.

Five more verbs, `list-threads`, `read-thread`, `read-plan`, `list-runs` and `disclosure`, **answer
and never act**, and they are ungated for the reason `read-block` is: nothing reaches a pane, and a
process that can connect to a 0600 socket inside a 0700 directory can open the database file itself.
A verb that cannot act cannot be denied, so making it safe is a question about *which fields leave*.

`tervin-app/src/disclosure.rs` answers that once, for both readers outside this process: the control
socket, and `mcp_server.rs`, which used to build its own ledger row and now calls
`disclosure::run_row`, because two builders for one row is the `SURFACES` defect pointed at egress.
What it serves is **structured state**: a Thread and the state it reached, a plan's steps, ledger
rows, gate decisions, refusals, and diffs Tervin had already computed. What it does not serve is
contents. Every payload is projected onto its fields by a `match` rather than serialised, so a
variant added to `EventPayload` fails to compile until somebody decides what of it may leave.

Widening is a setting rather than a patch, and the table has two kinds of row. Three entries, prompt
text, agent messages and the body of a plan document, have a stored key and are off. The other three
have no code path at all and report themselves as **not built** rather than as off, because
CLAUDE.md refuses all three outright and a switch that appeared to enable one would claim a
capability the product has declined. `tervin ctl disclosure` prints the whole table, which is what
lets a script tell "there was none" from "you are not shown that".

The manual and the completions are *emitted* by the binary rather than shipped as files, because an
emitted page cannot describe a build other than the one that wrote it. The Homebrew formula runs the
freshly built binary during its install step, guarded on `cli.rs` existing in the tree it just
compiled; the other routes print where the files go rather than writing into a user's `fpath` or
`bashrc`.

## The UI

**State that changes per frame does not live in React.** Scrollback lives inside each xterm instance;
putting bytes into a store would re-render on every frame of output.

**Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as an `ArrayBuffer`.
Encoding a build log as a JSON string array costs several times the bytes and a parse per frame.

**A Thread's first events are held, not dropped.** `thread_start` emits `thread://event` immediately
after `runtime.launch()` returns, before its own response has been serialised, so the window is one
round trip behind its own agent on every launch. They wait in `heldThreadEvents` instead, keyed by
Thread id, and the registration delivers them whole and in front of what arrives after. Both bounds
are stated and neither is silent: `MAX_HELD_EVENTS_PER_THREAD` keeps the **first** 256 and counts
the rest, because dropping the oldest would discard exactly what the race takes, and the count is
said on the rail against that Thread's title; `MAX_HELD_THREADS` bounds the map at eight and
discards the oldest bucket, a loss with no Thread to be reported against, so it is said as it
happens, naming the bound and no count so the rail collapses a run of them into one row.
`thread://state` travels the same route because the state that loses this race is frequently the
*last* one, and a window that dropped it showed an ended session as working for as long as it stayed
open.

**Panes are a tree, not a list.** The moment someone splits one half of an existing split, the second
thing anyone does in a terminal, a list cannot express it.

**There are seven surfaces and exactly one list of them.** Terminal, Plan, Agents, Review, Debug, Tasks
and History; `SURFACES` in `App.tsx` is exported and the palette reads it rather than a literal of
its own, which is how History came to be the one surface a search could not find.

**Chrome and palette are two types, and the well belongs to the chrome.** A `ChromeTheme` is the
workspace furniture and there are exactly two, Paper and Graphite; a `TerminalPalette` is the
sixteen ANSI colours, the foreground and the cursor, and fifteen ship. A palette carries **no
background at all**, because the terminal well is `ChromeTheme.tokens.well`, and `tokens.wellAlt`
replaces it while a program owns the alternate screen; that second well, not the ordinary one, is
the darkest colour either chrome writes. The two are chosen independently and "follow the system
light/dark setting" moves the chrome alone, because a user whose room gets dark must not watch
powerlevel10k change colour. A component never branches on which chrome is active, only tokens do,
and `app.chromeswitch.dom.test.tsx` walks the mounted workspace under both.

**The palette registry is module state, and its load order is load-bearing.** One function resolves the
fifteen and any a user registered, and it is called from `TerminalPane` and from the store, neither
inside a component, so the registry is a module-level list rather than React state. Custom palettes
are registered *before* the stored appearance record is read, because a record written before the
chrome split names no chrome and the migration derives one from the palette it was showing, so an
unregistered palette would put a light-theme user into a dark workspace on upgrade with nothing
said.

A registered palette is validated field by field rather than cast, because it comes from a file a
person can edit and a cast would let `foreground: 42` reach xterm.js and produce invisible text with
nothing saying why. Every colour must be a hex value so that every palette in the picker is
*measurable* by `design/contrast.ts`, and a custom palette may not take a shipped one's id. A stored
entry that is still a *fused* theme is brought forward rather than refused: its sixteen colours,
foreground and cursor are kept, its chrome colours are dropped, and the drop is reported, because a
background that vanishes silently is a setting somebody spends an afternoon looking for.

**Renderer fallback survives a GPU crash.** A marker is written before WebGL is created and cleared only
after a frame paints; a surviving marker on next launch steps down `webgl → canvas → dom`. Without
it, a driver crash makes the app permanently unopenable.

**Unhandled keys reach the terminal.** `runAction` returns a bool and only a handled action calls
`preventDefault`, which is what keeps `vim` and `emacs` usable and why the keymap is data with
context scoping rather than a chain of `if` statements.

**Overlays take the keyboard, and the terminal gives it up.** A pane holding focus under a dialog
sends the dialog's keystrokes to the shell, and `Return` in an approval sheet would run a command
instead of answering a question about running one. `overlayOpen()` is the single guard.

**A picker fills the pane; only a sequence consented to in full submits.** Every picker puts text on a
prompt with no newline, because the command was written at one time and read at another and the
person at the keyboard gets the last word. The exception is not "some surfaces are trusted": it is
that a picker's safeguard, reading the line at your prompt before you send it, is unavailable for a
thing that cannot be read there, and then the consent moves earlier and covers the whole of what
will be sent. There are two, and no third. `RemoteIntegration.tsx` sends four kilobytes of encoded
install script and renders it in full above the button. `ui/src/lib/steprunner.ts` runs a sequence
whose second step is meaningless until the first has run, so waiting for a Return per line would be
the same sequence with the user made into its scheduler; the review screen lists every line the run
will submit, rendered by the host, and `steprunner` appends the carriage return. Nothing else in
`ui/src` does, and `writeToPane`'s doc comment names that as its single exception. The palette's
four zellij rows are not a third exception: nothing is written to a pane and no carriage return is
appended, because a `zellij action` is an argv on a socket. They *act* on a press for the same
reason, one host-rendered command consented to whole.

One carriage return per step is also a claim about the *shell*. A Warp `command:` is frequently
several lines, and a newline at a prompt is accept-line to both zsh's ZLE and readline, so the
obvious write runs the first line and queues the rest. A multi-line step is therefore submitted
inside bracketed-paste framing, which puts it in the line editor's buffer as text and makes the
following Return run it once; a pane whose program has not turned that mode on has no framing to
offer, so the sequence is refused with nothing submitted rather than degraded into a line at a time.
The two shells then *name* that one command differently, zsh's `preexec` receiving the whole buffer
and bash's DEBUG trap the first line, measured in `crates/shell-integration/tests/real_shells.rs`.

### The window takes the operating system's drag handler, and what that cost

`dragDropEnabled` is **true**. It was false for most of this product's life, and both the
setting and the paragraph that justified it were changed by one bug report: *"when I drop a
file into the terminal it opens the file and I can't close it again."*

**The original reasoning was sound and its accounting was not.** With the OS handler on,
wry installs the platform's drag destination on the webview and it sees a drag before the
page does: `dragstart` fires, `dragover` never does, and every HTML5 drag inside the window
silently does nothing — which is why **reordering tabs** and **reordering the steps of a
plan** had never worked despite both being written correctly. That much was right, and it
is still true. The mechanism is `wry-0.55.1/src/wkwebview/drag_drop.rs`, and it is not
unconditional *there* — wry falls through to WebKit when the listener returns false — but
`tauri-runtime-wry-2.11.4/src/lib.rs:4897` ends its listener in a hardcoded `true`, so
there is no arrangement of this setting under which both the OS handler and an in-page
drag work. One or the other.

What was wrong was the sentence about the cost: "a file dragged from Finder no longer
raises a `tauri://drag-drop` event, and **no code in this repository listens for one**."
That describes a feature politely declining to exist. What actually happened is that
**WKWebView handled the drop itself, and its default for a dropped file is to navigate to
it** — so the single webview left the workspace and became a viewer for the file, with no
back button, no reload item, and a ⌘W that `window.rs` deliberately makes *hide* the window
rather than end the process. Every pane was still running and unreachable. Quitting and
relaunching was the only way out.

**An absent handler is not the absence of behaviour.** The platform has a default, the
default is what runs, and "nothing listens for this event" says nothing whatever about what
happens when the event fires. The setting had been weighed for what it withheld and never
for what it let through.

#### Three layers, at three distances

They answer different failures and none is a repeat of another.

`window::navigation_allowed` refuses any navigation that is not `tauri:`, `ipc:`, `about:`
or a loopback `http(s)` host. It is the only one that survives the frontend bundle failing
to evaluate at all — precisely the launch `main.tsx`'s watchdog exists for, where a drop
would brick a window that has not yet drawn the button offering to reload it. Attaching a
navigation handler requires building the window from a builder rather than letting Tauri's
startup do it, which is why the window config carries `"create": false` and why
`window::build_main` is the first statement in `setup`: four callers reach for the window by
label during startup and would find nothing before it runs.

`installDropGuard` in `ui/src/lib/filedrop.ts` cancels the webview's own handling of a drag
in the **capture** phase — capture rather than bubble because a bubble-phase guard is
reached only if nothing on the way up called `stopPropagation`, and a component that grew
such a handler would restore the navigation silently, from a file that never mentions
drops. With the OS handler on it sits idle, because the page receives no drag events at
all. It is kept because it is the thing that makes `dragDropEnabled: false` a safe setting
to return to, and it costs one function.

The OS handler itself is where the paths come from, and it is the reason the setting moved.

#### Why the page could not be the source

The first attempt kept the setting off and read the path from the page's `DataTransfer`,
on the theory that WebKit exposes a `file://` URL. It does not. A real Finder drag into a
running build produced exactly this:

```text
types: Files
files: Employment_Agreement.pdf
text/uri-list: (empty)
public.file-url: (empty)
text/plain: (empty)
```

A name, and no location anywhere. That is not a gap to route around: a filename written at
a prompt names a file in whatever directory the pane happens to be sitting in, which is
silently the *wrong* file rather than none — so `filedrop.ts` refuses a payload it cannot
resolve, and refusing it is what left the feature with nothing to insert. wry reads the
real paths from `NSFilenamesPboardType` on the way past and Tauri forwards them as
`tauri://drag-drop`. That is the only place they exist.

#### What routing costs without the API that would have done it

A `tauri://drag-drop` carries a position in **physical** pixels and no element, so
`filedrop.ts` keeps a registry of drop targets and asks which one contains the point;
`main.tsx` divides by `devicePixelRatio` first, because every question the document can
answer is in CSS pixels and on a Retina display an undivided coordinate misses everything
on screen. Not `document.elementFromPoint`, which is the obvious spelling: jsdom does not
implement it — it *throws* rather than returning null — so every test of this routing would
have had to be deleted or mocked into meaninglessness. Rect containment over a handful of
registered elements is testable; `elementFromPoint` is consulted where it exists as a veto
only, so an overlay covering a pane does not let a drop reach the pane behind it. The hover
mark is an attribute written straight to the DOM rather than React state, for the reason
scrollback is: it changes every frame of a drag.

A pane writes the dropped paths shell-quoted with **no carriage return**, which is the
picker rule; the composer quotes on the terminal route and not on the agent one, and writes
neither an `@` nor a send.

#### What that cost the two gestures that were using the drag model

The tab strip and the plan surface were both reordered by HTML5 drag, and both had to
move to pointer events. `ui/src/lib/reorder.ts` is the gesture they now share: a press
becomes a drag only after `REORDER_THRESHOLD_PX` of travel, so a click stays a click; the
listeners are on `window` with the pointer captured as well, for the reasons `drag.ts`
gives about the divider; and the item under the pointer is found by asking the container's
own items for their boxes rather than by `document.elementFromPoint`, which jsdom does not
implement and which *throws* rather than returning null. The arithmetic did not move —
`dropIndex` and the choice of axis are where they were.

**Their tests could not have told anyone this was needed, and still cannot.**
`app.tabreorder.dom.test.tsx` and `plansurface.document.dom.test.tsx` drive the gesture in
jsdom, which has no native drag layer to be intercepted, so they passed in both worlds:
before this change they were green while the gesture they name was dead in the product.
They are green now for the opposite reason, and the difference between those two states is
not something this repository can observe. The instrument is a person dragging a tab.

## Testing standard

The rule: **test against the real thing, or say plainly that you did not.**

- Real PTYs with real `vim`, `less`, `zsh`, `/bin/sh`.
- Real temporary Git repositories, not a mocked porcelain parser.
- A real `sshd` for Blocks over SSH: `session-manager/src/sshd_fixture.rs` stands one up on loopback
  with throwaway keys in a `TempDir`, feature-gated and killed on `Drop`, and a machine that cannot run
  it skips rather than failing.
- A real Python ACP agent over a real pipe: 15 scenarios including permission denial.
- A hand-written HTTP server with real chunked SSE for the model adapter, because a framework would tidy
  up exactly the awkward framing that breaks parsers.
- The real `claude` CLI for the hook gate, behind `TERVIN_LIVE_CLAUDE=1`.

Bugs found by these tests and not by review: the `permissions()` double-lock deadlock; `shutdown()`
not closing the child's stdin, leaking the agent process; command endings missing from the timeline
when nobody was watching; a cancelled model turn hanging forever when the server went quiet; partial
escape sequences leaking into Block output.

When something cannot be verified, it is written down as unverified rather than assumed: see the
deferred Codex adapter, which is deferred *because* its event schema could not be checked against a
real binary.
