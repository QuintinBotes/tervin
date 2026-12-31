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

**⌘Z in a pane undoes the last split, move, resize or close**, and ⇧⌘Z does it again. A process that
has ended does not come back: undoing a close opens a new shell in the same place and folder, as
Reopen closed tab does, for the last close and within a minute of it. Undoing a split closes the pane it made, and asks
first if something is running there. In a tab that follows a tmux session, tmux arranges the panes.

**If tmux's keys are in your hands**, Settings › Keyboard › tmux keys puts tmux's defaults behind Ctrl-b
in a pane. It is off until you turn it on, and Ctrl-b twice sends one to the program. Your own bindings
come first. The keys Tervin has no action for are listed there; after Ctrl-b they go to the program, with the Ctrl-b. In
`settings.toml` the switch is `tmuxKeys` under `[appearance]`.

**If you use Ghostty**, Settings › Appearance › Ghostty config takes your font, your
theme's colours with its background and text, cursor, scrollback in lines, padding, font weights, copy on select, right-click paste,
Option as Alt, dimming of the other panes and keys from its files. What you set in Tervin wins, and the lines it does not use are
listed there with the reason. In `settings.toml` the switch is `ghosttyConfig` under `[appearance]`.
A key can be a sequence of any length, and can do several things in turn. The pane's header shows the keys held so
far. Escape lets go of them; a key that is not part of the sequence sends them all to the program. Ghostty's key
tables are not used, nor any key that would type.

**If you come from iTerm2, Terminal or Alacritty**, Settings › Appearance › Settings from another
terminal reads that application's settings when you press Read, or a file you choose: iTerm2's `.itermcolors` or a profile
exported as JSON, a `.terminal`, or an `alacritty.toml`. Each line says what it becomes, and only what you tick is taken. What is not
taken is listed with the reason. A profile becomes a terminal profile beside yours, and its command has a tick of its own.
Alacritty's older YAML file is not read; `alacritty migrate` turns it into the new one. For iTerm2 profiles kept in a folder
of your own, choose the file.

**To switch between looks**, save the settings as they are under Settings › Appearance › Sets of settings, and pick a set there or in
the command palette. A set holds your appearance, terminal settings and keys, without keys you made yourself. Change
history puts back what a switch changed, one setting at a time or all of it. Sets are not in `settings.toml`, which holds what is in force.

Every command you run becomes a **Block**: its output, exit code, duration and any diagnostics,
searchable later from ⇧⌘F and listed under History › Commands. This needs the shell integration
Tervin injects into zsh, bash and fish; a pane where it could not be injected says so.

**Language.** Settings › Appearance › Language puts the interface in English, Afrikaans, Bulgarian, Croatian, Czech, Danish, Dutch, Estonian, Finnish, French, German, Greek, Hungarian, Irish, Italian, Latvian, Lithuanian, Maltese, Norwegian, Polish, Portuguese, Romanian, Simplified Chinese, Slovak, Slovenian, Spanish, Swedish or Ukrainian, or in the language of this Mac where Tervin
has it. It changes at once and closes nothing. What programs and agents say, what you send them, the terminal, `tervin`'s
command line, the menu bar, macOS notifications and most errors stay as they are; the last three are English. Every translation was made by a machine: a sheet with
such a sentence about approvals, rules, secrets or what leaves your Mac says so and can show the English. In
`settings.toml` it is `language` under `[appearance]`: `"system"`, `"en"`, `"af"`, `"de"`, `"es"`, `"fr"`, `"nl"` or `"zh-Hans"`.

**Space around the text.** Settings › Appearance sets the space between a pane's edge and its text, at the sides and
above and below. In `settings.toml` these are `terminalPaddingX` and `terminalPaddingY` under `[appearance]`, 0 to 40.
Margin around full-screen programs, `fullScreenPadding`, takes it away while a program such as vim is open.

**Completions.** ⌘E lists what your shell completes the line with; type there to narrow the list.
Settings › Keyboard › Completions can open it on Tab as well, or list the answers under the line while
you type. Both ask a shell Tervin starts in the pane's folder, so your completion scripts run then too.
In `settings.toml` it is `completions` under `[appearance]`: `"key"`, `"tab"` or `"typing"`.

In zsh the same list says what an alias at the start of the line stands for, and puts that in its place
when you press it, without running anything. ⌘E also gives each option on the line its line from the
program's own `--help`. That needs the switch under Settings › Shell integration › Flag completion from
--help, and works only for options your shell does not complete; otherwise it says that no help was found.

**Typing over a slow `ssh`.** What you type is drawn at once, underlined until the other machine has shown
it, and taken away if it does not. It starts when that machine has shown a letter you typed, so not at a
password question, and stays off on a fast link and in full-screen programs. Settings › Appearance › Show
what you type at once on a slow link turns it off. In `settings.toml` it is `guessTyping` under `[appearance]`.

**Writing commands in a text field.** Settings › Appearance › Edit commands in a text field draws a field at the foot
of a pane whose shell waits for a command. The mouse, selection and undo work in it as in any Mac text. Return runs
what you wrote, ⇧Return adds a line (in bash a command has one line), ↑ opens the command history and Tab lists
completions. ⌘L moves between the terminal and the field, and from the field puts your line at the shell's own prompt.
Your shell's own keys, vi mode and suggestions do not work in the field, `!!` is not expanded, and what you have not
sent is gone when the pane closes. It is there for zsh and bash on this Mac, not over `ssh`, in a container or in tmux.
While a command runs, all keys are the program's. In `settings.toml` it is `commandField` under `[appearance]`.

**New tabs, windows and panes.** ⌘T opens a terminal. Settings › Appearance › New tab opens can make it a new Git
worktree or one of your saved layouts; ⌘N and the + button stay a terminal. The rows under it say where a new window, tab and
pane start. In `settings.toml` these are `newTabOpens` (`"terminal"`, `"worktree"` or a layout's id), `newWindowFolder`,
`newTabFolder` and `newPaneFolder` (`"default"`, `"focused"`, `"project"`, `"home"` or a whole path) under `[appearance]`.

**The tab strip.** Settings › Appearance › Hide the tab strip, or "Hide or show tab strip" in the palette, gives its place to
your terminals. The sidebar then says how many tabs there are and which want you, and its menu lists them and brings the
strip back. Close button puts a tab's ✕ on the left. In `settings.toml` these are `tabStripHidden` and `tabCloseSide`
(`"left"` or `"right"`) under `[appearance]`.

**Several panes in one split.** "New tab in this split" in a pane's menu or the palette opens a terminal in front of the one you
are in, with small tabs over both. ⌘] and ⌘[ go through them. "Join another split's tabs" and "Leave this split's tabs" move
a pane in and out, a file as well. "Arrange panes: columns that scroll" gives every pane of a row one width
and lets the row scroll sideways; ⌘D adds a column, a divider or ⌃⌘→ changes the width, and any other arrangement ends it. A
pane out of sight that waits on you is marked in the row of tabs above.

**Typing in several panes.** ⌥⌘B sends what you type to every pane of the tab. For panes in other tabs, search the palette for
"Broadcast also to": each row names the panes it adds. While it is on, every pane it reaches says so, and so does its tab.
A pane out of sight, or one that runs an agent or a full-screen program, joins only if you go to it and choose "Add this pane to the broadcast".

**Layouts and tab templates.** Connections › Save this arrangement keeps your tabs and panes, of this window or of every one,
and a command for each pane. Write `{{name}}` in a command and the layout asks for it each time. It then shows every
command with your answers in it, and runs them when you press Open. Without a question the commands are only typed.

**Terminal profiles** are kept in `terminals.toml` in Tervin's configuration directory: a program,
its arguments, a starting directory, environment and a theme. A new pane opens with the default
profile.

**Files open where you choose.** A press on a path in a pane opens Tervin's file panel. Settings ›
Advanced › Open files in picks an editor found on this Mac, or a command of your own such as
`code --goto {file}:{line}:{column}`, and the press opens it at that line. In `settings.toml` this is
`editor`, for the known ones only: `editor = "zed"`.

**The file panel** edits text, and shows a Markdown document, a picture, or a PDF a page at a time. In a Markdown file a
Mermaid block is drawn, and Put at the prompt under a code block types its one line at the focused pane's prompt with no
Return. Settings › Appearance has two switches for it, both off: Save files by themselves, a second after you stop typing,
and Format on save, by the language server you turned on for the project. In `settings.toml` they are `fileAutosave` and
`formatOnSave` under `[appearance]`.

**Web addresses open where you choose.** Settings › Advanced › Open web addresses in takes a site and an app:
`github.com`, `*.example.com` for every site under it, or `github.com/acme` for one part of it. The most exact rule is used,
and an address with no rule opens in your default browser. The rules are not in `settings.toml`, because a program can write that file.

**Links to Tervin.** In the built app, a `tervin://` link opens a place and never runs or types anything. While a sheet or a dialog is open it opens nothing and a notice says so. Write a space as `%20`.

| Link | What it opens |
|---|---|
| `tervin://project/Users/you/code/thing` | That folder as the project |
| `tervin://tab/Users/you/code/thing` | A plain shell in a new tab in that folder, inside the project or your home folder |
| `tervin://layout/Work%20day` | The saved layout of that name: its folders and commands are shown first, and it opens when you press Open |
| `tervin://settings/keys` | A page of Settings: `appearance`, `approvals`, `notifications`, `readouts`, `agentTools`, `advanced`, or a group such as `keys`, `terminals` or `hosts` |
| `tervin://thread/thr_…` | A Thread |

**Opening a `.command` file.** In Finder, choose Open With › Tervin. Tervin shows the whole file and
where it is, and runs it in a new tab only when you press Run.

**Start at login, and no Dock icon.** Both are in Settings › Advanced and both start off. With the
Dock icon hidden, the menu bar item brings the window back, and so does opening Tervin again. In
`settings.toml` the icon is `dock_icon = "hide"` or `"show"`; starting at login is macOS's own record
and is not in the file.

**Pause idle agents.** Settings › Advanced › Shell integration, off by default. An agent you started in a pane is paused when its turn has
ended and nobody has used the pane for the time you choose. The pane says so, and the agent goes on when you go to the
pane or type in it. Paused, it and the MCP servers it started do nothing at all, timers and connections included: a
server that does work of its own between turns stops too, because Tervin cannot tell it from one that waits. Only an agent that tells Tervin when its turn
ends is paused, as Claude Code does. In `settings.toml` it is `pauseAgentsAfter` under `[appearance]`, in minutes; `0` is never.

**Another app icon.** Settings › Advanced › App icon has four: the standard one, a light one, a grey
one and a black and white one. It changes the Dock icon while Tervin runs. Finder, and the Dock while
Tervin is closed, keep the standard one. In `settings.toml` it is `app_icon = "light"`, or `"grey"`,
`"mono"` or `"standard"`.

**Dictation.** Settings › Appearance › Dictation, off until you turn it on. Then ⇧⌘M, or Dictate in the composer, opens the
microphone, and "Microphone on" stands at the top of the window. Press again and the words are put in the composer, or at the prompt of the pane you
were in, and wait there: nothing is sent and no Return is typed. Escape throws them away, and two minutes is the longest.
At a pane it works only at a shell prompt Tervin can see. For an agent or another program in a pane, dictate in the composer with Terminal chosen, read the words, and
press Type. macOS asks twice the first time, for speech recognition and for the microphone, and may ask again after you build Tervin again.
A language macOS cannot recognise on this Mac is refused; add it in System Settings › Keyboard › Dictation, or choose another. It needs the built app, not
`pnpm app`. In `settings.toml` the language is `dictationLanguage = "nl-NL"` under `[appearance]`; the switch is not in the file, because a program can
write it.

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
Tervin did not start it and cannot gate it. After a restart that ended it, the pane offers the command that
continues a Claude Code or Codex session, and runs nothing itself. For Codex only where exactly one session was open
in it, so not after `/new`.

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
- A page your own phone can refuse a waiting agent from, and never allow one (Settings › Approvals › Phone)
- Banners raised by a program in a pane (Settings › Notifications)
- Dictation, which also lets programs in panes use the microphone once macOS lets Tervin (Settings › Appearance)
- Saving files by themselves, and formatting on save (Settings › Appearance)
- Token use, cost, machine load and tool versions (Settings › Readouts)
- What each pane runs in, beside its folder and branch: Python environment, Node version and
  Kubernetes context, each by a switch of its own (Settings › Readouts)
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

### Terminals keep running

Your terminals go on when you quit Tervin, when you update it and when it crashes. The next launch shows
them again as they are, and says which sessions are live. A process of Tervin's own holds
them. It starts with Tervin and never at login, it ends five minutes after nothing uses it, and if
nothing connects to it for seven days it ends with the terminals in it. Agents Tervin started still end when it quits.

- **Quitting** asks only when a command or an agent runs, when Tervin cannot tell, or when a file has unsaved
  changes. The question names the terminals that go on, and "Quit and End Terminals" ends them all.
- **Settings, Shell** lists them, also after a relaunch, with a Stop on each. The switch "Keep terminals
  running when Tervin quits" is there too, and applies from the next launch:
  off, new terminals end with Tervin and ones already kept stay until you stop them.
- **`tervin attach`** shows them in any other terminal, also over `ssh`, in the tabs and splits Tervin last
  saved; ones it saved no place for are tabs, and a line says so. Press the prefix, Ctrl-B, and then: `c` for a
  tab, `%` or `"` for a split, `n`, `p` or `1` to `9` for a tab, an arrow or `o` for a pane, `z` to
  show one pane alone, `x` or `&` to end a pane or a tab (asked first), `d` to leave them running, `?` for this list. The prefix pressed
  twice sends itself. It is `--prefix C-a` if you give that, else the one in Settings, Shell, else your `tmux.conf`'s.
  - Tabs and splits you make there are remembered for the next `tervin attach`. Tervin's window does not show
    them; Settings, Shell lists the terminals. What you rearrange in the window shows at the next `tervin attach`.
  - There is no scrollback, mouse, picture or resizing of a split there. This view is on macOS only. With two of
    them on one terminal and Tervin closed, a program that asks the terminal something, as `fish` does, gets no answer.
- **`tervin attach <id>`** shows one alone; the first letters of the id are enough, and `tervin attach --list` lists them.
  Press Ctrl-\ and then `d` to leave it running.
- In one of Tervin's own terminals `tervin attach` only lists, because Tervin would record what the other one
  prints. Commands you type in an attached terminal make cards only if Tervin shows the same terminal, and then both share one size.
- **After an update** that cannot use the process an older Tervin started, Tervin names the terminals it
  holds and asks before it closes any. If you keep them, Settings can stop them but not show them.
- If the process cannot be started, terminals open in the app as before and a line says so.
- The quick terminal is not kept.
