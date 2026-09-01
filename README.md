<div align="center">

<img src="assets/tervin-mark-dark.svg" alt="Tervin" width="72">

# Tervin

**The agent-native terminal workspace.**

A real terminal that runs coding agents beside your shell and keeps an honest record of what each of them did.

</div>

---

## Install

macOS only. Every build is unsigned; each route verifies the published checksum.

```sh
curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh
```

Or with Homebrew, which compiles from source and puts `tervin` on your `PATH`:

```sh
brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin
brew trust quintinbotes/tervin
brew install --formula tervin
```

Every route, best first:

| Route | Delivers | Gatekeeper prompt? | `tervin` on `PATH`? | Notes |
| --- | --- | --- | --- | --- |
| `curl … install.sh \| sh` | **v2.1.1** | **No** | No, the installer prints the in-bundle path | Verifies the checksum and refuses to install without it. Never uses `sudo`. |
| `brew install --formula tervin` | **v2.1.1**, compiled from that tag | **No** | **Yes**, the formula writes a `bin/tervin` shim | Nothing is downloaded as a binary, so nothing is quarantined. |
| Build from source | Your checkout | **No** | No, the binary is `target/release/tervin` | See Building it yourself. |
| `brew install --cask tervin` | **v2.1.1** | Yes, once | No, the cask ships the `.app` and declares no `binary` | Homebrew quarantines cask downloads and `--no-quarantine` was removed in Homebrew 6. Approve in System Settings, or use the formula. |
| `.dmg` from a browser | **v2.1.1** | Yes, once | No, you drag the bundle across | A browser sets quarantine, so macOS shows the unidentified-developer dialog. |

The `tervin` command is the in-bundle binary, `/Applications/Tervin.app/Contents/MacOS/tervin`. Only the formula puts a shim on `PATH`; nothing writes to `/usr/local/bin` or edits a shell rc file. Make your own link if you want the short form:

```sh
mkdir -p ~/.local/bin
ln -s /Applications/Tervin.app/Contents/MacOS/tervin ~/.local/bin/tervin
```

Verify a download before opening it:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

On 1 September 2026 Homebrew removes unsigned casks from its own repository. This tap is not that repository, and Homebrew does not check signing on third-party taps, so the cask keeps working. What it cannot avoid is the Gatekeeper dialog, because `--no-quarantine` was removed in Homebrew 6. Prefer the installer or the formula.

## What it is

A desktop terminal for working with coding agents: a shell in one pane, an agent in another, and a clear answer to which of them changed your files.

It is a real terminal first. `vim`, `less`, `tmux`, `ssh`, oh-my-zsh, Sixel images, bracketed paste and mouse reporting all work, and the tests drive real `vim` and `less` through a real PTY. On top of that:

- **Blocks.** Every command becomes a unit with its output, exit code, duration and diagnostics, searchable later.
- **Threads.** Every agent, whichever vendor, becomes one event stream: plan, files read, files changed, commands run, tests, cost.
- **Tervin Rules.** Risk classification and, where the runtime allows it, a pre-execution gate. Approving `rm -rf build` never approves `rm -rf /`.

## The one promise

> **Tervin never claims a capability it does not have.**

When Tervin can see an action but not stop it, the interface says "observed", not "approved". An event an adapter cannot classify is kept with its raw payload rather than guessed at. `bypassPermissions` is not offered. Nothing leaves your machine that you did not attach: no scrollback, no files, no environment. [SECURITY.md](SECURITY.md) lists every outbound call.

## Agents

| Runtime | How | Real permission gate? |
| --- | --- | --- |
| **Claude Code** | `stream-json` on stdio, plus a `PreToolUse` hook | **Yes**, verified against the real CLI |
| **Any ACP agent** (Gemini CLI, GitHub Copilot CLI, Claude Code via bridge, and more) | Agent Client Protocol over stdio | **Yes**, the agent waits for the answer |
| **A local model endpoint** speaking the OpenAI dialect | HTTP on an address you control | N/A: it answers, it cannot act |
| **Codex, Aider, OpenCode, Cursor Agent** | Managed pane, full terminal fidelity | No, and Tervin says so |

Anything that speaks ACP or the OpenAI dialect can be added from Settings. The two gates differ: under ACP a refusal blocks the action; under Claude Code's hook the gate fails open if Tervin becomes unreachable, and the hook prints `This tool call was NOT checked against Tervin Rules` when that happens. Tervin never answers `allow` through a hook, only `deny` or `defer`. [AGENTS.md](docs/AGENTS.md) has the rest.

## Seven surfaces

Terminal ⌘1, Agents ⌘2, Ledger ⌘3, Review ⌘4, Plan ⌘5, Debug ⌘7 and History ⌘8. Tasks is out of the dock for now, with its chord unbound rather than renumbered.

- **Agents** is where something is waiting on you. Its badge counts decisions, not running agents.
- **Ledger** is every command and every refusal in order, each row sealed against the one before it. Tamper-evident, not signed.
- **Tasks** lists a project's runnable sequences. Where `.tervin/` has not been enabled, Run is absent rather than greyed out.

The rail, the command palette and the layout modes read one list, so a surface cannot be in the navigation and missing from a search.

## Keys

| | |
| --- | --- |
| ⌘P | Command palette |
| ⇧⌘F | Search Blocks, prompts, files, commits and live panes at once |
| ⌘J | Jump to a directory |
| ⌘B | Toggle the context inspector |
| ⌘D | Split right |
| ⌘/ | Every binding, with the reason where a key answers nothing |

Every binding is editable in Settings.

## Threads

Open a pane and type `claude`, and it becomes a Thread: titled after your prompt, with replies, tool calls and file changes recorded and searchable. Such a session is read-only; launch from the Agents surface if you want Tervin Rules to gate it.

Several Threads can run at once, each in its own git worktree on a `tervin/` branch, checked out at HEAD. Sharing the project directory instead is a per-Thread choice. A **Context Bundle** moves work between agents: task, plan, files touched, commands, tests, open problems, what was refused, and a list of what it left out.

## Triggers watch a pane's output

A trigger is a regular expression over every line a pane produces, plus an action. Matching happens after Tervin's own markers are stripped and never inside the alternate screen. **notify** puts a line in the rail. **capture** annotates the Block. **run** dispatches a command through Tervin Rules with the trigger as the actor. **start a Thread** attaches the finished Block's output and starts an agent in its own worktree. `highlight` is accepted, stored, and performed nowhere, and is marked *(not performed)* wherever it is shown.

## A project's own `.tervin/`

Workflows, notebooks, saved commands, layouts and triggers can be committed to the repository. Opening a project lists what is there and runs none of it: every command line is shown unrendered before anything runs, and consent is recorded against a digest of the bytes you were shown, so a `git pull` that rewrote a workflow reads as stale rather than approved.

Tervin also attaches to sessions you already have. `tmux -CC` windows become tabs and panes become splits, and zellij runs in a pane. That capability is `Partial` and says which half is missing.

## Driving Tervin from outside

Three ways in, each off until you turn it on and each gated: **`tervin://`** navigates and never runs, **`tervin ctl`** is a local socket whose acting verbs reach Tervin Rules as an external tool, and **AppleScript** gets a dictionary with no `do script`. Approvals can be answered from a Notification Center banner, and Touch ID can sit in front of High and Critical approvals. [SECURITY.md](SECURITY.md) has the detail.

## Building it yourself

Builds with Rust 1.82, the MSRV `Cargo.toml` declares, and Node 20+; verified on Rust 1.97.1 and Node 22, which is what CI runs.

```sh
pnpm install --frozen-lockfile
pnpm app                 # development, with hot reload
pnpm app:build           # a .app and .dmg

cargo test --workspace   # the Rust suite: real PTYs, real subprocesses
pnpm exec vitest run     # the UI suite
```

`pnpm` rather than `npm`: the lockfile is `pnpm-lock.yaml` and `packageManager` pins the version.

**A binary cargo builds on its own is not a way to run Tervin.** The window's contents are built by Vite into `ui-dist/`, which is generated rather than committed and embedded into the binary by `crates/tervin-app/tauri.conf.json`, so the tree cargo clones has no frontend in it. `pnpm app:build` builds the frontend first.

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): the crate graph and the decisions behind it.
- [DESIGN.md](docs/DESIGN.md): tokens, geometry, and what the interface may not do.
- [COMPONENTS.md](docs/COMPONENTS.md): every component and its pinned geometry.
- [INDICATION.md](docs/INDICATION.md): what may be said about work in progress.
- [AGENTS.md](docs/AGENTS.md): runtimes, accounts, permission status, MCP, handoff.
- [ACCESSIBILITY.md](docs/ACCESSIBILITY.md): what a screen reader and a keyboard can reach.
- [PERFORMANCE.md](docs/PERFORMANCE.md): where a launch goes.
- [EXTENSIBILITY.md](docs/EXTENSIBILITY.md): why there is no plugin API.
- [UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md): why one composer addresses two destinations.
- [SECURITY.md](SECURITY.md): the threat model, and how to report something.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on this, and the release runbook.

<a id="status"></a>

## Status

> **v2.1.1 is released.** A 2.2.0 release is being cut from this tree, and until it publishes
> every route that installs rather than builds delivers v2.1.1 — the `curl` installer and the
> cask download that release's artefacts, and the formula compiles that tag's own source. Each
> works exactly as its row describes and hands over a build older than this file. For the code
> in your checkout, see Building it yourself.
>
> **Local data formats are not stable.** Blocks, Threads and prompt history live in a SQLite database that gains columns as features land. Do not treat it as an archive.
>
> **macOS only, in practice.** "Should work on Linux" is not a claim, it is a guess. Linux is deferred rather than merely unexercised: it was removed from the road to 1.0 on 2026-08-16. The tree compiles there and CI runs the suite there, and `packaging/linux/` builds a `.deb`, an `.rpm` and an AppImage. Nobody has opened a window, installed one of those packages or driven a pane on Linux, nothing is published, and `Platform::exercised` is still false.
>
> **Every build is unsigned and unnotarised**, so a checksum is the only thing vouching for a binary.
>
> **Nothing here has been used in anger.** The suite is substantial, but a test suite is not a user.

Deliberately incomplete, and tracked rather than hidden:

- **Attaching to one pane from two windows.** The supervisor takes more than one client; Tervin builds a single window.
- **A Thread does not survive the window.** Only the pseudo-terminals move into the daemon.
- **Flag completions for a command your shell does not know.** ⌘E asks your shell; there is no curated corpus.
- **An SSH latency number.** SSH exposes none, so Tervin shows none.
- **Linux and Windows.** Not claimed. Linux stands where the notice above says. Windows is out of scope for v1.0 and has the trait boundaries and nothing else.

## Licence

MIT. See [LICENSE](LICENSE).
