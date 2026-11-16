<div align="center">

<img src="docs/superpowers/specs/assets/tervin-mark.svg" alt="Tervin" width="72">

# Tervin

**The agent-native terminal workspace.**

A real terminal that runs coding agents beside your shell and keeps an honest record of what each of them did.

</div>

---

## Build from source

macOS only, and the one way in: the `curl` installer, Homebrew and the `.dmg` were removed on 2026-09-01.

```sh
pnpm install --frozen-lockfile
pnpm app:build           # a .app and .dmg
```

Rust 1.82 or later, the MSRV `Cargo.toml` declares, and Node 20 or later; verified on Rust 1.97.1 and Node 22, which is what CI runs.

The `tervin` command is the built binary, `target/release/tervin`, and the same binary sits inside the bundle at `Tervin.app/Contents/MacOS/tervin`. Nothing puts it on `PATH` or edits a shell rc file for you; make your own link if you want the short form:

```sh
mkdir -p ~/.local/bin
ln -s "$PWD/target/release/tervin" ~/.local/bin/tervin
```

Building it yourself, below, has the development and test commands.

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

## Twelve surfaces

Terminal ⌘1, Board ⌘2, Agents ⌘3, Specs ⌘4 and Settings ⌘5 are the first five digits. Overview ⌘6, Runs ⌘7, Insights ⌘8, Review ⌘9 and Ledger ⌘0 are the rest of the digits; History ⇧⌘8 and Debug ⇧⌘9 are the two you go to deliberately. The rail down the left side is the one navigation, at 64px or 220px on its own chevron: it draws Terminal, Board, Agents, Specs, Review and Settings, and folds the other six under a More control that opens in place. Nothing is removed by the fold, since the palette and every chord reach all twelve, and a launch opens on the Terminal.

- **Agents** is where something is waiting on you. Its badge counts decisions, not running agents.
- **Ledger** is every command and every refusal in order, each row sealed against the one before it. Tamper-evident, not signed.
- **Runs** lists the ledger and opens a trace: the Run, its named Block if present, and a bounded read of its Thread's events. It loads when opened, and one trace can be copied as Markdown.
- **Settings** is a surface rather than a dialog over one: a place with a five-page sub-nav, not an interruption.
- **Board** is the work in flight. Three columns over the Task transition table, a stats strip, and a list at its foot of what the design draws there that this tree does not, including the drag, so a card stays in the column its status puts it in.
- **Overview** is the fleet at a glance, drawn from what the window already reads: this window's Threads waiting on you and running, the open gates, Tasks per board column, the newest runs, the repository and the path index. It loads when opened, and it names on its own face what it does not draw yet, Recent verdicts.
- **Insights is the one surface not built in this tree yet; eleven are built.** It is on the rail, reachable by its chord, and says on its own face that it is not written and which phase of the v3 build writes it. Nothing on it claims a capability.

The rail, the command palette and the layout modes read one list, so a surface cannot be in the navigation and missing from a search.

## Keys

| | |
| --- | --- |
| ⌘K | Command palette |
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

Tervin also attaches to sessions you already have. `tmux -CC` windows become tabs and panes become splits. That capability is `Partial` and says which half is missing.

## Driving Tervin from outside

Three ways in, each off until you turn it on and each gated: **`tervin://`** navigates and never runs, **`tervin ctl`** is a local socket whose acting verbs reach Tervin Rules as an external tool, and **AppleScript** gets a dictionary with no `do script`. Approvals can be answered from a Notification Center banner, and Touch ID can sit in front of High and Critical approvals. [SECURITY.md](SECURITY.md) has the detail.

## Building it yourself

After the install above, the development app with hot reload:

```sh
pnpm app
```

The suites, and the two type checks:

```sh
cargo test --workspace --no-fail-fast   # the Rust suite: real PTYs, real subprocesses
pnpm exec vitest run                    # the UI suite
pnpm typecheck                          # tsconfig.json, then tests/e2e/tsconfig.json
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
- [TESTING.md](docs/TESTING.md): what the Warden pipeline feeds Warden, and what is absent.
- [SECURITY.md](SECURITY.md): the threat model, and how to report something.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on this.

<a id="status"></a>

## Status

> **v2.2.0 was the last published release.** The repository is private and built from source:
> this tree builds v2.2.0 with `pnpm app:build`, and the `curl` installer, Homebrew and the
> `.dmg` were removed on 2026-09-01. What you run is what is in your checkout; see Build from
> source.
>
> **Local data formats are not stable.** Blocks, Threads and prompt history live in a SQLite database that gains columns as features land. Do not treat it as an archive.
>
> **macOS only, and now only macOS is built.** "Should work on Linux" is not a claim, it is a guess. Linux is deferred rather than merely unexercised: it was removed from the road to 1.0 on 2026-08-16, and on 2026-09-01 what was left of it went with it — the two CI jobs, `packaging/linux/`, and the one Rust module a Linux build needed. Nobody has opened a window, installed one of those packages or driven a pane on Linux, nothing was ever published, and `Platform::exercised` is still false. A lane that compiles a product nobody runs buys a claim rather than a check, which is why it is gone rather than kept warm. `Platform` still names Linux and Windows, because rounding an unknown OS to the nearest one is how a build comes to believe something false about itself.
>
> **Every build is unsigned and unnotarised.** Nothing but the checkout it was built from vouches for a binary.
>
> **Nothing here has been used in anger.** The suite is substantial, but a test suite is not a user.

Deliberately incomplete, and tracked rather than hidden:

- **Attaching to one pane from two windows.** The supervisor takes more than one client; Tervin builds a single window.
- **A Thread does not survive the window.** Only the pseudo-terminals move into the daemon.
- **Flag completions for a command your shell does not know.** ⌘E asks your shell; there is no curated corpus.
- **An SSH latency number.** SSH exposes none, so Tervin shows none.
- **Linux and Windows.** Not claimed, and no longer built either. Linux stands where the notice above says. Windows is out of scope for v1.0 and has the trait boundaries and nothing else.

## Licence

MIT. See [LICENSE](LICENSE).
