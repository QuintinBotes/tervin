# Using Tervin

A short guide for the person at the keyboard. [AGENTS.md](AGENTS.md) goes deeper on agents,
[AGENT-GUIDE.md](AGENT-GUIDE.md) is written for an agent running in a pane, and the
[README](../README.md) says how to build Tervin from source.

## The first launch

Tervin opens on the Terminal with your login shell in one pane, and a page over it says three
things: where agents are started, what "observed" means, and which switches are off. It is shown
once. **Welcome to Tervin** under Help in the command palette (⌘K), or under More at the foot of
the sidebar, opens it again.

## The terminal

It is a real terminal: `vim`, `less`, `tmux`, `ssh`, mouse reporting and bracketed paste work as
they do elsewhere. ⌘T opens a tab, ⌘D splits the pane, ⌥⌘ and an arrow moves focus between panes,
and ⌘/ lists every binding as it is bound now. Every binding can be changed in Settings › Keyboard.

**If you use Ghostty**, Settings › Appearance › Ghostty config takes your font, your
theme's sixteen colours, cursor, scrollback in lines and keys from its files. What you set in Tervin wins, and the lines it does not use are
listed there with the reason. In `settings.toml` the switch is `ghosttyConfig` under `[appearance]`.

Every command you run becomes a **Block**: its output, exit code, duration and any diagnostics,
searchable later from ⇧⌘F and listed under History › Commands. This needs the shell integration
Tervin injects into zsh, bash and fish; a pane where it could not be injected says so.

**Terminal profiles** are kept in `terminals.toml` in Tervin's configuration directory: a program,
its arguments, a starting directory, environment and a theme. A new pane opens with the default
profile.

**Files open where you choose.** A press on a path in a pane opens Tervin's file panel. Settings ›
Advanced › Open files in picks an editor found on this Mac, or a command of your own such as
`code --goto {file}:{line}:{column}`, and the press opens it at that line. In `settings.toml` this is
`editor`, for the known ones only: `editor = "zed"`.

**Opening a `.command` file.** In Finder, choose Open With › Tervin. Tervin shows the whole file and
where it is, and runs it in a new tab only when you press Run.

**Start at login, and no Dock icon.** Both are in Settings › Advanced and both start off. With the
Dock icon hidden, the menu bar item brings the window back, and so does opening Tervin again. In
`settings.toml` the icon is `dock_icon = "hide"` or `"show"`; starting at login is macOS's own record
and is not in the file.

**Finding things.** ⌘F in Settings searches every setting's name and explanation. In the command
palette (⌘K), `branch:` or any other kind's name and a colon lists only that kind; the kinds are also
buttons under the field.

**Tervin's own terminfo entry.** Panes report `TERM=xterm-256color`, which every machine knows. For
programs to read Tervin's own features (24-bit colour, curly and coloured underlines, focus
reports, synchronized output), run `tervin terminfo install`, which compiles the entry into your
`~/.terminfo`, and set `TERM = "tervin"` in a terminal profile's `env`. A machine you `ssh` to does
not have the entry; install it there yourself when you want it:

```sh
tervin terminfo show | ssh <host> -- tic -x -
```

## Agents

Start an agent from **Agents** (⌘3), or launch one from a card on **Board** (⌘2). An agent
started there runs under Tervin Rules: before it runs a command or changes a file, Tervin can ask
you, and a refusal stops it. Each one gets its own git worktree on a `tervin/` branch unless you
choose the project directory.

An agent you type into a pane yourself, such as `claude`, is still recorded as a Thread, but
Tervin did not start it and cannot gate it.

**Observed** means Tervin saw an action and could not stop it. Where a runtime waits for Tervin's
answer, the interface says approved or denied; where it does not, it says observed, and never
approved. A request waiting on you is drawn in magenta, the one colour used for nothing else, and
the top of the sidebar lists everything waiting.

**Review** (⌘4) is the working tree's changes, hunk by hunk. **History** is what ran, what was
launched and what was answered, including the Ledger, where each decision is sealed against the
one before it.

## Switches that are off until you turn them on

- External control, `tervin ctl` and AppleScript (Settings › Bridge)
- `tervin mcp`, and project files over MCP, each by a switch of its own (Settings › Bridge)
- Touch ID in front of High and Critical approvals
- Banners raised by a program in a pane (Settings › Notifications)
- Token use, cost, machine load and tool versions (Settings › Readouts)
- A daily check for a newer Tervin, which asks GitHub (Settings › Advanced › About)

Nothing leaves this machine that you did not attach: no scrollback, no files, no environment.
[SECURITY.md](../SECURITY.md) lists every outbound call.

## When Tervin stops unexpectedly

If Tervin panics, it writes a report in `crashes/` under its data directory before it exits, and the
next launch puts one line on the notice rail with the report's full path. The report holds the
version, the time, the thread, where the panic happened and the first line of its message: no
scrollback, no file contents, no environment. It is not sent anywhere; attach it to an issue
yourself if you want it read. A crash in native code that is not a panic leaves no report of
Tervin's; macOS keeps its own in Console.

The panes themselves can outlive the window: `tervin daemon start` moves them into a process of
their own, so a window that stops leaves the shells running for the next one to reattach.
