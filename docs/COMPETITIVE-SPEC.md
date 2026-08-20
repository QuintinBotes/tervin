# Where Tervin stands, and where it should go

> **In development.** Tervin v0.1.0 is the first release. This document is a review of every
> terminal people actually use, an honest account of what Tervin lacks, and a specification
> for the work that follows. See the [status notice](../README.md#status) in the README.

Two things this document is not. It is not a marketing comparison: where a competitor is
better, it says so plainly, and where Tervin is behind for a good reason it says that too.
And it is not a wish list: every item is either specified well enough to build or marked as
a decision that has not been made.

Researched August 2026. Sources are listed at the end.

---

## 1. The honest baseline

What Tervin has, verified against the code rather than the roadmap. **`v0.1.0` is still the
only tag**, so most of what follows is what a build from source has and a downloaded one
does not; `CHANGELOG.md` marks which side of that line each entry falls on.

**Terminal.** PTY sessions, pane tree with arbitrary splits, zoom, swap, drag and keyboard
resize. A pane moves into a tab of its own, or duplicates with its program, directory and
environment, without ending its shell. Search over scrollback, and a vi cursor over it
(⇧⌘Space) with `hjkl 0 ^ $ w b gg G v V y / n N`. Broadcast input to every pane in a tab,
membership fixed when it is switched on. Paste history of what crossed Tervin, in memory
and gone at quit. Sixel and iTerm2 inline images. Ligatures. Unicode 11 width handling.
OSC 7, 8, 52, 133, 777 and 7373, with an OSC 52 read refused out loud. DEC private modes
including synchronised output and colour-scheme reporting. Paste safety. Copy on select.
Smart selection. Two chromes, fifteen terminal palettes, a theme editor with a contrast
report derived from the stylesheet, terminal profiles in `terminals.toml`, and
inactive-pane dimming. A keymap that is data with context scoping, every binding
rebindable, with the reference sheet (⌘/) and the optional hint bar built from the keymap
in force rather than from a list beside it. Session restore, and an opt-in
`tervin daemon start` that keeps the pseudo-terminals running past the window. Automatic
shell integration that never writes to an rc file, plus a consented offer to install the
hook on the far side of an `ssh` or a `docker exec`. ⌘E asks the user's own shell what
completes a command; ⌘J and ⌘R are the directory and command pickers.

**Blocks.** Every command with its output, exit code, duration, parsed diagnostics, test
results and ports. Searchable months later over FTS5. Bookmarks and tags. A note on a Block
and on a numbered range of its output, indexed beside the command. ⇧⌘F asks Blocks, prompt
history, files, commits and the live panes one question at once, grouped and never ranked
across groups. Triggers — a `RegexSet` over every line a pane produces — notify, annotate
the Block, run a command through Tervin Rules as their own actor, or start a Thread with
the output attached.

**Agents.** Claude Code over `stream-json` with a `PreToolUse` hook that genuinely blocks.
Any ACP agent. Codex over `codex exec --json`. OpenAI-compatible local models. Agents you
start yourself in a pane become Threads, read from the escape sequence they already emit and
the transcript they already write. Commands an agent runs become Blocks. N Threads run at
once, each in its own git worktree on a `tervin/` branch by default, grouped in the Deck by
state. A prompt sent into a busy runtime is held in order with that runtime's own reason
rather than dropped. Instruction files and MCP config the ecosystem already writes are
discovered and reported per runtime, never merged.

**The workspace.** Seven surfaces on ⌘1 to ⌘7 — Terminal, Plan, Agents, Review, Debug,
Tasks, History — over five zones and no sixth, with the inspector on ⌘B. First run reads
what is on the machine and writes nothing without consent, at one of three disclosure
levels. A project's own `.tervin/` — workflows, notebooks, saved commands, layouts,
triggers — is listed on open and runs nothing until its bytes are consented to. macOS
integration: an approval answered from a Notification Center banner through the same
decision path, Touch ID in front of High and Critical approvals and off until turned on, a
menu bar deck, a Dock badge, and a `tervin://` handler with two verbs that are both nouns.
Outside the window, `tervin ctl` — four verbs over a local socket, off by default, a fill
that never runs and a `--submit` evaluated by Tervin Rules as its own named actor — and an
AppleScript dictionary of two commands and three read-only properties, no `do script`,
behind the same gate and the same audit.

**Honesty machinery.** `CapabilityLevel::{Supported, Partial, Unsupported, Unknown}` with a
reason on every absence. `exit_code_reported` so a derived exit status is never shown as a
measured one. `runtime.unclassified` keeps a payload nothing could model rather than
dropping it, and it is a timeline row rather than a filtered one. Tervin never answers
`allow` on a runtime's behalf.

**Not present, and worth saying:** no Linux or Windows build (Linux deferred by decision on
2026-08-16, §3.1), no signing (§5, a decision rather than a gap), no kitty keyboard or
graphics protocol, no plugin API — declined, §5, with the argument in
`docs/EXTENSIBILITY.md` — no team or sync features, no instant replay, no floating panes
(§3.9), no layout file *of Tervin's own* that reopens a workspace — a committed
`.tervin/layouts/*.json` is listed and opens nothing, while a zellij `layout.kdl` does open
as panes (§3.10) — no attach from a second window or machine (§3.8, declined), no
cross-machine history sync (§4.5), and no MCP server over Tervin's own store (§4.7).

---

## 2. Terminal by terminal

### Warp: the only true competitor

Warp is the product Tervin is closest to, and in several dimensions ahead of it. Being
specific matters more than being reassuring.

**What Warp has that Tervin does not:**

| Gap | Detail | Verdict |
| --- | --- | --- |
| **Cloud agents (Oz)** | Event-triggered autonomous agents in containers, reacting to webhooks, CI, cron and Slack. 20 to 40 concurrent depending on tier. | **Close it, differently.** See §4. |
| **Warp Drive** | Team-synced storage of workflows, notebooks, environment profiles and MCP server lists. | **Close the local half, refuse the cloud half.** See §4.4. |
| **Cross-platform** | GA on macOS, Linux (X11 and Wayland) and Windows, including ARM64. | **Open, and deferred by decision.** §3.1. |
| **CLI flag completion** | Subcommand and flag completion for hundreds of CLIs, no plugin needed. | **Closed differently.** Tervin asks your shell rather than shipping a corpus, so a command nothing has a completion for still has none. §3.2. |
| **Blocks over SSH** | Shell integration, blocks and AI survive an SSH hop and subshells (`nvm`, venv, `docker exec`, `kubectl exec`). | **Closed, and unobserved end to end.** §3.3. |
| **Universal Input** | One box that reads a line and decides for itself whether it is a command or a prompt. | **Closed differently.** One composer, two explicit routes (Agent \| Terminal, ⌘I), and no intent detection: a misroute either executes prose or ships a command line to an agent, and both are consent failures in a product whose gate is the point. The decision is [docs/UNIVERSAL-INPUT.md](UNIVERSAL-INPUT.md). |
| **Notebook blocks** | A command, its output and prose, shared as a link with execution context. | Partly. §4.4. |
| **Team features** | SAML SSO, zero data retention, shared rules. | **Deliberately not.** §5. |
| **Multi-cursor input** | The prompt editor has multi-cursor. | **Deliberately not.** §3.6. |
| **Window opacity and blur** | Appearance settings for window transparency and background blur. | **Deliberately not.** §3.6. |

**What Tervin has that Warp does not:**

- **A permission gate that actually blocks.** Warp's agent asks for approval in its own UI;
  Tervin's `PreToolUse` hook stops the tool before it runs, and where it cannot it says so.
  Nothing in Warp models the difference between "I stopped this" and "I watched this".
- **Agents it did not launch.** Tervin reads a `claude` session you started yourself in a
  pane. Warp's agent is Warp's agent.
- **Runtime pluralism.** Any ACP agent, Claude Code, Codex, and local models, each with a
  declared capability level. Warp is one agent with model choice.
- **No account required.** Warp's AI is a credit system behind a login. Tervin runs against
  your own subscriptions, or entirely locally.
- **Exit-code honesty.** Warp reports what its agent tells it.

**The uncomfortable summary:** Warp is ahead on reach (platforms, cloud, teams) and on the
polish of completion. Tervin is ahead on trustworthiness and on working with the agent
ecosystem rather than replacing it. That is the axis to press.

### iTerm2: fifteen years of accumulated features

The deepest feature set of any macOS terminal, and the source of most "why can't Tervin do
X" questions from experienced users.

**Gaps worth closing:**

- **tmux control mode (`tmux -CC`).** Remote tmux windows render as *native* tabs and
  splits. Nobody else has this. **Built, stage one** — attach, window→tab and pane→split
  mapping, input/output, detach and reattach; what is not covered is in the capability
  note. **§3.4 has what shipped and what remains.**
- **Triggers.** Regex on output firing actions: highlight, notify, run a command, capture.
  **Built** — this was the extension point Tervin lacked entirely, and §3.5 has what shipped
  and which of the five actions is accepted and performed nowhere.
- **Instant replay.** Scrub terminal output backwards like video, with timestamps.
  **Reconsider:** Tervin's Blocks already answer "what did that command print", which is the
  usual reason people reach for replay. Full replay is a large feature for the remainder.
- **Python API.** Automate windows, panes, profiles, tmux.
- **Shell-integration extras.** Click to download a file over SCP, drag and drop to upload,
  per-host command history, recent directories by frecency. Tervin has the frecency part.
- **Profiles.** Named terminal configurations. Tervin has these now — `terminals.toml`,
  distinct from *agent* profiles in `agents.toml` and named so in Settings — with a shell,
  arguments, a directory, environment additions, and a theme and font for that pane. What
  iTerm2 has and Tervin does not is the per-profile *window* appearance: Tervin's chrome is
  one theme per window, and only the terminal grid follows the profile.
- **Composer.** Copy mode with vi keys and paste history are built — the latter narrower
  than iTerm2's by necessity, and §3.6 says why.
- **Annotations.** Built for everything a Block can hold: a note on the run, and a note on a
  range of lines *inside* a Block's output, both stored and both back after a relaunch. What
  iTerm2 also has is a note on a region of scrollback that no command owns, and that is
  **deliberately not** built — a pane has no anchor that survives a reflow. §3.6.

**Where Tervin is ahead:** Blocks as first-class records, agent integration, and a design
system rather than fifteen years of preference panes. iTerm2's own LLM chat is a side panel;
Tervin's Threads are part of the workspace model.

### Ghostty: the performance and native-feel benchmark

Fastest on macOS in 2026 tests, 2 to 5× WezTerm's rendering. Native AppKit UI. Flat
`key = value` config with live reload. Kitty graphics and keyboard protocols. Session
save and restore. `⌘F` search. OSC 133 click-to-position. 25M-line scrollback in one line
of config.

**Gaps:** Tervin's renderer is xterm.js in a WebView, which will not match a native GPU
terminal on latency or memory. This is a **real, structural disadvantage** and should be
stated rather than benchmarked away. §3.7 covers what can be done without a rewrite.

**Also missing:** kitty keyboard protocol (xterm.js does not implement it), kitty graphics
protocol, and a scrollback ceiling anywhere near 25M lines. Live-reloading *text* config is
half-answered rather than missing: appearance is not a file at all — it is SQLite behind a
live-previewing UI, so there is nothing there to reload — while the three files Tervin does
keep on disk, `agents.toml`, `terminals.toml` and `mcp.json`, are watched and re-read on
change, and a file that stops parsing is reported without discarding the configuration in
use. The keybinding surface — Ghostty's deepest non-renderer advantage, 85 bindable
actions measured hands-on — is now mostly answered rather than missing: sequences,
argument-carrying actions, fall-through and bind-to-bytes are built, and §3.11 accounts
for the rest item by item, including the one (keyboard selection) where the direction of
the gap reverses on inspection.

### kitty: the protocol author

Originated the kitty graphics and keyboard protocols, now adopted by Ghostty, WezTerm and
others. Python "kittens" as an extension system. Built-in tiling layouts. Broadcast input to
all panes. An SSH kitten that copies terminfo to the remote host automatically.

**Gaps:** the two protocols and a scriptable extension system. The protocols were already
refused with the renderer (§5); the extension system's absence now has its reason on
record too — `docs/EXTENSIBILITY.md`, and the sentence in §5. Broadcast input is built,
in the narrower shape §3.6 records. The
terminfo-copying SSH trick quietly fixes one of the most common remote annoyances and was on
this list until §3.3 asked what it would fix here: kitty needs it because it advertises
`TERM=xterm-kitty`, and Tervin advertises `xterm-256color`, which every host already knows.

### WezTerm: the multiplexer

The best built-in multiplexer of any terminal, plus **built-in SSH multiplexing that needs
nothing installed server-side**, all three image protocols, serial port support, and Lua
configuration that is a real programming language.

**Gaps:** its SSH multiplexing is the standout. Tervin has serial support already.

### Alacritty: the argument for doing less

Deliberately omits tabs, splits, ligatures and images. ~20MB resident, fastest renderer.
Vi mode for scrollback with regex hints.

**The lesson, not a gap:** Alacritty is a reminder that every feature in this document has a
cost. Tervin should not become the terminal that does everything badly. Vi-mode scrollback
was the one thing here worth taking, and it is built — §3.6 for the shape it was given.

### Apple Terminal.app

The baseline. Present on every Mac, starts instantly, and is what a new user compares
against. It has one thing Tervin should not lose sight of: it is *there*, with nothing to
install. Tervin's answer is `npx tervin`, which is close.

### Windows Terminal, Hyper, Tabby, Rio, Contour

Relevant mainly for cross-platform expectations. Windows Terminal sets the bar on Windows
(panes, profiles, JSON config, ConPTY). Tabby is the one to study for **SSH and serial
connection management with saved profiles and a vault**: closer to a connection manager than
a terminal, and Tervin's Connections panel is heading the same way.

### tmux and zellij: what people run *inside* a terminal

This is the category Tervin most needs to answer, because it is why people do not care which
terminal they use.

**tmux:** mature session persistence across disconnection, deep scripting, a large plugin
ecosystem. The reason it survives everything.

**zellij:** floating panes as a native feature, KDL layout files that save an entire
workspace including running commands, sandboxed WASM plugins, and a keybinding hint bar.
Native session persistence is still on its roadmap as of 2026.

What Tervin does with zellij is a stated capability rather than a row in this document:
the note on the Connections payload (`session_manager::zellij::capability_for`) names
what works — sessions listed via `zellij list-sessions --no-formatting`, attach opening
the session in a pane running your own binary, and, in a pane Tervin opened that way, the
four actions zellij's own CLI can carry to it: new tab, new pane, rename tab, go to tab.
Each is one `zellij action` against that session, rendered by the host from the argv it
will run (`session_manager::zellij::command_line`, built from `args_for`'s own vector) and
put to Tervin Rules on that line, so the line judged is the line that runs.
`runZellijVerb` in `ui/src/lib/store.ts` is its only caller and calls the host only on a
final allow. The verbs are round-tripped against a real zellij 0.44.3 session in
`crates/session-manager/tests/zellij.rs`, which stands each session up itself.

The note says "a pane Tervin opened" rather than "a pane attached to a session", and the
difference is a real one: the rows come from the pane's own `LaunchSpec`, so a `zellij
attach work` you typed at a Tervin prompt has none of them. Tervin cannot see a session
name in a pane's bytes, and will not guess one.

And the bound, which is upstream's. zellij has no control-mode equivalent — no
machine-readable protocol that streams pane output and layout events the way `tmux -C`
does — so the window-becomes-tab mapping tmux gets in §3.4 cannot exist for zellij until
zellij ships one.

The gate is worth stating exactly, because it is weaker than it sounds and the note does
not claim otherwise: a `zellij action` line classifies Low and `default_rules()` names no
zellij, so the usual answer is allow — and an allowed line leaves no audit row at all,
because `evaluate_action` records a trigger's action and not a person's. What the route
buys is that no surface can describe an action the spawn does not perform, and that the
deny, held-and-denied, edited-command and unrecognised-answer paths send nothing when they
are reached — all four held by `ui/src/components/palette.zellij.dom.test.tsx`, along with
an approval that arrives from the macOS banner instead of the sheet.

The sheet is reachable by hand, which the previous version of this paragraph denied. The
shipped `RequireApproval` rules are unanchored patterns read against the whole line and a
tab name is part of that line, so renaming a tab to `git push --force` is held under the
"Force push" rule — showing a low risk chip over a sentence about remotes, for an action
that pushes nothing. `commands::tests::zellij_gate` pins it. Matching inside a quoted
argument stays, because `sh -c 'git push --force'` is the same shape and has to be caught.

Reading a `layout.kdl` is the one zellij route deliberately absent from that note.
Importing a layout starts no zellij and needs none installed — it is a claim about
Tervin's own reader rather than about a session — so it is in §3.10 with the other
artefacts and not in a capability about what a session can be asked to do.

**Gaps for Tervin:**

- **Detach and reattach.** Was the single largest functional gap in this document, and is
  now the opt-in daemon in §3.8: a pane dies with the window unless you have run
  `tervin daemon start`, and a pane that daemon still holds comes back running. What tmux
  still has and Tervin does not is attaching from a second window — and being usable over a
  bare `ssh` into the machine at all, which is a different thing again.
- **Floating panes.** §3.9.
- **Layout files as a shareable artefact.** Tervin saves a session automatically; zellij lets
  you commit `layout.kdl` to a repository. One of those directions now works — a committed
  `layout.kdl` imports as tabs and splits, in the directories it names, with any command a
  pane carries typed at that pane's prompt and never submitted — and Tervin still writes no
  such file of its own. §3.10.
- **A keybinding hint bar** for discoverability. Built, off until asked for, and drawn from
  the keymap in force rather than from a list beside it. §3.6.

### Shells and the tools people bolt on

Much of what users call "my terminal" is actually the shell and four tools. Being honest
about the overlap:

| Tool | What it gives | Tervin's position |
| --- | --- | --- |
| **fish** | Autosuggestions and syntax highlighting with no plugins, friendlier config, better completions. | Tervin supports fish as a shell. Its *inline* autosuggestion is a shell feature and should stay there. |
| **zsh + compsys** | Every installed completion spec, already correct. | **The argument for §3.2 being "ask the shell" rather than "ship specs".** |
| **atuin** | SQLite history with full-text search, per-directory scoping, exit code, duration, hostname, session, encrypted cross-machine sync. | **Tervin already does the local half better** (it also has output, diagnostics and tests). atuin has **sync**, which Tervin does not. §4.5. |
| **zoxide** | Frecency `cd`. | **Done**: ⌘J, shipped in v0.1.0. |
| **fzf** | Fuzzy everything, `Ctrl-R`. | Done for commands, directories and paths. |
| **starship** | Fast informative prompt. | Prompt is the shell's business. Tervin should never fight it. |

**The strategic reading:** atuin and zoxide are the two tools Tervin genuinely subsumes, and
it should say so. fish and starship are not competitors and Tervin should keep out of their
way.

### The agentic newcomers

- **Zed 1.0** shipped April 2026 with **parallel agents** as its headline feature: Codex CLI
  alongside Claude Agent and Gemini CLI in one window, over ACP. Zed authored ACP; 25+ agents
  and JetBrains, Google and GitHub have adopted it. Copilot CLI added ACP in January 2026.
- **VS Code** standardised on MCP rather than ACP, and has custom agents with handoff buttons
  that carry context to a suggested next agent.
- **Cursor** has cloud agents alongside local ones.

**The gap that mattered most, and what closed it:** Tervin spoke ACP to *one* agent at a
time; Zed runs several **in parallel, in one window, with a thread each**. Tervin now runs N
Threads at once. `crates/agent-runtime/tests/parallel_threads.rs` holds three of them at a
filesystem barrier in the middle of their turns — two ACP agents over real pipes and a local
endpoint over real chunked SSE — and reads each stream back carrying its own thread id and
neither of the other two. What no runtime does is a *second turn inside one Thread*:
`Capabilities::concurrent_turns` is `Unsupported` on all four with each one's own reason, and
where a runtime refuses the composer shows that reason rather than a control that is disabled
and silent. **§4.1.**

**AGENTS.md** is read by 30+ tools and adopted in 60,000+ repositories. Tervin does not read
it. **§4.2: small work, real interoperability.**

---

## 3. Parity specification

Ordered by value per unit of work, not by section number.

### 3.1 Linux and Windows builds
`P1. Deferred by decision on 2026-08-16.` **No part of the exit criterion is met, and
none is being worked on.** Linux was removed from the road to 1.0 on 2026-08-16, during its
own survey and before any edit, so nothing there is half-built (`559d814`, and the status
notice in `README.md`). `linux-ci` (#31) is the parked branch; it found three real defects
before it stopped, two of them unsound tests. Windows is out of scope for v1.0 by the same
decision. The specification below is kept whole, because deferring work does not change
what it describes.

The code is Unix-general already and the PTY layer has no macOS-specific assumptions;
the honest blocker is that nothing has been *run* there. Add both to CI first, fix what
breaks, and only then claim support. Windows needs ConPTY behind the `portable-pty`
abstraction and a decision about shell integration, which has no equivalent to `ZDOTDIR`.

*Exit criteria:* CI green on all three, and the README's platform claim changes only after a
human has actually used each for a day.

### 3.2 CLI flag and subcommand completion
`P1. Built.` **Both halves of the exit criterion are met:** `git ` offers subcommands and
`git commit -` offers flags, out of the user's own completion system rather than a corpus
Tervin ships, and a shell Tervin cannot drive is named once in Settings › Bridge —
`crates/shell-integration/src/completion.rs`, with `UndrivableShell::notice()` called from
`crates/tervin-app/src/state.rs` per request and once from `commands::environment` for the
user who never opens the menu. Commits `17c889c`, `cc4c106`, `2182819`, `3b79a02`.

The largest remaining Warp gap when this was written. Three approaches, and this
specification picks one:

1. **Ship spec data** (Warp, Fig). A corpus to vendor and keep current; useless for internal
   tools. Rejected.
2. **Execute `--help` and parse it.** Works for any binary including private ones, but
   **executes an arbitrary program from `PATH`** to learn its flags. fish deliberately parses
   man pages instead, precisely to avoid that. Rejected as a default.
3. **Ask the user's shell.** zsh's compsys already knows every installed spec and is already
   correct. Drive it in a subshell and render the results in Tervin's own menu.

**Chosen: 3, with 2 as an explicit opt-in.** Rationale: zero guessing, zero execution of
anything the user has not already installed a completion for, and it inherits every spec they
already have. The cost is being shell-specific and fiddly to drive; fish and bash need their
own path, and an unknown shell falls back to path and history completion, which already work.

Approach 2 has since been built, and the opt-in is what it is: `shell-integration`'s
`help_parse` runs `<program> --help` — never `-h`, never with anything else the user typed,
never for a path rather than a name on `PATH` — and only when the setting is on *and* the
shell offered nothing for that line. The answer names the binary that was run, so a program's
account of itself is never rendered as something the user's completion system knew. Off until
someone turns it on, which means the sentence above still describes what Tervin does out of
the box.

*Exit criteria:* `git ` offers subcommands, `git commit -` offers flags, both sourced from the
shell. A shell Tervin cannot drive degrades silently to today's behaviour and says so once in
the Bridge panel.

#### What a spike established, so the next attempt does not rediscover it

Approach 3 was tried against real zsh 5.9 before being specified further, because "ask the
user's shell" is easy to say and the question is whether it actually yields usable data. It
does. `git commit -` returned the whole flag list, `--all` through `--untracked-files`, out of
the user's own compsys with nothing guessed and `git --help` never executed. (The spike counted
114 rows; the same query counts 56 values at width 1 and 38 rows at width 110 on the current
machine. See the note on counts at the end of this section.)

The recipe below was re-established against a real interactive zsh 5.9 on a real pty, because
two of its bullets were wrong in a way that produced an empty listing and looked like the
technique failing. The parts that are not obvious:

- **`zsh/zpty`, not a plain subshell.** Completion functions only exist inside a widget
  context, so there has to be an interactive zsh on a pty to send keystrokes to.
- **`zsh -f -i`.** `-f` skips the user's rc files. Their prompt, plugins and aliases must not
  affect this, and more importantly their startup code should not be run to answer a
  keystroke. The cost is that `compinit` has to be loaded explicitly, which is the next point.
- **`compinit -u -D`.** Without `-u` it prompts about insecure directories and hangs; without
  `-D` it rebuilds the dump.
- **`LISTMAX` large, and nothing else.** Without it zsh replies
  `do you wish to see all 141 possibilities (560 lines)?` and lists nothing, which reads
  exactly like the technique failing. **Do not also set `list-prompt ''`.** An earlier
  version of this recipe did, and setting that style is what *enables* zsh's scrolling
  pager: with it set, a 24-row pty stops after 23 of git's 141 subcommands and ends
  `At Top: Hit TAB for more, or the character to insert`, while without it the same shell
  lists all 141. The two are not a pair.
- **Take a real width, not `COLUMNS=1`.** One candidate per line is not worth what it costs.
  At width 1, `git commit -` gives 56 bare values and no descriptions at all; worse, any
  group that *does* carry descriptions has its values truncated to fit, so `git ` comes back
  as 141 rows cut to three characters — `add am app arc arc … mer mer mer mer`, 87 distinct
  out of 141. That destroys this section's own exit criterion. At width 110 the same two
  queries give 38 rows of `--all  -a  -- stage all modified and deleted paths` and every
  subcommand with its description, at the price of real column packing — `git checkout `
  put twelve entries, `HEAD` and eleven branches, on one row — which the parser has to unpack.
- **The child's cwd decides the answer.** `zsh -f -i` inherits the caller's directory, and
  `git checkout ` outside a repository offers nothing at all: echo, marker, no candidates,
  which reads exactly like a shell that cannot be driven. The driver is told which directory
  to ask about; it does not inherit one.
- **The output needs decoding, not just reading.** At `COLUMNS=1` zsh writes each character
  followed by a space and a backspace, so `--all` arrives as
  `-·-·a·l·l·`. Stripping every space-backspace pair recovers the text, then CSI
  sequences come off separately. `terminal-core` is **not** an alternative here: it is an
  OSC/CSI scanner that deliberately does not interpret the screen, so it has no screen lines
  to read. Rendering the listing properly would mean writing a vt100 grid, and the prompt
  redraw is the reason one might want to — it moves the cursor up with `ESC[38A` and rewrites
  the input line, so stripping CSI rather than applying it glues the redrawn prompt onto the
  last candidate.

**Synchronisation** is what makes this its own piece of work rather than an afternoon, and it
has one non-obvious answer: **the listing is terminated by a second keystroke, not by a second
`print`.** ZLE flushes its completion display when a widget returns, so a widget that completes
and then prints its own marker emits that marker *before* the candidates — the stream reads
`<echo of the line><MARKER>` then the listing, and a reader that stops at the marker gets the
echo and nothing else. Bind one key to a widget that only runs `zle expand-or-complete` and a
second key to a widget that only runs `print -n <END>`, then send the line and both keys: ZLE
reads the second key after the flush, so `END` is last. Beyond that, a real implementation
needs a timeout of at least half a second (measured keystroke to listing, `git commit -`
180–430 ms and `git checkout ` 366–510 ms, the latter because compsys shells out to git), a
cache keyed on the command prefix, and separate paths for bash and fish. An unknown shell falls
back to path and history completion, which already work, so the failure mode is degradation
rather than breakage.

The counts above are from zsh 5.9 and git 2.50.1 on macOS and are not stable across machines —
compsys groups aliases onto one row, so rows and flags are different numbers. Do not assert on
a count.

### 3.3 Blocks and shell integration across SSH and subshells
`P1. Built, and proven against a real sshd — a foreign host and a container still are not.`
**What is met:** all three parts of *Approach* exist — `crates/shell-integration/src/remote.rs`
and its `remote_install.rs` tests, driven against real zsh, fish and nushell prompts and a real
filesystem (`ba1198f`) — and the join between them is now automated:
`crates/tervin-app/tests/blocks_over_ssh.rs` stands up a throwaway `sshd` on a loopback port,
installs the hook with the real script, and closes Blocks over the connection carrying the far
side's own exit code and the host its hook reported. **What is not:** the far side of that test
is this machine wearing a different port. No test has reached a genuinely foreign host or
started a container, and `docs/MANUAL-TEST.md` §2 is where those boxes sit unticked.

Today a Block needs Tervin's hook, which lives on the local machine. Warp survives an
SSH hop, `nvm`, a venv, `docker exec` and `kubectl exec`. This is the difference between
Blocks being a feature and being a *property of the terminal*.

*Approach:* Tervin already injects integration per pane without touching rc files. Extend that
to (a) offer to install the hook on a remote host on first connect, with the diff shown and
consent required, and (b) detect subshell entry from OSC 7 and re-emit integration where the
new shell allows it. Where neither is possible, the pane says Blocks are unavailable and why,
which is the existing pattern.

**What was built.** All three parts exist, and the remote install is consented and fenced
rather than invisible: a pane whose prompt has gone quiet inside `ssh` or `docker exec` shows
the entire install script before a byte is sent — including a pane that *is* an SSH session,
which has no local shell to bracket anything and so states where its prompt went from the
command it was launched with. **Install** types one line — the script
base64-encoded into `printf … | base64 -d | sh` — into the prompt the user is already sitting
at. No second connection is opened, nothing is cached, and no passphrase is asked for beyond
the one their own `ssh` already asked. On the far side it writes Tervin's own hook into a
directory Tervin owns and one fenced region into the startup file, after copying it; the
uninstall is *shown* with a Copy button rather than run, because Tervin opens no connection of
its own. The answer is remembered per destination, with **Never for this host** and a Forget
beside it. A Block records the host OSC 7 named, and History grows a control to filter by it —
only once there are two hosts to choose between, since one machine has nothing to choose.
`ui/src/app.remote-install.dom.test.tsx` drives the offer, the three answers and the memory;
`crates/shell-integration/tests/remote_install.rs` runs the script against a real filesystem
and types the line at real zsh, fish and nushell prompts; the host vocabulary, the filter and
the threshold are driven over a real SQLite store and a real DOM. **The join is now run too**:
`crates/tervin-app/tests/blocks_over_ssh.rs` opens a real SSH connection to a throwaway `sshd`
and Blocks close over it with the far side's exit code and reported host — though the name in
those Blocks is one the test seeds, because a loopback far side's true hostname is this
machine's own and the scanner rightly folds that into "local". *That a genuinely foreign
host's real name lands in a real Block*, and anything in a container, is still only the
end-to-end box in `docs/MANUAL-TEST.md` §2, unticked.

**Two assumptions in *Approach* turned out to be wrong, and the code says so.** Subshell
entry is not detectable from OSC 7 — entering SSH or a container emits no OSC 7 and no OSC
133 — so the boundary is read from the submitted command line the hook already reports;
ARCHITECTURE.md, "A pane's integration state is read from the command line", is why that is
a decision rather than a convenience. And `nvm use` and a venv `activate` need no re-emission
at all: they change the shell that is already running, so the hook that is loaded stays
loaded. What loses the hook is a *second shell process*, and which ones lose it is measured
against the real binaries rather than reasoned about — `Shell::hook_reaches_a_nested_shell`
records the answers, including a nested `sh` that keeps reporting where a nested `bash` does
not.

**Terminfo carriage was considered and not built.** kitty's kitten copies terminfo because
kitty advertises `TERM=xterm-kitty`, an entry a remote host has no reason to have. Tervin
advertises `xterm-256color` (`terminal-core/src/pty.rs`, read back out of a real child by
`tervin_identifies_itself_to_the_child`), which is in every terminfo database that ships. There
is no annoyance here to fix quietly, and building it would put a second file on someone's
machine under a consent given for something else.

### 3.4 tmux control mode
`P2. Partly built.` Stage one shipped. `crates/session-manager/src/tmux_control.rs`
speaks the control-mode protocol — `%begin`/`%end`/`%error` envelopes, octal-escaped
`%output` decoded at byte level, the window notifications, `send-keys -H` so input
survives tmux's own parser — over pipes to the user's own tmux binary, exercised against
a real tmux 3.7c on a private socket in `crates/session-manager/tests/tmux_control.rs`.
`crates/tervin-app/src/tmux_cc.rs` maps it onto the workspace: a tmux window becomes a
tab, a pane becomes a split (structure honoured, exact geometry left to tmux), each pane
is minted a Tervin pane id and written to through the ordinary `pty_write` door — proven
in `crates/tervin-app/tests/tmux_control_mode.rs` — and "Attach as tabs" sits on the
Connections row beside the capability note that states all of this verbatim.

What stage one deliberately does not do, stated in the note the UI shows: creating or
moving tmux windows from Tervin, Block capture in control-mode panes, exact split
geometry, zellij, and flow control beyond pipe backpressure (iTerm2 needed tmux 3.2's
pause mode for that; a stage that streams several busy panes for hours should take it up).
On `%exit` or EOF the panes state that control mode ended and nothing more — the session
keeps running under tmux, so no exit is claimed; that is the `pane://supervisor-lost`
honesty pattern applied to a stream.

*Why it was worth it:* it makes Tervin a real client for the multiplexer people already
run, rather than asking them to abandon it.

### 3.5 Triggers
`P2. Built, with one action refused.` **What is met:** regex over output firing an action,
gated behind Tervin Rules where it runs a command — `crates/block-engine/src/trigger.rs`,
authored in Settings › Triggers and committable as `.tervin/triggers.toml` (`c56416f`),
with the measured cost across zero, ten and fifty triggers in `docs/PERFORMANCE.md`.
**What is not:** `highlight` is accepted, stored and performed nowhere, marked
*(not performed)* wherever it is shown, for the anchor reason below.

Regex over output firing an action: highlight, notify, capture to a Block, run a
command, or **hand to an agent**. iTerm2 has had this for years and it is Tervin's missing
extension point.

*The Tervin-specific version:* a trigger whose action is "start a Thread with this output
attached" turns a build failure into an agent task without a human noticing it first. Gate it
behind Tervin Rules like anything else that runs, and never let a trigger execute a command
without either a rule or a confirmation.

**Built**, and this is no longer the section describing an absence. `block-engine`'s
`trigger.rs` compiles a set into one `RegexSet` and evaluates it per line inside the Block
builder — `ARCHITECTURE.md` says why it is there and not in `terminal-core`'s scanner — and
`PERFORMANCE.md` carries the measured cost across zero, ten and fifty triggers along with
every cap and the reasoning for its number. Triggers are authored in **Settings → Triggers**
and stored globally; a project can also commit `.tervin/triggers.toml`, which compiles and
matches on open like any other but whose `run` and `start_thread` actions stay off until the
directory is consented to under §4.4's rules.

Four of the five actions do something. *Notify* puts a line in the notice rail naming the
trigger and showing what it matched, for a trigger that asked and no other — a trigger that
goes on matching keeps that one line and counts on it rather than adding a row per matched
line, because the rail takes its height from the pane and `cc -Wall` over three thousand
warnings is not a list anybody can read. *Capture* writes the matched line onto the Block as
an annotation, worded so the trigger's own name typed into History finds the run. *Run* waits
for the command the match happened in to reach its prompt — a match arrives during a command
by construction, and Tervin does not type into a tty something else owns — and then goes to
Tervin Rules as an unattended actor with `enforceable: true`, with the audit recording who
asked before anything is decided. *Start a Thread* requires a per-trigger opt-in to attach
the output, and without that opt-in nothing is started at all rather than a smaller thing
wearing the same name.

**The live-pane highlight is refused rather than pending**, and the reason is the anchor
argument §3.6 makes below for a note on scrollback. Decorating the matched region *in the
pane* needs a durable reference to a row of it, and there is none: xterm owns the buffer,
reflow re-wraps it on every resize, and the pane id it is keyed by is minted per process.
A trigger adds a second reason on top — a match arrives as an event, and an event cannot be
ordered against the bytes that produced it, so by the time anything could paint the pane has
moved. What is drawn instead is the mark on the *Block*, which is written once when the
command ends and never rewritten. `highlight` therefore stays a value the formats accept and
nothing performs, listed as `(not performed)` wherever it appears rather than being quietly
dropped from a trigger somebody wrote.

### 3.6 Smaller parity items
`P3. Built, and three of its items are refusals rather than gaps.` **What is met:** the
keybinding hint bar (zellij), off until asked for and drawn from the keymap in force
(`ui/src/lib/keymap.ts`, `dde8346`); a note on a Block and on a range of its output,
vi-mode scrollback (`ui/src/lib/scrollback.ts`), broadcast input and paste history
(`ui/src/lib/pasteboard.ts`), all in `bc0f782`; inactive-pane dimming (`030a3ac`). **What is refused,
each with its reasoning below:** a note on scrollback no Block owns, multi-cursor in the
composer, and window opacity with background blur.

A keybinding hint bar (zellij) is the first of them, and it is built: `keyHints` in
Settings › Appearance, `KeyHintBar` in `ui/src/App.tsx`, reading the same keymap the
reference sheet does so a chord cannot be advertised in one and absent from the other.

**A note on a Block is built.** Open a Block in History and there is one line to write on
it; it is stored on the Block and indexed into FTS5 beside the command and the output, so a
word that was never printed finds the run later. Clearing it stores `NULL` rather than an
empty string — an empty annotation would be indexed and carried by every search for the
life of the Block.

**A note on a region of a Block's output is built too.** An expanded Block numbers its
output; clicking a line number and shift-clicking a second selects a range, and the note
written on it is stored as `block_annotations(block_id, first_line, last_line, text)` with
`ON DELETE CASCADE`. The marked lines carry a 2px hairline and the note is drawn under the
last of them.

The anchor is the whole of why that works, and the whole of why the next paragraph refuses
its counterpart. A Block's output is written once when the command ends and never rewritten,
so line 12 is the same text tomorrow. Two limits come with it and are said where they
matter rather than only here: the gutter is drawn for outputs up to 2000 lines, and past
that the output says so.

The text is searchable, in an FTS5 index of its own — `annotations_fts(annotation_id,
block_id, text)` — which History's text filter matches alongside `blocks_fts`. A separate
table because SQLite refuses `ALTER TABLE ... ADD COLUMN` on a virtual table, so widening
`blocks_fts` would mean dropping it and rebuilding every row from `blocks` on the first
launch after an upgrade. It is rebuilt outright on open, which is what backfills notes
written before the index existed; hand-written notes are tens of rows, so the cost is not
worth a scheme for finding the missing ones.

**A note on scrollback that no Block owns is deliberately not built**, and this is a
refusal rather than an item still to do. There is no anchor for it. A pane's scrollback
lives inside its xterm instance and is saved as one serialised blob, keyed by the pane id
the pane had when it was written — pane ids are minted per process, so a restore has to map
that key onto a pane with a new id before it can put anything back. And reflow re-wraps
every row the moment the window changes width. A line number against any of that points at
different text after the next restore and says nothing about having moved. The cheap
version — store the row index anyway — is exactly the version that would be wrong silently,
which is the one thing the honesty rule will not trade for coverage. If a pane ever gains a
durable anchor (a mark tied to the bytes rather than to a row), this becomes buildable on
the same table; nothing in the Block-scoped half prejudges that anchor's shape.

**Vi-mode scrollback is built** (Alacritty). ⇧⌘Space, and `hjkl 0 ^ $ w b gg G v V y / n N`
inside it. Two things about its shape are worth writing down, because both were decisions
rather than defaults.

The keys are **not** in the keybindings table, and that is a deviation from what this
document originally asked for — a new `scrollback` scope in the keymap. The keymap declines
that arrangement in four separate places: `reservedByTerminal` refuses a chord with no
modifier in every scope by design, every binding needs a row in `ACTION_STATUS`, the
keybindings test presses every binding in its own context, and resolution falls back to the
global bindings from any context — so `h` bound in a scrollback scope would resolve outside
the mode. Fourteen rebindable bare-key rows would fight all four. The arrangement already in
the tree is the composer's vim mode: `ui/src/lib/editing.ts` owns the keys and only the mode
*boundary* is a binding. Vi-mode scrollback is that, one pane over — one chord in the table,
and `ui/src/lib/scrollback.ts` answering the rest before the keymap is consulted.

**Every unmodified key is the mode's, including the ones it does nothing with.** That is the
safety property rather than an oversight: a mode you have forgotten you are in must not let a
stray `r`, `m` and Return reach a prompt. Anything carrying Command, Control or Option is not
claimed at all, so the workspace's own chords — including the way out — keep working from
inside it, and the mode ends by itself the moment the pane stops holding the keyboard.
`ARCHITECTURE.md:225-228` is the invariant underneath, and the assertion that pins it is that
a bare `j` reaches the shell as the byte `j` once Escape has been pressed.

**Broadcast input is built** (kitty, zellij; Warp calls it synchronised inputs). ⌥⌘B, or
the palette. What is worth writing down is the shape it was given rather than the fact of
it, because two obvious choices were declined.

Membership is every pane in the tab, fixed at the moment it is switched on, and it only
ever shrinks: a pane that closes leaves the set, and a pane opened afterwards does not
join. A set that grew on its own would enrol the shell you just split off to watch a log,
and it would do it silently. Switching the mode off and on again is the only way in, and
that is the point — the set is what somebody confirmed.

**Not a subset of a tab, and not two tabs at once.** kitty offers both. Here the mark in
each member pane is the entire safety mechanism: nothing gates this, because Tervin Rules
classify a command a *shell* reports and a keystroke is not a command yet. One tab is the
largest set every member of which is guaranteed to be on screen wearing a mark, and a
broadcast writing into a pane the user cannot see is the failure this feature is one
mistake away from at all times.

**What fans out is what the user typed, and nothing else.** `onData` is not a keystroke
channel — xterm fires it for the answers the *terminal* writes back on a program's behalf
(cursor position, device attributes, DECRQM, focus reports) and for mouse reports. A
broadcast that carried those let `printf '\e[6n'` in one member put `^[[24;1R` at every
other member's prompt with nobody having touched a key, and sent a click at one pane's
cell coordinates to panes showing something else. The fan-out is gated on
`CoreService.onUserInput`, which is the flag xterm already keeps, minus anything emitted
inside a mouse gesture.

**A paste is carried to each pane separately, and confirmed against all of them.** The
bracketed-paste question is a fact about the program *receiving* the text, so the bytes
xterm framed for the pane with focus are the wrong bytes for a member that never asked —
`[200~` at a `dash` prompt in one direction, bare newlines a shell runs line by line in the
other. Each member is pasted into through its own terminal, and `pasteNeedsConfirmation` is
asked about the worst shell in the set rather than the focused one: two lines pasted from
`zsh` into a tab containing `docker exec … sh` raises the confirmation, because that is
where the lines would run.

**Paste history is built** (iTerm2), on ⇧⌘H — iTerm2's own chord for it — or from the
palette. It is narrower than iTerm2's and the name is the part that had to be got right.

macOS keeps no clipboard history for an application to read. The pasteboard holds one
item, and every clipboard manager on the platform has its list because it polls
`changeCount` in the background and keeps a copy of whatever it finds, including what you
copied out of a password manager. Tervin does not do that and will not, so this holds
exactly what crossed Tervin: a paste into a pane, a copy out of one — the selection, a
vi-mode yank, the context menu, a commit reference, a Block's command or output, a prompt —
and the clipboard write a program asked for through OSC 52 and was granted. The setting,
the palette row and the picker's own empty state all say "what you copy or paste inside
Tervin", because "paste history" left unqualified is a capability claimed by a title. That
sentence is a rule and `store.ts`'s `noteClipboardText` is where it is kept: an enumeration
of sites is what went out of date last time, when four recorded and six others did not.

**Recall pastes rather than writes.** An entry is arbitrary text somebody copied and
several lines is the ordinary case, so Enter goes through the pane's own paste — framed by
whatever that pane's program asked for, and put behind the same confirmation ⌘V would raise
when there is no framing to be had. Bytes handed straight to the PTY, which is what this
did first, made the picker's own "Enter fills the pane; it does not run" false for exactly
the entries most worth recalling. One trailing newline is dropped on recall, and only that
one: it is what a paste meant to run ends with, and `summarise` already counts it as no
line at all, so the row and the recall describe the same entry.

**In memory, capped at 25, and gone at quit.** `ui/src/lib/pasteboard.ts` imports nothing
at all, which is what makes that checkable rather than asserted — a module with no imports
cannot reach the IPC boundary, so there is no write to SQLite to get wrong and no delete
path to forget. The cap is small on purpose in both directions: a picker longer than a
screen stops being a picker, and every entry past the ones anybody reaches for is a copy of
a credential kept for nothing. Switching the setting off empties it on the spot rather than
at the next launch, and the picker carries a Clear of its own for the minute after you
paste a password into `ssh`.

Enter fills the pane and does not run, which is the rule the directory, history and
saved-command pickers already state in their own footers and the one this list needs most:
an entry is arbitrary text somebody copied, and the moment of recall is exactly when it is
worth reading first.

**Not multi-cursor in the composer.** Warp has it and this listed it as a gap for a while,
which was a misreading of what it would cost. The composer is a `<textarea>`
(`ui/src/components/ThreadPanel.tsx`), and a textarea has exactly one selection:
`selectionStart` and `selectionEnd` are two numbers, and no pair of numbers is two carets.
So a second visible caret is not a feature added to the composer, it is a different
composer — a `contenteditable` or an editor painted by hand — and the bill is IME
composition, dead keys, spellcheck, the platform's own undo, VoiceOver, and the `@path`
completion that reads `selectionStart` on every keystroke. `ui/src/lib/editing.ts` names
IME and dead keys as the things it will not break, and it is not worth breaking them for a
prompt box.

The cheap version is the trap, the same shape as the opacity one below: a textarea can edit
several ranges at once while drawing a caret at only one of them. That is an invisible modal
state, which the composer already refuses elsewhere — vim's NORMAL gets a visible chip
precisely because a mode you cannot see is worse than a mode you do not have. Editing four
lines at once is what the editor one pane away is for, and Tervin's job is to make that pane
easy to reach rather than to become it.

**Not window opacity, and not background blur.** Warp has both under Appearance, and they
are the two settings Tervin declines rather than defers. They arrive through one door.
`tauri-utils` 2.9.3 documents `windowEffects` as requiring a transparent window
(`config.rs:2097`), documents `transparent` on macOS as requiring the
`macos-private-api` feature, and warns in the same paragraph that using private APIs on
macOS prevents the application being accepted to the App Store (`config.rs:2020-2023`).
It is a compile-time gate, not a runtime one: in tauri 2.11.5
`WindowBuilder::transparent` carries
`#[cfg(any(not(target_os = "macos"), feature = "macos-private-api"))]`
(`window/mod.rs:909`), and there is no setter to turn transparency on later. So the flag
is build-wide:
every binary would carry a private API for a setting that ships off, an API Apple does not
document and can change in any release. What it buys is a frosted surface behind the
webview, which `DESIGN.md` rejects by name.

The version that needs no flag is the one to watch for, because it is easy and it is a lie:
fading the terminal surface inside an opaque window reads as opacity in a screenshot while
showing Tervin's own background rather than the desktop behind the window. That is a
capability claimed rather than held, so it is not shipped as a stand-in and the Appearance
section says so under the dimming control, where a Warp user goes looking for the slider.

Inactive-pane dimming, the third of the three, is built. It is the one that earns its place
at four panes, and it is a statement about Tervin's own panes that asks the window server
for nothing.

### 3.7 Renderer honesty
`P2. Built, and one competitor measured of the four it names.` **What is met:**
`docs/PERFORMANCE.md` carries the comparison with its method, its machine and the losses
named — memory is twice Terminal.app's across four processes against one, and it is in
bold there — generated by `scripts/renderer-comparison.sh` with Tervin's half driven by
`tests/e2e/renderer-comparison.e2e.ts`. The damage cap is the shipped state: WebGL with a
recorded fallback, a stated scrollback ceiling, and no per-frame work in React. **What is
not:** Ghostty, kitty and Alacritty are installed on the measuring machine and cannot be
driven on it — each has a row saying so with its version — so the section publishes one
competitor and names the three it owes.

xterm.js in a WebView will not match Ghostty on latency or memory. Do not pretend
otherwise. Two concrete actions: publish a measured comparison in `PERFORMANCE.md` including
the cases where Tervin loses, and cap the damage: the WebGL renderer, a scrollback ceiling
that is honest about its cost, and no per-frame work in React.

**Not planned:** a native renderer rewrite. It would consume every remaining unit of effort
for a benefit most users of an agent-native terminal will not notice. Revisit only if
measurement shows Tervin is unusable on large output, which it currently is not.

**Also not planned:** kitty keyboard and graphics protocols. xterm.js implements neither, so
claiming them is impossible without replacing the renderer. Say so in the docs rather than
leaving people to discover it.

### 3.8 Detach and reattach: processes that survive
`P1. Partly built: stages 1 and 2 observed, stage 3 declined.` **What is met:** a supervisor
process owns the PTYs and outlives the window, and a pane it still holds comes back running
— `crates/terminal-core/src/daemon/` and `crates/tervin-app/src/daemon.rs` (`b9bf2be`),
observed by `tests/e2e/reattach.e2e.ts` and `persistence.e2e.ts`. **What is not:** the
seven-day cap is built and no run has reached it, and attaching from a second window or
machine is declined rather than pending. This was the largest gap in this document.

tmux's entire value is that a build survives a closed laptop. Tervin's session restore
replayed layout and scrollback and said honestly that the processes were gone — and honesty
is not the same as capability, which is what this section was written to say.

*Approach, and what it turned into:* a supervisor process that owns the PTYs and outlives the
window, with the app as a client over a Unix socket, in `crates/terminal-core/src/daemon/`
and `crates/tervin-app/src/daemon.rs`. One thing was built differently from the sentence
above: the registry did not *move*. `AppState::terminals` is an enum over the in-process
registry and the daemon client with the same four calls, so a window that finds no daemon
runs the code it always ran rather than a degraded imitation of the daemon path.
`ARCHITECTURE.md` has the design and the constraints that survived it.

*Staging, and where each stage now stands:*
- **(1) The daemon owns the PTYs and the app reattaches after a crash or a reload. Built and
  observed.** `tests/e2e/reattach.e2e.ts` starts a real daemon, opens a pane, kills the
  window with `SIGKILL` during a running `sleep`, relaunches, and asserts the child is the
  same process id, that the daemon holds no *more* panes than before — a reattach rather
  than a second pane beside the first — and that the pane says the session above it is
  running. Underneath it, `daemon_reattach.rs` holds the replay's claims and
  `supervisor_choice.rs` holds the window's.
- **(2) The daemon survives a clean exit and panes come back live. Built and observed, with
  one gap named.** `persistence.e2e.ts` quits a window with a build running in one pane and
  a shell already ended in another, relaunches, and asserts the build is still running under
  the reattached line while the other pane carries the old one — a mixed restore, told apart,
  in one run. What the harness performs is a `SIGTERM` rather than ⌘Q from the menu;
  `MANUAL-TEST.md` §10d is the box that covers the menu. The lifetime policy this stage needs
  is built, and two thirds of it are driven against a real daemon process in
  `daemon_lifecycle.rs`: a configurable idle timeout that only ever collects a daemon holding
  nothing, and an explicit `tervin daemon stop` that prints what it is about to end *before*
  it signals. The third piece is the seven-day cap that stops a forgotten daemon being
  immortal, and it is **built but not observed** — seven days is not a length a test waits
  for. What is asserted is the rule rather than the daemon: `ending_now` in `daemon.rs` is the
  supervision loop's decision lifted out of the loop, and
  `a_daemon_nobody_has_attached_to_for_a_week_stops_however_busy_its_panes_are` reads it at
  both ticks either side of the bound and at the point where it meets the idle timeout.
  Nothing has watched a real daemon reach it.
- **(3) Attach from a second window or machine. Declined, and this is the decision rather
  than a gap left open.** The transport half is real and is now asserted as such:
  `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither` in
  `crates/terminal-core/tests/daemon_server.rs` holds two connections on one live pane at the
  same moment — every other multi-client test in this tree drops the first connection and
  waits for the daemon to notice before the second attaches — and shows that both are sent
  the same bytes and that either may type into the pane.

  That test is also the reason the fan-out is not most of the work. The daemon prefers neither
  connection, so nothing decides which window assembles the Blocks. What follows from that is
  read out of the code rather than observed, and is written here as a deduction because nobody
  has run two Tervin processes against one daemon and counted the rows: each process holds its
  own `BlockBuilder` per pane and its own connection to one SQLite, so both would record the
  same command. Inside a single process it goes wrong the other way round — `AppState::panes`
  is keyed on the pane id alone, so a second attach replaces the first window's builder and
  output channel and the first window goes blank. Neither of those is a design. Both are what
  falls out of a model with one window in it, and deciding who assembles is what stage 3 has
  to settle before any of it is drawn.

  What else it needs, read out of the tree rather than estimated: **window-scoped events**,
  because all twenty-two `emit` calls in `tervin-app` broadcast to every webview and nothing
  uses `emit_to`; **a session snapshot per window**, because both windows would write the one
  `SESSION_ID` workspace row; **per-window scrollback retention**, because
  `Store::retain_scrollback` deletes every saved pane not in the caller's list, so the second
  window's save would delete the first window's output; **more than one sink per pane** in
  `DaemonClient`, whose `sinks` map holds exactly one and replaces it on the second attach;
  and **a second window to open at all** — `crates/tervin-app/tauri.conf.json` declares one,
  labelled `main`. The e2e harness drives one binary per session, so a second window built
  today would have nothing able to assert it. A second *machine* needs more still: this socket
  never leaves this machine, and nothing here would make it safe to.

  §6 put this in "later, or never" territory by implication, `docs/v1/specs/09-daemon.md`
  names stopping at stage 2 as an acceptable outcome, and that is the outcome. Stage 2 is
  where the user-facing value is, and it is built.

*Honest note, weakened exactly as far as the evidence goes:* "session restore" still says
plainly that processes are not revived — for every pane that was not observed being handed
back. The other sentence exists only where a supervisor answered for that pane, each pane
decides on its own evidence, and Tervin never starts a daemon on your behalf, so a machine
where nobody ran `tervin daemon start` reads exactly as it did before any of this was built.

### 3.9 Floating panes
`P3. Not built.` Nothing in `ui/src/lib/panes.ts` has a node outside the tree, and no
surface offers one.

A pane that overlays the tiled layout, persists across tab switches, and can be moved
and resized. zellij has this natively and it is genuinely useful for a scratch shell or a log
tail. The pane tree does not need to change: a floating pane is a sibling of the root, not a
node in it.

### 3.10 Layout files as artefacts
`P3. Partly built: a committed zellij layout opens as panes, and Tervin's own
arrangements still do not travel.` A `layout.kdl` imports (spec 35.3) — Connections →
Launch configurations → Import a zellij layout — read by
`crates/session-manager/src/zellij_layout.rs` and opened by `openZellijLayout` in
`ui/src/lib/store.ts`, with the shape, the fractions and the refusal held by
`ui/src/components/connections.zellijlayout.dom.test.tsx` and the mapping proved against
zellij's own documented layouts, and against one a running 0.44.3 dumped, in
`crates/session-manager/tests/zellij.rs`.

Session restore is automatic and invisible. zellij's `layout.kdl` is a *file you commit*,
so a repository can describe the workspace for working on it: three panes, the right
directories, the dev server already running. What Tervin takes from one is geometry
rather than emulation — its tabs and splits open as Tervin's own local panes, in the
directories the layout names, with a command the layout carries typed at that pane's
prompt and never submitted — and it needs no zellij installed at all, because nothing
runs. What the file asks for that Tervin has nowhere to put comes back as a sentence per
thing rather than as a pane that quietly did not appear, and a layout declaring node
types of its own is refused by name with the route that does work named in the refusal.

Every other direction is still absent. Tervin's own `.tervin/layouts/*.json` is read as
far as its identifying header and drawn in the panel §4.4 describes, and nothing opens
it: Connections → Launch configurations reads Tervin's own store, and there is no export
in either direction — the row says so where it is drawn. Tervin writes no `layout.kdl`
back, and reads nothing from a `.tervin/layout.toml` on open. That last one still wants
consent before anything runs.

### 3.11 Keybinding depth
`P2. Partly built: four of the review's five items are, and the fifth is half an
inversion, half a refusal with its trigger written down.` The review measured this gap
hands-on against Ghostty 1.3.1 through the bundle path — 85 bindable actions, 93 default
keybinds — and named five things Tervin's then 52 nullary, single-chord action ids could
not express: parameterized actions, key sequences and per-binding fall-through (built,
`ui/src/lib/keymap.ts`), bind-to-bytes (built, the same table's `terminal.sendText`,
asserted byte-for-byte at the write boundary in `ui/src/app.sendtext.dom.test.tsx`), and
keyboard selection, whose modal half already existed in `ui/src/lib/scrollback.ts` and
turns out to be ahead of Ghostty's on the one axis the claim was about.

**Parameterized actions, two-chord sequences and per-binding fall-through are built**
(spec 31.3). A binding's `keys` may be a two-chord sequence (`⌘Y ⌘P`), with the pending
first chord shown on the status rail and a second key that completes nothing reaching the
program — the load-bearing invariant, kept on both halves. An action may carry an argument
(`tab.goto` with a position, Ghostty's `goto_tab:N`), authored in Settings → Keyboard's
composer with the argument refused in words when it cannot be one. Fall-through is
Ghostty's `performable:` prefix with an honesty constraint Ghostty does not impose: the
flag is offered only for the actions in `PERFORMABLE_ACTIONS`, the ones whose dispatch can
actually answer "did anything happen" at the moment of the keystroke, so it is never a
control that changes nothing. Two is the sequence ceiling where Ghostty chains further;
nobody has asked for a third chord, and the ceiling is a documented constant rather than a
shape change.

**Bind-to-bytes is built** (spec 31.6): `terminal.sendText`, Ghostty's `text:`, which
Ghostty's own defaults use (its ⌘→ is `text:\x05`). The argument is written with an
*enumerated* escape set — `\\`, `\r`, `\n`, `\t`, `\xHH` up to 7F, `\uXXXX` — and
everything outside the list is refused in a sentence at composition time and again at
dispatch. Ghostty's docs for `text:` say "this is currently not validated" and that a bad
escape surfaces only in logs; the enumeration exists to rule that outcome out, a binding
that sends almost what its row says. Two more properties are deliberate. The bytes cross
the same single write door every picker uses (`writeToPane`), and **no carriage return is
ever appended**: `steprunner.ts` remains the only code in `ui/src` that appends one, so a
send-text binding that submits is one whose author wrote the `\r` themselves — consent
given in the binding. And every accepted byte has a visible spelling in the row's label:
a literal control character or an edge space is refused toward its escaped form, because
what the row shows is the whole of what fires. `csi:` and `esc:` are not separate actions;
both are spellable inside the one escape set (`\x1b[` is CSI).

**Keyboard selection inverts on inspection, and the half that remains is refused with its
trigger written down.** The review's phrase was "keyboard selection actions", from
Ghostty's `adjust_selection`. Read hands-on, Ghostty's own documentation for that action
carries a warning: it *cannot create a selection* and "does nothing when there currently
isn't one" — every keyboard selection in Ghostty begins with the mouse. Tervin's vi-mode
scrollback (§3.6, `ui/src/lib/scrollback.ts`, pinned by
`terminal-scrollback-vi.dom.test.tsx`) starts, extends and yanks a selection without the
mouse at all: `v` and `V` for character- and line-wise selection, word motions, `/` search
over the buffer. So on "select from the keyboard", the direction of the gap is the reverse
of what the one-line claim implied. What Ghostty has that Tervin lacks is the *non-modal*
half: its default ⇧arrows extend a selection the mouse began, without entering any mode.
That is not built, for two reasons that are decisions rather than gaps. The one user path
it serves is refining a mouse-made selection without re-dragging — and the modal mode
cannot adopt a mouse selection, so the path is real but narrow: the hand that made the
selection is already on the mouse. And the cost is exactly the invariant this product
keeps: ⇧arrows are real keystrokes TUIs read, and Ghostty's defaults bind them
unprefixed, meaning default Ghostty consumes ⇧↑ even when the action does nothing —
silent consumption, the thing `performable` exists here to avoid. If a real user states
the refine-without-redrag path, the shape is already known: a parameterized, performable
catalog action reading xterm's own selection, on the same table 31.3 built. Until then
the honest sentence is: modal keyboard selection exists and is tested; non-modal
adjustment of a mouse selection does not, on purpose.

Still absent from the review's wider hands-on list, and not claimed: logical
copy/paste triggers, layout-vs-physical digit binds, scrollback/screen/selection export
as bindable actions, guard toggles (`toggle_readonly`), and machine-readable keybind
introspection. Each is a candidate for a later slice, none is refused.

---

## 4. Beyond parity: the agentic specification

This is the part Tervin should be judged on. Everything above makes it a good terminal;
this is what makes it worth choosing.

The organising principle: **Tervin is where a human and several agents work on one codebase
together, and it never lies about which of them did what.**

### 4.1 Parallel Threads, properly
`P1. Built, apart from two lines of the specification.` **What is met:** N concurrent
Threads each with its own runtime, model and permission state, per-Thread worktree
isolation with the end of life decided, the Deck as the primary surface, and an overlap
between two Threads surfaced as an overlap that nothing merges (`a1868bf`, with the busy
queue in `2011b33` and the Tasks group in `d0896d8`);
`crates/agent-runtime/tests/parallel_threads.rs` holds three Threads at a filesystem
barrier mid-turn and reads each stream back carrying its own thread id. **What is not:**
the Deck has no cost column, and no diff links the Block that produced it. **"Aggregates"
overstates Review** and the paragraph below says so where it happens.

Zed 1.0's headline feature is several agents in one window. Tervin has the Threads
model, the Deck and the capability system to do this better, because it can also say what each
agent is *allowed* to do.

*Specification, and where each line of it now stands:*
- **N concurrent Threads, each with its own runtime, model and permission state.** Built. The
  limit that turned out to be real is per Thread rather than per workspace, and it is
  declared rather than discovered: **no runtime runs two turns of one Thread at once**, and
  `Capabilities::concurrent_turns` is `Unsupported` on all four with the reason taken from
  each one's own code — ACP would reorder the conversation, `codex exec` holds nothing open
  between turns so a second would be two processes resuming one thread, and the local
  endpoint would send a history missing the reply it is answering. Claude is the one that
  does not refuse: a prompt sent mid-answer is written onto the same input stream, where it
  joins the conversation instead of running beside it. Where a runtime does refuse, the
  composer's Send is disabled *and* that runtime's sentence is on screen above it.
- **The Deck becomes the primary surface: one row per Thread with state, current action, cost,
  and whether Tervin can gate it.** Built except the cost column. A row carries the state
  group, the last event, the runtime, the Thread's branch or `shared tree`, `· observed`
  where the state is something Tervin saw rather than gated, and `provider-gated` where the
  runtime gates its own tool calls. Cost is in the status rail for the Thread being read, and
  only where that runtime reported one — a Deck column that was blank for every runtime that
  prices nothing would say less than the rail does.
- **Per-Thread worktree isolation.** Built, by default, with the end of life decided rather
  than left open: a clean worktree is removed and its branch deleted, a worktree with
  uncommitted work is kept whole and reported with git's own words for the refusal, and
  `--force` appears nowhere in the application. **End Thread** in the Thread header is what
  takes that decision, confirmed and with the outcome named — the decision was implemented
  and reachable from nothing for a while, which is the same as not having it. Sharing the
  project directory is opt-in per Thread and labelled on the Thread's own line, along with
  what stopping it will do.
- **Review aggregates diffs across Threads and attributes every change to the Thread that made
  it, with the Block that produced it linked.** Attribution is built and is **file-level, not
  region-level** — `patch.applied` and `file.changed` name a path and not a span — and every
  claim drawn on the surface says so in place. The link to the Block that produced it is not
  built. **"Aggregates" overstates what is there**: Review shows one working tree at a time
  and the tree is chosen — the project's, or the checkout a running Thread is editing — with
  the diff, the attribution and the hunk that gets staged all following that choice. Two
  Threads' diffs are not merged into one list, and the ordinary consequence of that is stated
  where it happens: a change a Thread made in its own worktree is not attributed to the same
  relative path in the project tree, because that is a different file. A worktree kept from an
  earlier session is named on the surface with its branch and path and is not readable, since
  what the git commands accept is a checkout this process still holds.
- **A conflict between two Threads' edits is surfaced as a conflict, not silently resolved.**
  Overlap is surfaced — "Also changed by Codex in thread 91b7. Tervin does not merge these."
  — and no control anywhere on the surface merges, resolves, or picks a side. What is
  surfaced is two Threads claiming one file, which is a weaker statement than two Threads
  claiming one region, and it is written that way wherever it is drawn.

**Background work is a task, not a Thread**, and the Deck's last group holds it. `TaskKind`
has exactly the two kinds that have a producer today — the project index walk and the history
retention prune — and a row draws a count only where its source reported one, with no bar,
no spinner and no total: neither producer can be asked how far through it is. **A workflow is
still not among them**, and the reason changed when §4.4 was built: workflows now run, and a
step runs in a pane, through the gate, reporting as a Block — so a task row would be a second
and weaker account of what the pane already shows, and the sequence's own progress belongs
where the surface that started it is.

**The mode that puts all of this in one window is Mission Control**, and it is the Agents
surface with no inspector beside it rather than a fourth design: the same two columns, at the
same shared list width, as Review and History. That is what stops it becoming a second
workspace, and `ui/src/app.missioncontrol.dom.test.tsx` is what holds it there.

*Why Tervin can do this better than an editor:* the terminal is where the commands actually
run, so attribution is a fact rather than an inference. The qualification the build added is
that it is a fact about a *file*, and the surfaces say which.

### 4.2 Read what the ecosystem already writes
`P1. Built, apart from injection.` **What is met:** every instruction source is listed per
runtime with the file it came from, and one a runtime will not read is drawn as ignored
rather than omitted —
`crates/agent-runtime/src/instructions.rs` (`65d825c`), drawn by
`ui/src/components/ProjectInstructions.tsx` in Settings › Agents, with the MCP servers a
session actually reported in Settings › Bridge. The criterion below names Bridge for both;
the split is deliberate and is the distinction between a file that is configured and a
server that ran. **What is not:** passing a file *into* a runtime that reads none, which is
the local model endpoints and nothing else.

Cheap interoperability that Tervin used to decline:

- **`AGENTS.md`**: read by 30+ tools, 60,000+ repositories. **Done**, with one correction to
  the assumption above: Claude Code reads `AGENTS.md` *natively*. The shipped binary contains
  "Claude Code hardcodes CLAUDE.md / AGENTS.md discovery", so passing it in would duplicate
  the instructions rather than supply them. Only runtimes that read nothing, the local model
  endpoints, are candidates for injection, and that half is still to build.
- **`CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`**: **done**, reported
  rather than merged, per runtime. Note that Claude Code's binary *mentions* `.cursorrules`
  and the Copilot file, but only inside its `/init` prompt and its migration adapter rather
  than in discovery, so those are reported as ignored. A mention is not a readership, and
  conflating the two would tell a user their Cursor rules are in force when they are not.
- **Existing MCP config** (`.mcp.json`, `.claude.json`, `.codex/`): **discovery done**,
  including that Codex spells the key `mcp_servers` rather than `mcpServers`, and that
  `~/.claude.json` nests servers under a project key so a top-level lookup finds none.
  Server *names* only: an MCP entry routinely holds an API key in `env`, and reading one to
  render a list would be gratuitous. Adoption is *offered* with the source named and a
  warning when it would replace an existing entry, never applied automatically, because
  copying a server genuinely adds tools to an ACP agent.

*Exit criteria:* the Bridge panel lists every instruction source and MCP server in force, per
runtime, with the file it came from. A file Tervin found but a runtime will not read is shown
as such, because that distinction is exactly the kind of thing that silently wastes an hour.

### 4.3 Handing work between local, cloud and web agents
`P1. Not built beyond the local half it started from.` `ContextBundle` exists and moves
work between two runtimes on this machine as prose a receiving agent can read, stating what
it left out (`crates/agent-runtime/src/handoff.rs`). None of the five items specified below
is built: no versioned inspectable format, no redaction shown before it goes, no export
target beyond another local runtime, no import from a cloud agent's PR, no round-trip
attribution. This is the largest unbuilt item in this document and the one that changes the
argument for Tervin most.

The industry lifecycle is
*ticket → cloud sandbox → autonomous edit → PR → human review*, and the handoff is the
workflow. Tervin already has `ContextBundle`, which is the right primitive and is currently
only used locally.

**The Tervin Context Bundle becomes a portable artefact.**

*Specification:*

1. **A defined, versioned, inspectable format.** JSON with a schema, containing: the task, the
   Blocks that matter with their exit codes and diagnostics, the diff so far, the files
   touched, the instruction sources in force, and an explicit list of **what was left out**.
   The existing implementation already always states omissions; keep that rule.
2. **Redaction before it leaves the machine, shown before it goes.** A bundle is the moment
   context crosses a trust boundary. The user sees exactly what is included, with anything
   matching a secret pattern excluded by default and the exclusion listed.
3. **Export targets, each honest about fidelity:**
   - Another local runtime: full fidelity, already works.
   - A cloud agent (Codex Cloud, Cursor cloud, Copilot coding agent, Devin, Jules): via its
     own API or by opening a PR with the bundle as the task description. Fidelity is partial
     and the UI says which fields survived.
   - A web chat: a formatted prompt on the clipboard. Lowest fidelity, clearly labelled.
4. **Import, which nobody does well.** A cloud agent finishes and opens a PR. Tervin should
   pull that branch into a worktree, reconstruct a Thread from the PR's commits and checks, and
   let a local agent continue with the cloud agent's work as context. **This is the missing
   half of every handoff story in 2026** and the single most differentiating item here.
5. **Round-trip attribution.** A commit made by a cloud agent from a Tervin bundle carries a
   trailer identifying the bundle. Review shows who did what across the whole chain: human,
   local agent, cloud agent.

*Why this is the right bet:* every vendor is building handoff *into their own product*. Nobody
is building the neutral carrier, because nobody else's incentive points there. A terminal is
the natural place for it, since it is the one tool that is already talking to all of them.

### 4.4 A local Warp Drive, without the cloud
`P2. Partly built: the local half built, the cloud half refused.` **What is met:** consent
before anything in `.tervin/` runs, recorded over a SHA-256 of the bytes that were shown;
workflows, notebooks and export —
`crates/block-engine/src/workspace_dir.rs`, `workflow.rs` and `notebook.rs` (`66fe9c3`).
**What is not:** `commands.toml` and `layouts/*.json` are listed with what they hold and
reach no picker, and environment profiles, MCP servers and a rules policy in `.tervin/` are
not built — a committed rules policy in particular is a bigger question than a listing.
**What is refused:** team sync and a hosted share link, both §5 rather than a "not yet".

Warp Drive's useful half is a shared, version-controlled store of workflows, environment
profiles, MCP servers and runbooks. Its other half is a proprietary cloud.

**The local half is now built** (`docs/v1/specs/06-workflows.md`). `.tervin/` is a directory
committed to the repository like any other config, so a team shares it through git, which they
already trust with everything else. Nothing is uploaded, no account exists, and the two halves
that are not built are refused rather than deferred — they are at the bottom of this entry.

*Where each line of the specification now stands:*

- **Consent before anything in it runs.** Built, and it is the line the rest depends on: the
  directory arrives with `git clone` from whoever wrote it. Opening a project puts one
  sentence on the notice rail and nothing else — no dialog, because a cloned repository must
  not be able to interrupt someone — and the panel shows every command line in full,
  unrendered, holes and all. The answer is recorded over a SHA-256 of the members' own bytes,
  so a `git pull` that rewrote a workflow reads as stale and is refused exactly like never
  having been asked. `block-engine` cannot execute or write on that path and a test fails the
  build if a route appears; the reasoning is in `ARCHITECTURE.md` under the `.tervin/` section.
- **Workflows.** Built. Warp's published YAML is read field for field, because it is a real
  corpus and `mcp.json` had already set the precedent of adopting somebody else's format;
  Tervin's own `steps:` covers the multi-step case Warp's format cannot express. Each step is
  a command that becomes a Block, each goes through Tervin Rules on the route where a denial
  genuinely denies, and a failed step stops the sequence and names which. A Warp file is described as "Warp format ·
  one command" rather than "1 step", because `command:` is one command however many lines it
  spans. That last part costs something at the prompt: a newline is a Return to both zsh and
  readline, so a step of several lines is submitted inside bracketed-paste framing to keep it
  one command and one Block — and in a pane whose program has not turned that mode on, the
  sequence is refused with nothing submitted rather than typed in a line at a time.
- **Notebooks.** Built, as ordinary markdown a person can read in their editor and a reviewer
  can read in a diff. A fence is a cell only when its info string carries `tervin`, so a
  repository full of example fences does not become a repository full of buttons. A recorded
  run is a *reference* to a Block — id, time, exit code, status, command — and never its
  output, because the file is committed and output routinely carries a token, an internal
  hostname and somebody's home directory.
- **Export to Markdown with the Blocks embedded.** Built, and it is the one place output is
  written into a document. Off by default, with Tervin's own sentence placed *in the exported
  file* saying it put the output there and that the committed notebook holds none of it,
  because the file outlives the window that made it. A run whose Block this machine does not
  have is named with no output rather than dropped.
- **Saved commands in `.tervin/commands.toml`.** Discovered and listed with its command lines;
  **not adopted**. It does not reach the saved-command picker, so a committed command is
  readable and not yet usable from ⇧⌘S. Stated here rather than left to be found.
- **Layouts.** Same shape: `.tervin/layouts/*.json` is listed by its identifying header — id,
  name, version, pane count — and is **not** offered by Connections → Launch configurations,
  which reads Tervin's own store. Rust deliberately parses no further than that header, so
  `block-engine` never acquires a second opinion about what a pane is.
- **Environment profiles, MCP servers and Tervin Rules in `.tervin/`.** Not built. MCP
  discovery reads the files the ecosystem already writes (§4.2) rather than a Tervin-shaped
  copy of them, and terminal profiles and rules policy are per-machine files today. A
  committed rules policy in particular is a permission decision arriving from a repository,
  which is a bigger question than a listing and is not answered by this work.

**What is refused, and is not a "not yet".** Both halves belong to §5 and neither is waiting
on effort. **There is no team sync**: no server holds a `.tervin/`, no account exists to own
one, and the mechanism for "everyone on this repo gets these commands" is the commit. **There
is no hosted share link** for a workflow or a notebook: export produces a file path on the
user's own disk and the surfaces never use the words share, link, publish, upload or cloud —
`components/export.dom.test.tsx` asserts that over the rendered text and over every title,
label and placeholder on both panels, because a share button that produces a file path and
calls it sharing is exactly the claim this section exists to avoid.

### 4.5 History that follows you, without a server
`P2. Not built.` Nothing exports or imports the Blocks and prompt store, and `store.rs` has
no archive path. History is per machine, as it was.

atuin's advantage over Tervin is encrypted cross-machine sync. Tervin's advantage is that
its history includes output, diagnostics and test results.

*Specification:* export and import the Blocks and prompt store as a signed, encrypted archive,
synchronised by whatever the user already uses: a private git repository, a synced folder,
`scp`. No Tervin server, because a Tervin server would need an account, and an account is the
thing that stops people trying it.

### 4.6 Local and open models as first-class, not as a fallback
`P1. Not built.` A local endpoint is still `Tier::Conversational`
(`crates/agent-runtime/src/local/mod.rs`): no tool loop, no probing, no routing. What did
change around it is the gate this section wants to put in front of it — Tervin Rules, and
parallel Threads with worktree isolation — so the work left here is the tool loop and
nothing under it.

Currently local models are `Tier::Conversational`: they answer, they cannot act. That is
accurate for a bare endpoint, and it undersells what is possible in 2026.

*Specification:*
- **Tool calling for local models that support it.** An OpenAI-compatible endpoint advertising
  tool support gets the same tool loop as a hosted model, promoting it out of Conversational.
  Where an endpoint claims tool support and then misuses it, report that rather than retrying
  silently.
- **Tervin Rules as the gate.** This is where Tervin is strongest: a local model with no
  vendor safety layer is exactly the case where a real pre-execution gate matters most, and
  Tervin's is real.
- **Honest capability probing.** Ask the endpoint what it supports, record what it actually
  did, and upgrade the capability only on evidence: the same rule the Claude Code hook gate
  already follows.
- **Model routing per task.** A local model for "what does this error mean", a frontier model
  for a refactor, chosen by policy and shown in the Thread.

*Why it matters:* a terminal that works fully offline, against models you host, with a
permission gate you control, is a genuinely different product from every cloud-billed
competitor. Nobody in this comparison offers it.

### 4.7 The agent-facing terminal
`P2. Not built.` `crates/agent-runtime/src/mcp.rs` is Tervin *reading* MCP config an agent
uses; nothing in the tree serves MCP, so no agent can ask Tervin anything.

Tervin knows things no agent can see, which commands failed, what the diagnostics were,
which files changed, what the tests said.

*Specification:* expose Tervin's own store as an **MCP server**, so any agent, in Tervin, in
an editor, or in the cloud, can ask "what failed in the last hour", "what is this project's
test command", "show me the diff so far". Read-only, project-scoped, and off by default with a
visible indicator when on. This turns Tervin from a place agents run into a source of truth
they consult.

---

## 5. What Tervin should refuse to build

Naming these matters as much as the roadmap, because each is a plausible request.

- **Team accounts, SSO, seats, a hosted backend.** Every one requires a server holding user
  data and an organisation to run it. Tervin's proposition is that it works against your own
  subscriptions with no account. `.tervin/` in git covers real team needs.
- **A proprietary agent.** The ecosystem has enough. Tervin's value is being the best host for
  the ones that exist, including ones written after it.
- **A plugin API, for its in-process half.** Code loaded into the process stands behind
  the permission gate rather than in front of it — it does not ask the Rules engine, it
  acts — and a plugin that draws its own pixels can present a watched action as a gated
  one, which the honesty rule cannot survive. Extension here is data the gate can
  evaluate (`.tervin/`, triggers) or a process on the far side of `tervin ctl`'s socket,
  attributable and audited. The sandboxed out-of-process shape is not built either;
  `docs/EXTENSIBILITY.md` is the decision, and the bar any revisit has to clear.
- **Answering `allow` on a runtime's behalf.** Already refused, and permanently.
- **Storing credentials.** Already refused: the SSH work surfaces whether a key is loaded
  rather than holding a passphrase. The same applies to API keys: reference the keychain, do
  not become one.
- **A latency number that is not a latency measurement.** Already refused.
- **Kitty keyboard and graphics protocols**, unless the renderer is replaced. Not possible, so
  not claimed.
- **Window transparency and background blur.** Both need a macOS private API through tauri,
  and the blur is glassmorphism behind a webview. Refused with the reasoning in §3.6, and
  stated in Settings rather than quietly absent.
- **Apple Developer ID signing and notarisation.** $99 a year, forever, tied to one person's
  Apple ID, to remove a one-time dialog from the two least-recommended install routes, when
  five routes have no dialog at all because macOS applies quarantine in the downloading
  application and `curl` does not set it. The money buys polish on the path users are told
  not to take. A published `SHA256SUMS.txt` that the installer *requires* rather than warns
  about covers the realistic threat, a substituted download. It does not cover a verified
  third-party identity, which is a real thing to be missing and is said plainly in
  `SECURITY.md` rather than glossed.
- **Instant replay**, probably. Blocks answer the question people actually ask.

---

## 6. Ordered plan

Of the five bands this section opened with, three have happened — *now*, *next* and
*alongside*. *Then: the differentiator* is untouched, and *later, or never* was never a
queue. So the three that happened are kept below as a record of what was ordered and what
came of it, rather than left standing as instructions: a plan that tells you to do what is
already done is worse than no plan, because it reads as current and the reader spends their
first hour finding out otherwise.

### What was ordered, and what happened

**"Now: credibility"** asked for three things. Reading `AGENTS.md` and existing MCP config
is built (§4.2). CLI completion via the shell is built and shipped, with the `--help` half
off by default (§3.2). Linux and Windows in CI is the one that did not happen and is not
being worked on: it was removed from the road to 1.0 on 2026-08-16 (§3.1).

**"Next: the two structural gaps"** are both built. Detach and reattach reached stage 2,
opt-in, with stage 3 declined and the reasoning written down (§3.8). Parallel Threads run
with worktree isolation (§4.1). These were the two that were said to change what Tervin
*is*, and they did.

**"Alongside: parity polish"** has now landed in full: Blocks over SSH (§3.3, proven
against a real loopback sshd; a foreign host and a real container still are not), triggers
(§3.5), `.tervin/` as a committed
workspace (§4.4), the §3.6 items, and — last of the band — tmux control mode (§3.4),
stage one, with its remaining scope stated in the capability note.

### What is left, in the order it is worth doing

1. **The differentiator, none of which is built.** The portable Context Bundle in both
   directions, with import from a cloud agent's PR being the part nobody else has (§4.3),
   and local models as real actors rather than answerers (§4.6). These are the two P1 items
   with nothing behind them, and §4.3 is the one that changes the argument.
2. **tmux control mode, past stage one** (§3.4): stage one is built, so what remains
   is the stated remainder — creating and moving windows from Tervin, exact split
   geometry, and tmux 3.2's pause mode for flow control.
3. **What the build finished and named as unfinished**, each one thing rather than a
   project: a Block has run over a real SSH connection to a loopback sshd, but never to a
   genuinely foreign host or into a real container (§3.3); the renderer comparison has one
   competitor of the four it names (§3.7); the
   daemon's seven-day cap has never been reached by a running daemon (§3.8); the Deck has
   no cost column and no diff links its Block (§4.1); `.tervin/commands.toml` and
   `layouts/*.json` are listed and adopted by nothing (§4.4).
4. **Later, or never.** Floating panes (§3.9), layout artefacts (§3.10), history sync
   (§4.5), the MCP server over Tervin's own store (§4.7), instant replay. Each is
   defensible; none changes the argument for using Tervin.

**Declined, and not waiting on effort:** attaching one pane from a second window or machine
(§3.8), a native renderer rewrite and the kitty protocols (§3.7), multi-cursor in the
composer, window opacity and background blur, and a note on scrollback no Block owns
(§3.6), a plugin API in its in-process form (§5, decided in `docs/EXTENSIBILITY.md`),
plus everything in §5. Each of those is a decision with its reasoning beside it, so
finding one of them attractive again means arguing with the reasoning rather than
rediscovering the idea.

---

## Sources

Researched August 2026.

- [Warp Guide 2026: Agent Mode, MCP, Open Source & Deployments, DeployHQ](https://www.deployhq.com/guides/warp)
- [Warp AI Terminal 2026: Agentic CLI Workflows Guide, Digital Applied](https://www.digitalapplied.com/blog/warp-ai-terminal-agentic-cli-workflows-guide)
- [Choosing a terminal emulator in 2026: Ghostty, iTerm2, Kitty, Alacritty, WezTerm, Luminoid](https://blog.luminoid.dev/Terminal-Emulator-Comparison-2026/)
- [Best Terminal for Mac in 2026: Ghostty, Kitty, WezTerm, Alacritty, Warp, DEV](https://dev.to/vibehackers/best-terminal-for-mac-in-2026-ghostty-kitty-wezterm-alacritty-warp-more-4pe6)
- [Modern Terminal Emulators 2026: Ghostty, WezTerm, Alacritty, Calmops](https://calmops.com/tools/modern-terminal-emulators-2026-ghostty-wezterm-alacritty/)
- [iTerm2 tmux Integration documentation](https://iterm2.com/documentation-tmux-integration.html)
- [iTerm2 Shell Integration documentation](https://iterm2.com/documentation-shell-integration.html)
- [kitty: Comprehensive keyboard handling in terminals](https://sw.kovidgoyal.net/kitty/keyboard-protocol/)
- [kitty: Shell integration](https://sw.kovidgoyal.net/kitty/shell-integration/)
- [Zellij vs tmux: Honest Comparison, Petronella](https://petronellatech.com/blog/zellij-terminal-multiplexer-guide-2026)
- [Terminal Multiplexers: tmux vs Zellij, dasroot](https://dasroot.net/posts/2026/02/terminal-multiplexers-tmux-vs-zellij-comparison/)
- [Zed, Agent Client Protocol](https://zed.dev/acp)
- [Zed: External Agents](https://zed.dev/docs/ai/external-agents)
- [Codex CLI in Zed 1.0: Parallel Agents, ACP Integration](https://codex.danielvaughan.com/2026/05/05/codex-cli-in-zed-parallel-agents-acp-integration-ide-workflows/)
- [Agent Client Protocol (ACP) Explained: ACP vs MCP, Morph](https://www.morphllm.com/agent-client-protocol)
- [AGENTS.md Spec (2026), Morph](https://www.morphllm.com/agents-md-guide)
- [Standardize project context with AGENTS.md and Agent Skills, Red Hat Developer](https://developers.redhat.com/articles/2026/07/27/standardize-project-context-agentsmd-and-agent-skills)
- [Atuin: Magical Shell History with Sync, Search, and Statistics](https://kx.cloudingenium.com/en/atuin-shell-history-sync-search-statistics-guide/)
- [fish vs zsh vs nushell in 2026, SumGuy](https://sumguy.com/fish-vs-zsh-vs-nushell-2026/)
- [Devin vs Claude Code vs Codex 2026: 8 Agents Tested, TECHSY](https://techsy.io/en/blog/background-coding-agents-compared)
- [AI Coding Agents in 2026: A Practical Roadmap, CodePick](https://codepick.dev/en/guides/ai-coding-agents-2026-roadmap/)
- [Custom agents in VS Code](https://code.visualstudio.com/docs/agent-customization/custom-agents)
