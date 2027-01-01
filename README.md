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

The first build downloads one file besides the packages: `scripts/libghostty-vt.sh` fetches the terminal library the pane daemon links, checks it against a pinned sha256 and keeps it under `target/`. The `pnpm` scripts run it for you.

Rust 1.90 or later, the MSRV `Cargo.toml` declares, and Node 20 or later; verified on Rust 1.97.1 and Node 22, which is what CI runs, and type-checked on 1.90.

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
| **Muse Code** | Its session protocol over stdio | **For what it asks**: one refused command was seen to hold, on 1.5.5 |
| **A local model endpoint** speaking the OpenAI dialect | HTTP on an address you control | N/A: it answers, it cannot act |
| **Codex, Aider, OpenCode, Cursor Agent** | Managed pane, full terminal fidelity | No, and Tervin says so |

Anything that speaks ACP or the OpenAI dialect can be added from Settings. The two gates differ: under ACP a refusal blocks the action (under ACP 2, which you ask for per agent in Settings, the agent acts itself and nothing confirms that it kept to a refusal); under Claude Code's hook the gate fails open if Tervin becomes unreachable, and the hook prints `This tool call was NOT checked against Tervin Rules` when that happens. Tervin never answers `allow` through a hook, only `deny` or `defer`. [AGENTS.md](docs/AGENTS.md) has the rest.

## Nine surfaces

Terminal ⌘1, Board ⌘2, Agents ⌘3 and Review ⌘4 are the four places a working session moves between, and each is a row in the sidebar. History, Graph, Usage, Diagnostics and Settings are under More at the sidebar's foot: Settings is also ⌘, and the other four have an action with no default chord, which Settings can bind. The sidebar down the left side is the one navigation and there is no top bar. It is 256px wide, and a 64px icon rail below 1000px of window width or where you chose it. Above the four places it says what is waiting on you: "Nothing is waiting on you", or a count and one row per agent, and a row goes to that agent's pane and answers nothing. A problem row is drawn at its foot only while there is a problem: a daemon Tervin can no longer reach, errors logged since you last opened Diagnostics, a remote session that ended. A launch opens on the Terminal.

- **Agents** is where something is waiting on you, and the block at the top of the sidebar is the same list from anywhere else.
- **Board** is the work in flight. Four columns, To do, In progress, In review and Done, over the Task transition table; a card names its task, its repository and the agent on it with that agent's state, and moves by dragging, with Done taking no drop. Specs was a surface of its own and is a view of Board now.
- **Review** is the working tree's changes, read hunk by hunk. Its row in the sidebar counts the files changed.
- **History** is what ran, what was launched and what was answered, in three views. Commands is the Blocks. Runs lists the ledger and opens a trace: the Run, its named Block if present, and a bounded read of its Thread's events, which can be copied as Markdown. Decisions is the Ledger, every command and every refusal in order, each row sealed against the one before it: tamper-evident, not signed. Runs and the Ledger were surfaces of their own, and each loads when its view is opened.
- **Graph** is this window's agents as a picture at full width, in three views: Trace, a column per Thread with its tool calls and requests for permission down it; Threads, one circle per Thread; and Roles, one circle per stored role. Under them is a timeline that can be scrubbed and replayed. A line is drawn only where an event named both ends, such as a tool call, a request, a subagent or a handoff Tervin recorded. A Thread that has gone quiet, a tool call far longer than the rest and a request about to be answered without you are flagged in words. The Terminal's right-hand column is its preview, opened from the palette, and its one button opens this surface. Its Code view is the project's structure, read from a source that already knows it and only when you press that source's row: opening the view lists the project's root and reads nothing else. The Cargo row runs `cargo metadata --no-deps --offline` with the cargo your environment selects, from your home directory; the package.json row reads `package.json`, `pnpm-workspace.yaml` and `tsconfig.json` as data and runs nothing; the graphify row reads `graphify-out/graph.json` as data and does not run graphify. One source is drawn at a time, each says what it cannot tell, and Tervin parses no source code.
- **Diagnostics** is the log and the parsed diagnostics, and was called Debug.
- **Settings** is a surface rather than a dialog over one: one scrolling page of sections, not an interruption.
- **Usage** is what was recorded about this window's agents, this machine's ledger and this project's board: how many usage reports each agent sent, with the tokens and the money in the newest report that carried each and that report's own time; how many of the newest runs a gate allowed, refused or only observed; and, over the last 30 local days, the board's verdict outcomes and how long its review gates waited. It draws no rate and no estimate, and it says on its face what it cannot show: cost and tokens per day, because a stored report does not say whether it is a running total or one turn's, and how long agents' requests for permission waited, because their answers carry no request id. It was called Insights.

Overview was the twelfth surface and is removed. The sidebar, the More menu, the command palette and the keymap's dispatch read one list, so a surface cannot be in the navigation and missing from a search.

The interface is shadcn/ui on Base UI with Tailwind v4, in a light theme and a dark one; Settings follows the system or picks one. The terminal has its own colours and is the darkest thing in the dark window. One colour, a neon magenta, means an agent is waiting on you and is used for nothing else, and only something running glows. Token use, cost, machine load and tool versions are hidden until you turn them on under Settings, Readouts. [DESIGN.md](docs/DESIGN.md) has every token and the rules the interface keeps.

## Keys

| | |
| --- | --- |
| ⌘K | Command palette |
| ⇧⌘F | Search Blocks, prompts, files, commits and live panes at once |
| ⌘J | Jump to a directory |
| ⌘B | Toggle the context inspector |
| ⌘T | New tab, its shell in the focused pane's directory, until Settings says otherwise |
| ⌘N | New terminal: a new tab, or what Settings, Layout says |
| ⇧⌘[ ⇧⌘] | Previous and next tab |
| ⌘D | Split right |
| ⌥⌘← ⌥⌘→ ⌥⌘↑ ⌥⌘↓ | Focus the pane in that direction |
| ⌃⌘← ⌃⌘→ ⌃⌘↑ ⌃⌘↓ | Move the divider that way; ⌃⌘= evens the panes out |
| ⌥⇧⌘← ⌥⇧⌘→ ⌥⇧⌘↑ ⌥⇧⌘↓ | Move the pane that way, trading places with its neighbour |
| ⌘/ | Every binding, with the reason where a key answers nothing |

Every binding is editable in Settings.

## Threads

Open a pane and type `claude`, and it becomes a Thread: titled after your prompt, with replies, tool calls and file changes recorded and searchable. Such a session is read-only; launch from the Agents surface if you want Tervin Rules to gate it.

Several Threads can run at once, each in its own git worktree on a `tervin/` branch, checked out at HEAD. Sharing the project directory instead is a per-Thread choice. A **Context Bundle** moves work between agents: task, plan, files touched, commands, tests, open problems, what was refused, and a list of what it left out.

## Triggers watch a pane's output

A trigger is a regular expression over every line a pane produces, plus an action. Matching happens after Tervin's own markers are stripped and never inside the alternate screen. **notify** puts a line in the toast stack at the foot of the window. **capture** annotates the Block. **run** dispatches a command through Tervin Rules with the trigger as the actor. **start a Thread** attaches the finished Block's output and starts an agent in its own worktree. `highlight` is accepted, stored, and performed nowhere, and is marked *(not performed)* wherever it is shown.

## A project's own `.tervin/`

Workflows, notebooks, saved commands, layouts and triggers can be committed to the repository. Opening a project lists what is there and runs none of it: every command line is shown unrendered before anything runs, and consent is recorded against a digest of the bytes you were shown, so a `git pull` that rewrote a workflow reads as stale rather than approved.

Tervin also attaches to sessions you already have. `tmux -CC` windows become tabs and panes become splits. That capability is `Partial` and says which half is missing.

## Driving Tervin from outside

Three ways in. **`tervin://`** links open a project, a Thread, a tab, a saved layout or a page of Settings, run no command you did not press for, and have no switch. The other two are off until you turn on External control: **`tervin ctl`** is a local socket whose acting verbs reach Tervin Rules as an external tool, and **AppleScript** gets a dictionary with no `do script`. Approvals can be answered from a Notification Center banner, and Touch ID can sit in front of High and Critical approvals. [SECURITY.md](SECURITY.md) has the detail.

## Building it yourself

After the install above, the development app with hot reload:

```sh
pnpm app
```

The suites, and the two type checks:

```sh
sh scripts/libghostty-vt.sh             # once, before cargo is run on its own
cargo test --workspace --no-fail-fast   # the Rust suite: real PTYs, real subprocesses
pnpm exec vitest run                    # the UI suite
pnpm typecheck                          # tsconfig.json, then tests/e2e/tsconfig.json
```

`pnpm` rather than `npm`: the lockfile is `pnpm-lock.yaml` and `packageManager` pins the version.

**A binary cargo builds on its own is not a way to run Tervin.** The window's contents are built by Vite into `ui-dist/`, which is generated rather than committed and embedded into the binary by `crates/tervin-app/tauri.conf.json`, so the tree cargo clones has no frontend in it. `pnpm app:build` builds the frontend first.

## Documentation

- [USER-GUIDE.md](docs/USER-GUIDE.md): using Tervin, for the person at the keyboard: the first launch, agents and what "observed" means, the switches that are off, terminfo, crash reports.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): the crate graph and the decisions behind it.
- [DESIGN.md](docs/DESIGN.md): the two themes, every token, and what the interface may not do.
- [COMPONENTS.md](docs/COMPONENTS.md): the stock components, the edits made to them, and Tervin's own.
- [INDICATION.md](docs/INDICATION.md): what may be said about work in progress.
- [AGENTS.md](docs/AGENTS.md): runtimes, accounts, permission status, MCP, handoff.
- [AGENT-GUIDE.md](docs/AGENT-GUIDE.md): for an agent in a pane: finding `tervin ctl`, waiting for a command, asking for an approval, and what it cannot do.
- [ACCESSIBILITY.md](docs/ACCESSIBILITY.md): what a screen reader and a keyboard can reach.
- [PERFORMANCE.md](docs/PERFORMANCE.md): where a launch goes.
- [EXTENSIBILITY.md](docs/EXTENSIBILITY.md): why there is no plugin API.
- [EXTENSION-API.md](docs/EXTENSION-API.md): writing an extension: the manifest, what its program may ask for, every limit and refusal.
- [UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md): why one composer addresses two destinations.
- [TESTING.md](docs/TESTING.md): what the Warden pipeline feeds Warden, and what is absent.
- [SECURITY.md](SECURITY.md): the threat model, and how to report something.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on this.

<a id="status"></a>

## Status

> **v2.2.0 was the last published release.** The repository is public and built from source:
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

- **A tmux tab in another window.** Any other running tab or pane can be moved to one; a tmux tab stays in the window that attached it.
- **A Thread does not survive the window**, except a new Codex or Claude Code Thread in a worktree of its own, where you turn that on in Settings, Agent tools. It is off, it was seen with one real Codex turn and one real Claude Code, each for a minute at most, and nothing is answered while Tervin is closed: Claude Code then waits at its next tool call. The daemon moves only the pseudo-terminals.
- **Flag completions for a command your shell does not know.** ⌘E asks your shell; there is no curated corpus.
- **An SSH latency number.** SSH exposes none, so Tervin shows none.
- **Linux and Windows.** Not claimed, and no longer built either. Linux stands where the notice above says. Windows is out of scope for v1.0 and has the trait boundaries and nothing else.

## Licence

MIT. See [LICENSE](LICENSE).
