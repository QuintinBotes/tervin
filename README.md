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
> **v1.1.0 is released, and it carries what this document describes.** The gap this notice
> tracked for three releases — a tree a hundred commits past anything downloadable — is
> closed: the violet chrome, Settings' five pages, the file panel a click opens, the
> control socket's reading verbs and the Linux packaging are in the release, not only in
> the checkout.
>
> **What is still true, and is why this notice remains.** Local data formats are not
> stable and the SQLite schema gains columns as features land. macOS is the only platform
> this project claims — 1.1.0 is the first release whose Linux suite runs in CI rather
> than merely building, which is a better position than before and is not a claim that
> Linux works. Every build is unsigned and unnotarised, so a checksum is the only thing
> vouching for a binary.
>
> **Per route, what was observed and when** is the table below, and it is not uniform: the
> Homebrew formula was run end to end on 2026-08-27 against 1.0.2, inheriting a `brew
> trust` granted three days earlier rather than re-observing Homebrew's refusal; the
> `curl` route was last run end to end against v0.1.0's artefacts; the cask has never been
> run as a route at all.
>
> **`npx tervin` resolves, and what it fetches is v1.0.0 — two releases behind every other
> route.** It went up on 2026-08-24 from somebody's terminal, is the only version on the
> registry, and carries no provenance attestation. What is up there is the *older* npm
> channel, so it hands over the window and not just the command line, and **nobody has run it
> end to end** — that is a reading of the published package, not an installation.
>
> **Nothing here has been used in anger.** The test suite is substantial and the awkward
> paths are covered deliberately, but a test suite is not a user.
>
> **Local data formats are not stable.** Blocks, Threads, prompt history and saved sessions
> live in a SQLite database that gains columns as features land. Migrations are written and
> tested; the schema is still a moving target. Do not treat it as an archive of anything you
> cannot lose.
>
> **macOS only, in practice.** The code is written for Unix generally and the PTY layer has
> no macOS-specific assumptions, but macOS is the only platform anything has been run on.
> "Should work on Linux" is not a claim, it is a guess. Linux is deferred rather than merely
> unexercised: it was removed from the road to 1.0 on 2026-08-16 by decision. What landed
> since is only what can be done honestly without a machine — the tree compiles and its
> platform-independent suite passes there in CI, the three seams a port has to fill are
> traits, and `packaging/linux/` builds a `.deb`, an `.rpm` and an AppImage. **None of that
> is a claim that Tervin runs on Linux.** Nobody has opened a window, installed one of those
> packages or driven a pane there, nothing is published, and `Platform::exercised` is still
> false.
>
> What *is* true is the documentation. Where Tervin cannot do something — gate Codex,
> guarantee a permission stop, produce an exit code no runtime reported — it says so.

---

## What it is

A desktop terminal for the way people work now: a shell in one pane, an agent in another,
and a real need to know which of them just changed your files.

It is a **real terminal first**. `vim`, `less`, `tmux`, `ssh`, oh-my-zsh, powerlevel10k,
Sixel images, bracketed paste, mouse reporting — all of it works, because a terminal that is
95% correct is a widget that looks like a terminal. Tests drive real `vim` and real `less`
through a real PTY to prove it. On top of that, three things a normal terminal cannot do:
**Blocks**, where every command becomes a unit with its output, exit code, duration,
diagnostics and test results, searchable months later; **Threads**, where every agent —
whichever vendor — normalises into one provider-neutral event stream of plan, files read,
files changed, commands run, tests and cost; and **Tervin Rules**, risk classification with,
where the runtime allows it, a real pre-execution gate. Approving `rm -rf build` never
approves `rm -rf /`.

## The one promise

> **Tervin never claims a capability it does not have.**

This is the constraint that shapes the whole codebase, and it cuts against making demos look
good.

- A risk assessment carries `enforceable: bool`. When Tervin can *see* an action but not
  *stop* it, the UI says "observed", not "approved".
- `native_permission_bridge` stays `Partial` until a gate has genuinely fired. Installing a
  hook is not evidence it works: Claude Code silently ignores settings files that fail
  validation, so a broken gate looks exactly like no gate.
- An event the adapter cannot classify becomes `runtime.unclassified` and keeps its raw
  payload. Dropping it would make the timeline quietly incomplete; guessing would make it
  quietly wrong.
- `bypassPermissions` is absent from the offered modes. Guided, Standard and Expert decide
  how much is explained and nothing else; no level removes a safety confirmation.
- Nothing leaves your machine that you did not attach — no scrollback, no files, no
  environment. Every outbound call in the Rust crates is enumerated with what it reaches and
  carries, a test fails when an unlisted one appears, and a turn's body is asserted byte for
  byte against a real endpoint: [SECURITY.md](SECURITY.md#data-handling).

## Agents

| Runtime | How | Real permission gate? |
| --- | --- | --- |
| **Claude Code** | `stream-json` on stdio, plus a `PreToolUse` hook | **Yes**, verified against the real CLI |
| **Any ACP agent**, Gemini CLI, GitHub Copilot CLI, Claude Code via bridge, and 25+ others | Agent Client Protocol over stdio | **Yes**, the agent blocks waiting for the answer |
| **A local model endpoint** — anything speaking the OpenAI dialect, on an address you control | OpenAI-compatible HTTP, probed on loopback and named after whatever answered | N/A: answers, cannot act |
| **Codex, Aider, OpenCode, Cursor Agent** | Managed pane, full terminal fidelity | No, and it says so |

Anything that speaks ACP or the OpenAI dialect can be added from Settings without a release.

**The two gates are not equally strong, and Tervin says which is which.** Under ACP the agent
sends `session/request_permission` and *waits*; deny actually denies. Under Claude Code's
hooks Tervin answers a `PreToolUse` hook over a Unix socket: a refusal blocks the tool, but
any exit code other than 2 is non-blocking, so if Tervin becomes unreachable the action
proceeds. The gate fails open, the session's permission text says so, and the hook prints
`This tool call was NOT checked against Tervin Rules` rather than failing silently. Tervin
never answers `allow` through a hook — only `deny` or `defer`, because `allow` would skip the
runtime's own checks. [AGENTS.md](docs/AGENTS.md) is the rest, including first run.

## Seven surfaces, on ⌘1 to ⌘8

Terminal, Agents, Ledger, Review, Plan, Debug and History. Tasks is out of the dock for now
and its chord is unbound rather than renumbered. The top bar, the command palette and the
three layout modes read one list, so a surface cannot be in the navigation and missing from a
search. Agents comes first because it is where an agent is waiting on you, and its badge
counts *decisions* rather than running agents. **Ledger** is every command and every refusal
in the order it happened, each row sealed against the row before it and never rewritten; it
is *tamper-evident, not signed*, because anything that can write the database can recompute
the chain. **Tasks** shows the project's runnable sequences, and where a project's `.tervin/`
has not been enabled Run is *absent* rather than greyed out. Around them are five zones and
no sixth — command bar, surface, terminal canvas, context inspector, status rail. There is no
activity rail, because a rail plus a terminal plus an inspector is three columns and on a
laptop the one that loses is the terminal.

## The terminal

⌥⌘T moves the focused pane into a tab of its own with its process intact, ⇧⌘T duplicates a
pane, ⇧⌘Space puts a vi cursor over the scrollback, ⌥⌘B fans typing out to every pane in the
tab, ⇧⌘F searches Blocks, prompt history, files, commits and the live panes at once, ⌘E asks
*your own shell* what completes, and ⌘/ prints the bindings — every one of which is editable.
Four of those carry a statement rather than a control: broadcast says that **nothing gates
those keystrokes**; ⌘/ prints the reason where nothing answers a keystroke, instead of
dropping the row; a search source that cannot answer says so by name rather than returning
zero rows that read as "nothing matched"; and a completion is `Supported` only where one
actually ran. Detaching a pane to a separate window is refused, with the reason in the
capability file rather than in a control that does nothing, and a program that states its own
progress has that number shown as a number and never as a filled track, because a bar would
be Tervin's claim at Tervin's geometry ([INDICATION.md](docs/INDICATION.md)).

Blocks survive `ssh` and nested shells, and a pane says when it has stopped forming them and
why — decided on the command line the shell reported rather than on an absence of bytes. The
shell hook can be installed on the far side, shown in full before a byte is sent. `ssh -t -o
SendEnv=LC_TERVIN` is the single thing that crosses to a remote host and the whole exception
to "nothing you did not attach is ever sent", and **the join is proven on loopback and no
further**: a foreign host and a container have not been driven.

**It reopens where you left off.** Tabs, splits, directories and recent output come back on
launch; the processes do not, so each pane starts a fresh shell under a line saying exactly
that — unless you run `tervin daemon start`, which puts the pseudo-terminals in a process
that outlives the window. Then a pane whose session the daemon still holds comes back
*running* and one it cannot hand back carries the old line, and each pane says which of the
two it is, because a mixed restore is not one claim about all of them. Tervin never starts
the daemon for you.

## Triggers watch a pane's output

A trigger is a regular expression over every line a pane produces, plus what to do about a
match. Matching happens after Tervin's own markers are stripped and never inside the
alternate screen, so a pattern cannot see Tervin's sequences or fire while you are in `vim`,
and the measured cost is the first trigger rather than the fiftieth: output that matches
nothing runs at 655 MiB/s with none and 218 MiB/s with fifty.

**notify** puts one line in the rail. **capture** annotates the Block the match happened in.
**run** dispatches its command through Tervin Rules with the trigger itself as the actor, so
a denial is attributed to it rather than to you. **start a Thread** attaches the finished
Block's output, cut at 64 KiB and said so in the prompt, and gets a worktree of its own.
`highlight` is accepted, stored, and performed nowhere: it is marked *(not performed)*
everywhere the action is shown, because decorating a live pane means owning a marker's
position through reflow and the alternate screen. It stays in the vocabulary so a project
file naming it is read rather than silently dropped.

## A project's own `.tervin/`, and the sessions you already have

Workflows, notebooks, saved commands, pane layouts and triggers can be committed to the
repository, so "everyone working on this repo should have these" needs no account and no
seat. Which is also the problem: they arrive from whoever wrote them, and every file in one
is a command line. So opening a project lists what is there and runs none of it. The code
that reads `.tervin/` takes a path, reads bytes and returns values — it starts no process,
opens no pipe and alters no file — and consent is recorded against a digest of the bytes you
were shown, so a `git pull` that rewrote a workflow reads as stale rather than as approved.
Every command line is shown unrendered before anything runs.

Tervin also attaches to sessions you already have, running your own zellij binary in a pane
and speaking tmux's control mode: `tmux -CC` windows become tabs and panes become splits, and
detaching leaves everything running. That is stage one, the capability is **`Partial`**, and
it says which half in its own words: *"Not yet: creating or moving tmux windows from Tervin,
Block capture in control-mode panes, exact split geometry, zellij, and flow control beyond
pipe backpressure."* zellij's tabs cannot become Tervin tabs at all — it has no control-mode
protocol — and when control mode ends the panes are told that and nothing more, because no
process end was observed.

## Threads

Open a pane, type `claude`, and it becomes a Thread: titled after your prompt, with replies,
tool calls and file changes recorded and searchable, because Tervin reads the escape sequence
Claude Code already emits and the transcript it already writes. Such a session is
**read-only** — Tervin cannot send a prompt or answer a permission request for a process it
did not spawn, and says so rather than showing a composer that does nothing. Launch from the
Agents surface if you want Tervin Rules to gate it.

Several Threads can run at once, on different runtimes, each in its own git worktree on a
`tervin/` branch. Both consequences are on screen rather than learned by watching an agent
read a stale file: it is checked out at HEAD, so it does not see your uncommitted work, and
sharing the project directory instead is a per-Thread choice. Stopping a Thread removes a
clean worktree and deletes its branch; a dirty one is kept whole and names the path, the
uncommitted count and git's own refusal. A prompt sent into a busy session is held in order
with that runtime's own reason — never silently dropped.

The composer addresses two destinations and never guesses between them — an **Agent |
Terminal** control that ⌘I flips — and routed at the Terminal it fills the focused pane's
prompt with nothing appended, so the Return is yours, pressed where the line can be read.
**Nothing routes itself**, and that absence is the decision rather than a gap in it
([UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md)). A **Context Bundle** moves work between
agents — task, plan, files touched, commands and exit codes, tests, open problems, what was
refused — leaving out reasoning traces, full command output and anything not in the event
stream, and *saying* what it left out.

## macOS, and driving Tervin from outside

An approval can be answered from a Notification Center banner, on the same decision path the
sheet uses: one Rules call, one audit row, and for something Tervin only *observed*, the line
the sheet does not need — Tervin could not have stopped this, and your answer does not undo
it. **Touch ID sits in front of High and Critical approvals and is off until you turn it
on**; no automated test has seen the prompt appear, because a fingerprint needs a finger, so
what is asserted is the gate around it. Three ways in from outside are each off until you
turn them on and each gated: **`tervin://`** navigates and never runs, **`tervin ctl`** is a
local socket whose four acting verbs reach Tervin Rules as an **external tool** rather than
as you, and **AppleScript** gets a dictionary with deliberately no `do script`, because a
verb that ran a shell command would be an unattributed, ungated shell. The gate is what these
surfaces are for, rather than an apology for them; [SECURITY.md](SECURITY.md) and
[AGENTS.md](docs/AGENTS.md) carry the detail.

## Installing

```sh
curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh
```

Or with Homebrew — the tap comes first and takes a URL, and Homebrew 6 asks you to trust the
tap before it will read a formula from it:

```sh
brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin
brew trust quintinbotes/tervin  # Homebrew's gate on third-party taps, not Tervin's
brew install --formula tervin   # compiles locally, nothing to approve
```

### Every route, and what each costs you

Ordered best to worst:

| Route | Delivers | Gatekeeper prompt? | `tervin` on `PATH`? | Notes |
| --- | --- | --- | --- | --- |
| `curl … install.sh \| sh` | **v1.0.2** | **No** | No — the installer prints the in-bundle path it used | Verifies the published checksum and refuses to install without it. Needs nothing but `curl`. Takes `--version`, `--prefix` and `--uninstall`, and never uses `sudo`. Run end to end against v0.1.0's artefacts on 2026-08-18; not re-run against this release. |
| `npx tervin` | **v1.0.0** — the bundle, downloaded on first run | No | No — `npx` leaves nothing behind | **Two releases behind v1.0.2**, and the only route whose version is pointed by hand rather than rewritten by the release workflow. `tervin@1.0.0` was published on 2026-08-24, is the only version on the registry, and carries no provenance attestation. Needs Node 20+. Its checksum travels *inside* the package rather than beside the download, which is the point of the route: npm is the channel being trusted, and a digest fetched from the same host as the artefact verifies nothing. Nobody has run this route end to end. The thin-binary packages this tree builds are a different channel and are not on the registry; when they are, `npx tervin` becomes the command line and not the window — no `Info.plist`, no `tervin://`, no Touch ID, and the shim refuses to open a window rather than opening one that cannot do those things. |
| `brew install --formula tervin` | **v1.0.2**, compiled from that tag's source | **No** | **Yes** — the formula writes a `bin/tervin` shim | Compiles locally, so nothing is quarantined. **Run end to end against v1.0.2 on 2026-08-27**, against Homebrew 6.0.20: `pnpm install --frozen-lockfile` then `pnpm exec tauri build`, 4 minutes 15 seconds by Homebrew's own summary and 4:41 counting the toolchain, which poured as bottles. `/opt/homebrew/bin/tervin` landed; `tervin daemon status`, `tervin man` and `tervin completions zsh` all answered through it. No `com.apple.quarantine`, nothing added to `/Applications`, `brew test tervin` passes. That run inherited a `brew trust` from 2026-08-24, so it re-observed nothing about whether Homebrew 6 still refuses an untrusted tap. |
| Build from source | Your checkout | **No** | No — `target/release/tervin`, beside the bundle | Same reason: nothing downloads it. |
| `brew install --cask tervin` | **v1.0.2** | Yes, once | No — a cask ships the `.app` and this one declares no `binary` | Homebrew quarantines cask downloads and **`--no-quarantine` is gone**, removed in Homebrew 6 — `invalid option` against 6.0.20 on 2026-08-27. This page recommended that flag until then. The dialog's highlighted button is *Move to Bin*, and on macOS 26.6.2 the plain install was watched putting the bundle in the Trash while `brew list --cask` still called it installed. Approve in System Settings, or take the formula. |
| `.dmg` from a browser | **v1.0.2** | Yes, once | No — you drag the bundle across | The worst route, and only there because people expect it. A browser sets quarantine, so macOS shows the unidentified-developer wall. |

**Tervin is not signed with an Apple Developer ID, and every download above is the unsigned
build.** Four of the six routes have no dialog at all, and that is not luck: macOS applies
`com.apple.quarantine` in the *downloading application* rather than in the kernel, so `curl`
and Node never set it, while the same file fetched by a browser is quarantined and refuses to
open — verified with `xattr` on a `curl` download, which shows `com.apple.provenance` and
nothing else. No route strips quarantine on your behalf: that is how people learn to wave
away a warning that matters. A certificate has been decided on and has not arrived, and the
release tooling reads `signed` and `notarised` back off the artefact, so a release page
cannot claim a signature the file does not carry. Verify what you downloaded, because that
checksum is doing the job a signature would:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

What a checksum does *not* give you that a signature would is in
[SECURITY.md](SECURITY.md#why-unsigned-was-a-decision-and-what-changed).

> **The cask is a fallback, and it has an expiry date.** Homebrew stops shipping unsigned
> casks on **1 September 2026**, and Tervin is unsigned — so after that date this route is
> expected to stop working. The formula and the `curl` installer keep going: one compiles
> locally and the other is fetched by `curl`, and neither is quarantined by anything. If you
> are choosing a route today, choose one of those two. This paragraph is removed by whichever
> comes first: a signed release, or the date passing and the route breaking as expected.

### The `tervin` command

**One route hands you the `tervin` command, and it is the Homebrew formula.** The
documentation uses it bare — `tervin daemon start` above — and the formula installs the only
shim your shell can find, with a `tervin(1)` man page and zsh/bash/fish completions rendered
by the binary itself, so neither can name a word the binary does not answer. The shim runs
the in-bundle binary for `tervin daemon …`, `tervin man` and `tervin completions …` and opens
the app for everything else, because `open` returns as soon as macOS has started the process
and would swallow a subcommand's output and its exit status. Both words answer on v1.0.2
and later; neither answers on v0.1.0.

Everywhere else the command is that same binary, named in full. Nothing Tervin ships writes
to `/usr/local/bin` or edits a shell rc file, on any route, so the short form is a symlink you
make, into a directory you own:

```sh
/Applications/Tervin.app/Contents/MacOS/tervin daemon start

mkdir -p ~/.local/bin
ln -s /Applications/Tervin.app/Contents/MacOS/tervin ~/.local/bin/tervin
```

`~/.local/bin` is on `PATH` in some shells and not in others, so `command -v tervin` in a new
one is the check. The `curl` installer prints these lines with the prefix it actually used.

### Checking for a newer version

Off until you turn it on, in Settings → About, where **Check now** is disabled with its
reason printed beside it until you consent. The refusal lives on the Rust side: the check
reads that stored answer before any HTTP client exists, rather than trusting the window to
have asked. Turned on it is one `GET` against this repository's latest release, and **nothing
is ever downloaded** — the module contains no code that writes a file at all. A reply it
cannot read is a failed check that names what is unknown, never "up to date".

<a id="building-it-yourself"></a>

## Building it yourself

Not the only way to run Tervin — *Installing* above is where the released artefacts are — but
the only one that runs the code in your checkout, which while a release is behind is the
route that matches what you are reading. Builds with Rust 1.82, the MSRV `Cargo.toml`
declares, and Node 20+; verified on Rust 1.97.1 and Node 22, which is what CI runs, so the
lower bounds are declared rather than exercised. Unix-like OS, and macOS is the tested
platform.

```sh
pnpm install --frozen-lockfile
pnpm app                 # development, with hot reload
pnpm app:build           # a .app and .dmg

cargo test --workspace   # the Rust suite: real PTYs, real subprocesses
pnpm exec vitest run     # the UI suite

TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- the_real_cli_honours_a_refusal
```

`pnpm` rather than `npm` because the lockfile is `pnpm-lock.yaml` and `packageManager` pins
the version; installing with `npm` ignores both and writes a `package-lock.json` beside them.
The last command is one of the few that need a live dependency, and they are opt-in.

**A binary cargo builds on its own is not a way to run Tervin.** The window's contents are
built by Vite into `ui-dist/`, which is generated rather than committed and embedded into the
binary by `crates/tervin-app/tauri.conf.json` — so the tree cargo clones has no frontend in
it and no step that would produce one. `pnpm app:build` builds the frontend first.

## Documentation

- **[ARCHITECTURE.md](docs/ARCHITECTURE.md)** — the crate graph and the decisions that were hard to get right.
- **[DESIGN.md](docs/DESIGN.md)** — tokens, geometry, and what the interface may not do.
- **[COMPONENTS.md](docs/COMPONENTS.md)** — every component and its pinned geometry.
- **[INDICATION.md](docs/INDICATION.md)** — what may be said about work in progress, and why there is no progress bar.
- **[AGENTS.md](docs/AGENTS.md)** — runtimes, multiple accounts, permission status, MCP, handoff.
- **[SECURITY.md](SECURITY.md)** — the threat model, and how to report something.
- **[CONTRIBUTING.md](CONTRIBUTING.md)** — how to work on this, including the testing standard.
- **[EXTENSIBILITY.md](docs/EXTENSIBILITY.md)** — the plugin question, answered.
- **[UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md)** — why one composer addresses two destinations and detects neither.
- **[ACCESSIBILITY.md](docs/ACCESSIBILITY.md)** — what a screen reader and a keyboard can reach, and the parts nobody has listened to.
- **[PERFORMANCE.md](docs/PERFORMANCE.md)** — where a launch with several panes open actually goes, and which of it is not Tervin's.

## Status

**In development. v1.1.0 is released and carries what this page describes, and the data
format is not stable.** The notice at the top is not boilerplate: it lists the specific
things that are not finished.

Done and tested: the terminal core, the Block engine, the agent adapters (Claude Code, ACP,
Codex, local models), session restore, prompt history, the optional `tervin daemon`, the
first-run flow and its disclosure levels, and the permission model including the parts where
Tervin admits it cannot enforce anything. Deliberately incomplete, and tracked rather than
hidden:

- **Attaching to one pane from two windows.** The supervisor takes more than one client, but
  Tervin builds a single window and nothing has driven two of them against one pane. None of
  this leaves the machine either: the socket is a local file whose permissions are its
  authentication, and there is no route to a daemon over a network.
- **A Thread does not survive the window.** Only the pseudo-terminals moved into the daemon,
  so an agent Tervin launched ends with the window and the reattach path carries no Thread,
  on purpose. What a reattached pane does about an agent already running in it is checked by
  hand and by nothing else.
- **What first run does not read.** Not iTerm2's or Terminal.app's keybindings, and not VS
  Code's default keymap — only your own `keybindings.json`, which it lists with its path and
  maps onto nothing, because a command id from another application does not name anything
  Tervin can do. Terminal.app's palette is reported as a refusal with its reason rather than
  decoded: its colours are archived `NSColor` objects.
- **CLI flag completions for a command your shell knows nothing about.** ⌘E asks your own
  shell rather than carrying spec data, and a shell Tervin cannot drive is named once in
  Settings › Bridge instead of once per keystroke. What is absent is the curated corpus Warp
  ships, so a command with no completion registered anywhere has no answer unless you turn on
  `--help` parsing, which is off by default.
- **An SSH latency number.** SSH exposes no round-trip time, so a number here would be a
  measurement of something else wearing a latency label. What Tervin reports is what it
  observes: a pane whose `ssh` exits says **Disconnected** with the status it was given, and
  Reconnect starts a new shell on the host and says so.
- **Linux and Windows.** Not claimed, and not for the same reason. The notice above says
  where Linux stands and what the scaffolding is. Windows is out of scope for v1.0, by
  decision, and has the trait boundaries and nothing else: ConPTY, named pipes, a Job Object
  and Windows Hello are four separate pieces of work, none of them started. Neither platform
  has been exercised, and a green CI run on one would not be enough to change these lines.

## Licence

MIT. See [LICENSE](LICENSE).
