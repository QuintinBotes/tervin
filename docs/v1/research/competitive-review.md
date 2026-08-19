# Competitive review: Tervin against the ten most popular terminals

Written 2026-08-19 against the tree at f9f560a. Audience: the owner. Everything here is
sourced from `docs/v1/research/terminal-briefs.md` (each section verified against primary
sources, with a CORRECTIONS pass), from binary interrogation of Ghostty, kitty, and
Alacritty on this machine, and from Tervin's own tree and docs. Markers: **[REAL GAP]**
is something a competitor has, Tervin lacks, and no refusal covers. **[DELIBERATE
REFUSAL]** is a gap on purpose, with the refusal on record. **[PARTIAL]** is a lesser
form shipped. UNVERIFIED means exactly that and is never softened into a claim.

---

## 1. The short answer

### Ranked by threat to Tervin's reason to exist

1. **Warp** — the only product on this list competing for the same idea: an
   agent-native terminal. Everything else competes for the terminal half only.
2. **iTerm2** — fifteen years of macOS depth (tmux -CC, Python API, password manager,
   per-host everything) plus a real, permission-gated AI chat. The strongest pure
   terminal a Tervin user gives up.
3. **Ghostty** — the fast, native, self-updating macOS terminal with the momentum.
   It threatens the "correct, fast terminal first" half of Tervin's pitch directly,
   and its keybinding/config surface is deeper than Tervin's by a wide, measured margin.
4. **kitty** — authored the protocols others adopt; a 39-verb remote-control API and
   24 kittens make it the scriptable emulator Tervin is not.
5. **WezTerm** — remote SSH/TLS mux domains and tmux -CC (nightly) cover the
   remote-multiplexing band Tervin's own docs call their largest parity gap.
6. **Terminal.app** — threatens by existing: preinstalled, signed, auto-updated, half
   the memory. Until Tervin's distribution routes work, "already there" beats features.
7. **Tabby** — the cross-platform SSH/serial connection manager with a vault. A
   different identity, but it owns the connection-heavy user Tervin also courts.
8. **Alacritty** — a philosophy more than a competitor; its refusal discipline is the
   lesson, and it offers nothing above the grid.
9. **Rio** — impressive emulation reach (five platforms, three image protocols,
   embeddable engine), zero agent story, no threat to the workspace idea.
10. **Hyper** — cosmetically alive, functionally frozen since 2023; wins only where
    Tervin does not exist.

### Warp, in more words

Warp is the comparison that matters because it is the only one where the distance is
strategy rather than category. What Warp has and Tervin does not: a cloud agent
platform (Docker-sandboxed background agents in the hundreds, triggered from CI/Slack/
API, shareable audit links, multi-harness including Claude Code and Codex), three
platforms, block permalinks and multiplayer sharing, Warp Drive sync, corpus-backed
completions for hundreds of CLIs with zero setup, Blocks over SSH extended into
docker/podman subshells, and a unified input box that auto-detects command versus
prompt. Most of that distance is **[DELIBERATE REFUSAL]** on Tervin's side — hosted
backend, team accounts, share links, a proprietary agent are all refused in
COMPETITIVE-SPEC §5 — which means it will not close. The honest reading: Warp is
simply better on reach, and permanently so by Tervin's own choice.

What Tervin has that Warp does not, held through the brief's corrections pass: AI with
no account and no telemetry (Warp requires sign-in for all AI including BYOK, and
telemetry must be enabled to use AI on Free — both held verbatim); a user extension
point (Warp has no plugin API, discussion open since 2021; Tervin has rules-gated
triggers); tmux/zellij attach (Warp removed its wrapper and documents tmux as
unsupported); a real vi scrollback mode; a permission gate that demonstrably blocks
rather than watches; and local-first data with no plan tier. The fork that decides it:
a user who wants cloud-scale background agents has no Tervin answer at all, and a user
who will not sign in has no Warp AI at all. Everything else is detail against that.

### The five most important real gaps, across all ten

1. **No update mechanism of any kind.** The only absence in the tree with no stated
   reason. Ghostty ships Sparkle; WezTerm at least checks; even Terminal.app updates
   with the OS. Every Tervin update is a manual re-install over routes the repo itself
   calls partly unproven.
2. **Distribution does not actually work yet.** npm package written but unpublished,
   neither Homebrew route ever run as a route, and the .dmg hits the
   unidentified-developer wall (the signing refusal makes that wall permanent, so the
   working routes matter twice).
3. **tmux control mode.** iTerm2 has it stable, WezTerm has it in nightlies, and
   Tervin's own COMPETITIVE-SPEC calls it "the only piece of that band still
   outstanding." The remote-heavy user cannot switch without it.
4. **No external scripting or remote-control surface.** All four binary-interrogated
   or deeply-documented emulators have one — iTerm2's Python API, kitty's 39-verb
   `@`, `wezterm cli`, even Alacritty's three-verb `msg`. Tervin has a two-noun URL
   scheme that executes nothing and a private daemon protocol. The Tervin-shaped
   version would be gated; it also does not exist.
5. **Platform reach.** Nine of ten competitors run somewhere besides macOS. Linux is
   a stated deferral (removed from the road to 1.0 on 2026-08-16), not a refusal —
   which keeps it a real gap, and a total one for anyone off a Mac.

Runners-up that did not make the five: Blocks-over-SSH never run against a real host
(the product's center of gravity, unverified exactly where Warp is strongest);
keybinding depth (Ghostty's parameterized actions, key tables, bind-to-bytes — see the
hands-on section); memory footprint (2× Terminal.app, permanent because the renderer
rewrite is refused).

### The advantages nobody else has

- **A permission gate that provably denies.** `a_denied_permission_is_actually_denied`
  runs a real ACP agent over a real pipe and asserts the command never started. No
  competitor in this review has pre-execution gating of agent commands at all; Warp
  and iTerm2 have approval UIs, Tabby's MCP path has no approval layer whatsoever.
- **Capability honesty as a type.** `Unsupported` requires a reason, `Partial`
  requires a note, observation is never presented as a gate. Nothing else on the list
  even has the concept.
- **AI without an account or telemetry, machine-enforced.** CSP that cannot reach
  off-machine plus a byte-compared request test. Warp couples AI to sign-in and (on
  Free) telemetry; everyone else has no AI to couple.
- **Multi-runtime hosting over a provider-neutral vocabulary.** Claude Code, Codex,
  ACP agents, and local endpoints as peers, with parallel Threads, per-Thread git
  worktrees, and handoff between agents. Warp hosts harnesses inside its own agent;
  nobody else hosts anything.
- **A persisted, queryable Block store.** FTS over all output ever, diagnostics and
  test summaries parsed rather than invented, filters by branch/host/exit. iTerm2's
  Command Selection is the nearest thing and does not persist structure.
- **Restore honesty.** `supervisor-lost` is not `exited`; replayed bytes never reach a
  BlockBuilder; a mixed restore is never one claim. No competitor documents anything
  like this discipline, though several restore more by default.

---

## 2. Per-terminal

### 2.1 Warp

Covered above in the short answer; the full ledger, tightened:

**Warp has, Tervin lacks:** cloud agent platform (**[DELIBERATE REFUSAL]** hosted
half; **[PARTIAL]** local half — parallel worktree-isolated Threads and handoff ship,
event-triggered agents and cloud-PR round-trip do not); cross-platform (**[REAL
GAP]**); block permalinks and multiplayer sharing (**[DELIBERATE REFUSAL]**, asserted
by `export.dom.test.tsx`); Warp Drive sync (**[PARTIAL]** — `.tervin/` reads Warp's
workflow YAML field-for-field behind SHA-256 consent; sync half refused); corpus
completions with background execution (**[PARTIAL]** — Tervin asks the user's own
shell, so an uninstalled completion spec gets nothing); Blocks/completions over SSH
and into containers (**[PARTIAL]** — built and tested locally, "never yet run against
a real host"); Universal Input (**[REAL GAP]**, no refusal on record); multi-cursor
editor (**[DELIBERATE REFUSAL]**, §3.6); native editor and Markdown/Mermaid viewer
(**[PARTIAL]** — review with hunk staging ships, editing is refused territory);
in-house agent and hosted inference (**[DELIBERATE REFUSAL]** twice over); WARP.md
rules over SSH (**[PARTIAL]**); theme generation from an image (**[REAL GAP]**, minor).

**Tervin has, Warp lacks** (all held in the brief's corrections): account-free,
telemetry-free AI; an extension point (triggers, rules-gated); tmux/zellij attach;
a real vi scrollback mode; local-first data with no paid tier. Claimed but
UNVERIFIED as Warp absences (the brief is silent, not contradicting): a demonstrable
permission gate, detach honesty.

**Verdict.** Warp wins reach, permanently and by Tervin's choice; Tervin wins trust.
The account requirement is the fork that sorts every user onto one side or the other.

### 2.2 iTerm2

**iTerm2 has, Tervin lacks:** tmux -CC (**[REAL GAP]**, the roadmap's named
outstanding piece); Python scripting API (**[REAL GAP]**); scp click-to-download over
shell integration (**[REAL GAP]**); badges (**[REAL GAP]**); web browser profile type
(**[REAL GAP]**); settings sync and Dynamic Profiles at hundreds-of-hosts scale
(**[REAL GAP]**); instant replay (**[DELIBERATE REFUSAL]** — "Blocks answer the
question people actually ask"); password manager (**[DELIBERATE REFUSAL]**, and
impossible as built: Keychain ACLs bind to a signature the unsigned app does not
keep); Metal renderer (**[DELIBERATE REFUSAL]** of the rewrite); inline images
(**[REAL GAP]** for the iTerm2 protocol as a named position — but see §2.6: the
WezTerm pass found Sixel+iTerm2 images shipped via xterm's ImageAddon, so treat this
as closed pending the note in §4); annotations on arbitrary scrollback
(**[DELIBERATE REFUSAL]** — no anchor survives reflow; the Block-anchored form
ships); trigger breadth, 24 actions and mid-line firing vs Tervin's 5 per-line
actions (**[PARTIAL]** — but Tervin's Run action passes through the rules engine,
which the brief nowhere attributes to iTerm2); automatic profile switching,
per-user+host history, asymmetric broadcast, per-line timestamps (**[PARTIAL]**, each).

**Tervin has, iTerm2 lacks:** the persisted Block store (iTerm2's Command Selection
is blocks in substance, without persistence, FTS, filters, or parsed structure);
multi-runtime agent hosting (iTerm2's AI is one chat window through one plugin);
risk-classified pre-execution gating with audit and per-Thread grants (iTerm2's seven
grants are real but chat-scoped); per-Thread worktrees and handoff; committed
`.tervin/` artifacts; a machine-checked privacy claim (iTerm2's is "UNVERIFIED as a
stated policy").

**Verdict.** As a pure terminal iTerm2 is simply better and the depth is fifteen
years deep. As an agent workspace Tervin is simply better — the workspace model is
the product, not a bolt-on. tmux -CC is the single feature keeping remote-heavy
users on iTerm2.

### 2.3 Ghostty — hands-on

Probed at 1.3.1 (Zig 0.15.2, ReleaseFast, Metal/CoreText/kqueue) via the bundle path;
the cask does not link `ghostty` into `/opt/homebrew/bin`, matching the brief. Counts
observed directly: 85 actions, 93 default keybinds, 200 config keys, 463 themes.
Brief vs binary: no disagreements; every checked claim reproduced exactly. One
nuance: "85 bindable actions" includes five or six meta/synthetic entries (`ignore`,
`unbind`, `csi`, `esc`, `text`, `cursor_key`), so roughly 80 are semantic operations.
One addition the brief omits: a deliberate `crash` debug action exists, unbound.

**What the observed keybinding surface has that Tervin's 52 nullary, one-chord,
context-scoped action ids lack** (all **[REAL GAP]** unless noted): parameterized
actions (`goto_tab:3`, `resize_split:down,10`); binding keys to raw bytes (`text:`,
`csi:`, `esc:` — used in Ghostty's own defaults); per-binding prefixes (`global:`,
`all:`, `unconsumed:`, `performable:` — Tervin's fall-through is one hardwired
behaviour, not policy); key tables, leader sequences, chained actions; logical
copy/paste triggers and layout-vs-physical digit binds; keyboard selection actions;
scrollback/screen/selection export as bindable actions; guard toggles including
`toggle_readonly` — directly relevant to an agent-watching pane; title/window
actions and undo-close; machine-readable introspection (`+list-actions --docs`,
round-tripping `+list-keybinds`). Roughly equivalent, not gaps: font zoom, prompt
jumps, select-all, palette, disable-a-binding.

**Ghostty has, Tervin lacks, beyond keybindings:** native Metal renderer, fastest on
macOS (**[REAL GAP]**, permanent — rewrite refused, 2× memory conceded); kitty
keyboard/graphics protocols (**[DELIBERATE REFUSAL]**); Sparkle auto-update
(**[REAL GAP]**, the sharpest one); Shortcuts/AppleScript (**[DELIBERATE REFUSAL]**
via the signing refusal; **[PARTIAL]** on scripting generally); flat reloadable
config with validation (**[PARTIAL]**); 463 themes vs 16+editor+importers
(**[PARTIAL]**); GLSL shaders (**[REAL GAP]**, implausible under the design rules);
transparency/background images (**[DELIBERATE REFUSAL]**, stated in Settings); Linux
and FreeBSD (**[REAL GAP]**); VT niceties — click-to-move, OSC 9;4, custom terminfo,
quick-terminal (**[REAL GAP]** mostly); libghostty (**[REAL GAP]**).

**Tervin has, Ghostty lacks** (brief §4–5, binary-verified absences, held): Blocks
entirely (Ghostty has OSC 133 jumps only); a history database; workflows/notebooks;
the entire agent column — "no concept of agent, task, worktree, approval, or risk";
sessions that survive the window (Ghostty restores layout+cwd only; processes die);
an SSH surface; search over content rather than actions; triggers and saved commands.

**Verdict.** Ghostty is the better terminal emulator, full stop — faster, lighter,
self-updating, more configurable, honest about being only that. Tervin owns
everything above the grid. The decision reduces to whether you want the agent layer;
Ghostty's missing half is bigger than Tervin's slower one, but Tervin's missing
updater is the embarrassment in this comparison.

### 2.4 kitty — hands-on

Probed at 0.48.2. `/opt/homebrew/bin/kitty` and `kitten` are two-line bash shims to
the app bundle (the brief called `kitten` "a separate Go binary" — the real Mach-O
lives in the bundle; the PATH entry is a wrapper — a precision nit, not a
contradiction). Counted directly: exactly 24 bundled kittens, exactly 39 `kitty @`
subcommands. Remote control off by default, socket or TTY transport, password mode
with per-action user prompt — all exactly as the brief states. `@ run` is a full
remote-execution surface once enabled. Nothing AI-shaped anywhere in the
interrogated surface — the brief's "None built in" verdict confirmed by binary. Left
unverified (needs a live instance): SSH transport for `@`, the ~142 mappable
actions count, graphics behaviour.

**kitty has, Tervin lacks:** graphics and keyboard protocols (**[DELIBERATE
REFUSAL]**); text-sizing protocol and variable fonts (**[REAL GAP]** — the renderer
constraint plainly applies but no refusal names it); the 39-verb remote-control API
(**[REAL GAP]** — the surface external agents actually script; Tervin's daemon
protocol is internal); 24 kittens as an extension system (**[REAL GAP]**); `transfer`
delta file transfer over the TTY (**[REAL GAP]**); `panel` (**[REAL GAP]**);
quick-access dropdown (**[PARTIAL]** — global hotkey ships, unset, no panel form);
hints and hyperlinked_grep (**[PARTIAL]** — Cmd-click smart select and OSC 8, no
generalized select-and-act); seven automatic layouts (**[PARTIAL]** — manual tree
only); live session save-and-switch (**[PARTIAL]**); broadcast to arbitrary subsets
(**[PARTIAL]**, deliberately narrower with the reasoning on record); OSC 9;4
(**[REAL GAP]**, minor); diff kitten with remote files (**[PARTIAL]**);
unicode_input (**[REAL GAP]**, minor); Linux/BSD (**[REAL GAP]**). Retired: the ssh
kitten's terminfo copy is not a gap — kitty needs it because it advertises
`TERM=xterm-kitty`; Tervin advertises `xterm-256color`.

**Tervin has, kitty lacks** (corrections held): any agent story at all (binary and
changelog confirmed zero); pre-execution gating of commands (kitty gates only its
own API); structured Blocks vs prompt-jumps-and-last-output; triggers; local
detach/reattach (kitty refuses multiplexers by FAQ and fills none of the gap);
tmux/zellij attach; GUI settings. UNVERIFIED: any performance comparison — kitty
was undrivable on the research machine.

**Verdict.** kitty is the protocol-complete, scriptable emulator; Tervin is the
gated agent workspace. They barely compete for the same hour of the day, but
kitty's remote-control API is the model of the external surface Tervin lacks.

### 2.5 Alacritty — hands-on

Probed at 0.17.0 (94e7c88). The installed binary hangs on any invocation, even
`--version`: quarantine present, adhoc signature, `spctl` rejected — Gatekeeper
blocks the exec headless with no UI. A dequarantined /tmp copy runs instantly;
all claims below came from that copy, since deleted. This discharges the brief's
Method caveat (its CLI claims were man-page-sourced; they now hold against the
binary itself). Trap for future probes: each invocation of the installed binary
strands one hung process; interrogate the dequarantined copy first. Minor brief
omission: `migrate` also has `--skip-imports`, `--skip-renames`, `--silent`.
The full surface: `--daemon`, `--hold`, `-e`, `-o`, `--socket`, and `msg` with
exactly three verbs (`create-window`, `config`, `get-config`). No tabs, splits,
profiles UI, session restore, SSH, network flags, telemetry, or any AI reference
anywhere in help or the four man pages — refusals, and disciplined ones. Its `msg`
never claims to observe or gate the PTY: the honesty rule applied to a terminal
with no product layer. The one asymmetry: Alacritty's adhoc-unsigned first launch
contradicts nothing only because it claims nothing.

**Alacritty has, Tervin lacks:** four platforms (**[REAL GAP]**); the low-memory
native renderer (**[REAL GAP]** on footprint, fix refused); scriptable process IPC
and live TOML overrides (**[REAL GAP]**); dotfile-portable single-file config
(**[REAL GAP]** for that workflow); a ~47-action vi mode vs Tervin's deliberately
smaller one (**[PARTIAL]**); keyboard-labelled hints (**[PARTIAL]**); 100k-line
scrollback cap vs a 10k default whose configurability is UNVERIFIED (**[PARTIAL]**);
kitty keyboard protocol (**[DELIBERATE REFUSAL]**); man pages and completions for
the binary (**[REAL GAP]**, minor).

**Tervin has, Alacritty lacks** (all held — "Refuted: nothing"): tabs and splits;
session restore; SSH integration; GUI settings, themes, profiles (and it imports
Alacritty's own TOML palettes); anything above `msg` for automation; any command
model; any agent story; a living macOS install route — Alacritty's cask is
deprecated for failing Gatekeeper and disables 2026-09-01, while Tervin's curl
installer ran end-to-end against v0.1.0.

**Verdict.** COMPETITIVE-SPEC §2 has it right: Alacritty is the lesson, not a gap.
Anyone wanting a minimal fast grid has no reason to leave; anyone wanting the
terminal to observe or gate anything cannot use it at all.

### 2.6 WezTerm

**WezTerm has, Tervin lacks:** five platforms (**[REAL GAP]**); Lua-programmable
config with events and hot reload (**[REAL GAP]** — Tervin has no scripting surface
at all); mux domains — local, unix, SSH, TLS, surviving disconnect (**[PARTIAL]**
— Tervin's opt-in daemon is the local lesser form; the remote half has no
counterpart, and second-window attach is declined; note WezTerm's SSH domains need
a remote wezterm binary, so the spec's "nothing installed server-side" is wrong);
tmux -CC as a domain (**[REAL GAP]**, nightly-only — no stable release carries it);
ligatures (**[DELIBERATE REFUSAL]** — the addon needs node `fs`, unavailable in a
WebView, pinned by test); images (**[PARTIAL]** — Tervin ships Sixel + iTerm2
protocol via xterm's ImageAddon, TerminalPane.tsx:2183-2193, skipped on the DOM
renderer; kitty graphics refused); `wezterm cli` pane driving (**[REAL GAP]** —
though the brief holds that WezTerm's path is ungated, "an MCP client with pane
access can read scrollback and type anything"; Tervin would only build the gated
form, which it also has not); serial first-class vs a thin untested launcher
(**[PARTIAL]**); live workspaces vs static saved layouts (**[PARTIAL]**); native
WebGPU renderer (**[PARTIAL]**, relative speed UNVERIFIED); default update checking
(**[REAL GAP]** — Tervin has nothing).

**Tervin has, WezTerm lacks:** the agent story — upgraded by correction to an
on-record first-party refusal (wez: "a terrible idea to integrate that directly
into the terminal"), so the gap is permanent; gating and consent anywhere on the
control path; Blocks; a GUI settings surface; a stable release users can install
(WezTerm's last stable is 2024-02-03, everything since nightly-only — noting
Tervin's own current work is also untagged); first-party restore with honesty
(WezTerm's answer across mux-death is a third-party plugin with known
layout-corruption reports).

**Verdict.** WezTerm is the better multiplexer and portable terminal; Tervin is
better at everything agentic, and WezTerm's maintainer has refused that territory
on record. Remote multiplexing versus agent supervision — whichever the user lives
in decides it.

### 2.7 Hyper

v3.4.1, January 2023, Electron 20 (EOL 2023), one chore commit in 2025–2026, macOS
build broken on macOS 26 betas with no maintainer response.

**Hyper has, Tervin lacks:** Windows and Linux (**[REAL GAP]**, total off a Mac,
overstated by the macOS 26 breakage); an arbitrary-code npm plugin API — its single
historical reason to exist (**[PARTIAL]** — Tervin's extension points are data,
not code, and no refusal covers a plugin API); arbitrary CSS over chrome
(**[PARTIAL]** — bounded theming inside Paper Chrome); Sixel (see §2.6 — shipped,
treat as closed); config-as-code dotfiles (**[PARTIAL]**).

**Tervin has, Hyper lacks** (all asserted by the brief and held): any command
structure; any agent story (npm search for AI plugins returns nothing); SSH
beyond OS protocol-handler registration; session restore; command palette,
settings UI, scrollback search (all "deferred to plugins by design", and the
plugins froze in 2022); a maintained codebase. Performance head-to-head:
UNVERIFIED — both are webview terminals; no memory advantage should be claimed.

**Verdict.** Hyper wins by walkover where Tervin does not exist. On macOS,
choosing it means a 2023 binary on an EOL Electron already broken on the current
OS — not a choice.

### 2.8 Terminal.app

**Terminal.app has, Tervin lacks:** presence — ships with the OS, zero install,
updated with it (**[REAL GAP]**, compounded by Tervin's unproven routes and missing
updater); Apple signature, notarisation, and the knock-ons — Keychain, Shortcuts,
Spotlight, Time Sensitive notifications (**[DELIBERATE REFUSAL]**, each an
Unsupported row with its reason); half the memory, by Tervin's own measurement
(**[REAL GAP]**); background blur (**[DELIBERATE REFUSAL]**); *enforced* Secure
Keyboard Entry vs Tervin's observed-only, honestly-Partial detection
(**[PARTIAL]** — Terminal.app can stop the leak, Tervin can only report it); full
AppleScript dictionary, URL schemes, NSServices, executable `.command` files vs
two non-executing URL verbs and one Services entry (**[PARTIAL]** — the scripting
half is a genuine gap; execute-on-open would collide with fills-don't-run, but no
refusal covers it); default-on window restoration vs opt-in daemon (**[PARTIAL]**
— Tervin's is stronger and off by default); startup window groups (**[PARTIAL]**);
zero-setup marks vs Blocks that need the shell hook (**[PARTIAL]**); Data
Detectors (**[PARTIAL]**); man-page integration (**[REAL GAP]**); legacy emulation
modes and `.terminal` profile import (**[REAL GAP]**, minor).

**Tervin has, Terminal.app lacks** (from the brief's own absences): real OSC 133
Blocks — Terminal.app's marks are a Return-key heuristic and output without a
keypress is never delimited; OSC 8 hyperlinks; independent split panes —
Cmd-D is stacked views of the same session, held in corrections; any AI/agent
story; GPU rendering (and the one measured Tervin win: 0.218s vs 0.363s on the
16MB dump, single sample); config-as-files a team can share.

**Verdict.** Terminal.app is better at existing. Until a current Tervin release
ships through a route that works, "already there" beats features for anyone not
living with agents — and for anyone who is, Terminal.app does not compete.

### 2.9 Rio

**Rio has, Tervin lacks:** five platforms including the browser via WASM
(**[REAL GAP]**); kitty protocols (**[DELIBERATE REFUSAL]**); full Sixel, iTerm2
images, own Glyph protocol (**[PARTIAL]** given §2.6's finding; the Glyph protocol
remains a **[REAL GAP]**); native Metal/Vulkan with damage tracking
(**[PARTIAL]**); embeddable engine (`rio-vt`, `librio`) in production at a real
company (**[REAL GAP]** — nothing in Tervin is offered for embedding);
distribution maturity — Flathub, deb/rpm, 26 tags in three weeks (**[REAL GAP]**
against v0.1.0-and-unpublished-routes); OSC 9;4 rendering (**[REAL GAP]** —
Tervin's no-denominator rule governs its own tasks, not a program's self-reported
progress); configurable hints (**[PARTIAL]**); shaders and cursor effects
(**[REAL GAP]**, implausible under the design rules). UNVERIFIED as gaps:
grapheme clustering mode, IME/CJK, wide gamut — Tervin's facts are silent.

**Tervin has, Rio lacks** (held to zero hits in the corrections): the entire agent
story; permission gating; session persistence (Rio documents Plain mode as
"perfect if you use tmux or zellij"); Blocks and everything on them; stated,
tested non-goals (Rio has no non-goals page at all).

**Verdict.** Rio is the better emulator by reach and engine; Tervin is better at
everything above emulation, of which Rio has literally none. Off macOS Tervin is
not a choice; on macOS the choice is whether you run agents.

### 2.10 Tabby

**Tabby has, Tervin lacks:** Windows and Linux (**[REAL GAP]**); integrated SSH2
client depth — profile tree, forwarding, jump hosts, SFTP, zmodem
(**[PARTIAL]** — Tervin parses ssh_config, probes, and installs integration, but
launches the user's own ssh and manages nothing itself; the spec named Tabby "the
one to study" here, and only the profile-list half has landed); encrypted
credential vault (**[DELIBERATE REFUSAL]**, permanent on both grounds — refused in
§5 and impossible unsigned); first-class serial with hexdump (**[PARTIAL]**);
telnet (**[REAL GAP]**); click-to-install npm plugin ecosystem (**[REAL GAP]**, no
refusal on record); config sync off-machine (**[PARTIAL]** — commit `.tervin/`;
history sync deferred; hosted backend refused); portable mode (**[REAL GAP]**,
minor).

**Tervin has, Tabby lacks:** any first-party agent implementation (core ships zero
AI; everything is community plugins); an approval layer — decisively, the MCP
plugin Tabby's README endorses can read output and drive SSH with no Tabby-side
permissioning at all; structured history (UNVERIFIED as a Tabby absence — the
brief is documentary); sustained first-party direction (one maintainer, 2.7k open
issues, "the OSS model is unsustainable by design" in the maintainer's own words);
a published performance posture (Tabby's 15–27GB memory complaints are UNVERIFIED
at that magnitude; cross-app comparison UNVERIFIED). Privacy is parity — Tabby
matches the posture; Tervin enforces it structurally.

**Verdict.** Tabby owns the connection-manager identity and Tervin has permanently
refused its credential half. A user whose day is saved SSH/serial connections
should take Tabby; a user running agents on a Mac should not.

---

## 3. What is actually missing

Real gaps only, deduplicated, priority order. Refusals follow separately.

1. **An update mechanism.** Cost: every user is stranded on the version they
   installed, over routes the repo itself calls partly unproven — the only absence
   in the tree with no stated reason.
2. **Working distribution** (npm unpublished, Homebrew never run as a route,
   Gatekeeper wall permanent by the signing refusal). Cost: Terminal.app wins by
   walkover before Tervin's features are ever seen.
3. **tmux control mode.** Cost: the remote-heavy user — iTerm2's core constituency
   — cannot switch, and Tervin's own docs name this the outstanding parity piece.
4. **An external scripting/remote-control surface** (gated, unlike everyone
   else's). Cost: agents and automation outside Tervin cannot drive it at all,
   while kitty exposes 39 verbs and iTerm2 a full Python API.
5. **Platform reach** (Linux deferred by decision, Windows unclaimed). Cost: nine
   of ten competitors exist where Tervin does not; off a Mac, Tervin is not a choice.
6. **Blocks over SSH verified against a real host.** Cost: the product's center of
   gravity is unproven exactly where Warp is strongest, by the repo's own admission.
7. **Universal Input** (Warp's merged command/prompt box). Cost: every
   prompt-or-command decision is the user's to route by hand; no refusal covers it.
8. **Memory footprint** (236 vs 118 MiB idle against Terminal.app, permanent by the
   renderer refusal). Cost: the fast-plain-terminal user bounces on first Activity
   Monitor glance.
9. **Keybinding depth** — parameterized actions, key tables/sequences, per-binding
   fall-through policy, bind-to-bytes, keyboard selection (Ghostty, hands-on).
   Cost: power users hit a nullary, single-chord wall Ghostty documents 85 ways past.
10. **A plugin/extension API** (Hyper, Tabby, kitty — no refusal on record). Cost:
    every capability must be first-party forever; triggers are data, not extensibility.
11. **SSH client depth** — SFTP/transfer, forwarding management, badges, per-host
    history and settings sync (Tabby, iTerm2). Cost: the connection-heavy user's
    daily surface is elsewhere.
12. **Scripting the app from macOS** — AppleScript/Services beyond one entry
    (Terminal.app; the Shortcuts half is refused via signing, the AppleScript half
    is not). Cost: Tervin is invisible to macOS automation.
13. **OSC 9;4 progress rendering** (kitty, Rio, Ghostty). Cost: programs that
    report progress are silently flattened; nothing refuses this.
14. **An embeddable engine / library play** (libghostty, rio-vt). Cost: none
    day-to-day; a strategic door closed.
15. **Minor:** man pages and shell completions for the binary; unicode input
    picker; theme generation; `.terminal` profile import; telnet; portable mode.

### Refusals, listed so they stay re-affirmable

Hosted backend, accounts, team sync, share links (§5) · a proprietary agent (§5) ·
code signing, and with it Keychain, Shortcuts, Time Sensitive notifications
(SECURITY.md, `macos_capabilities.rs`) · credential storage / password manager (§5)
· native renderer rewrite (§5/§3.6) · kitty keyboard and graphics protocols (§5) ·
terminal-grid ligatures (WebView, pinned by test) · window transparency and blur
(§5, stated in Settings) · instant replay (§5) · annotations on unanchored
scrollback (§2) · multi-cursor editor (§3.6) · becoming an editor (§3.6) · broadcast
beyond per-tab snapshot membership (§3.6, reasoned) · bypass mode (product-wide,
pinned by test). Each was checked against a competitor shipping the feature in this
review and none looked wrong to re-affirm; the two carrying real user cost are
signing (distribution friction forever) and the renderer (the memory gap never
closes).

---

## 4. Method and limits

- **Briefs, not vibes.** Every competitor claim comes from
  `docs/v1/research/terminal-briefs.md`, whose sections were verified against
  primary sources and carry a CORRECTIONS pass; claims that pass could not verify
  are marked UNVERIFIED here and were not used to score gaps.
- **Three competitors interrogated by binary on this machine:** Ghostty 1.3.1,
  kitty 0.48.2, Alacritty 0.17.0 (via a dequarantined copy; the installed binary
  hangs under Gatekeeper headless). Brief-vs-binary disagreements found: none;
  nuances and omissions are recorded inline in §2.3–2.5.
- **Warp, iTerm2, WezTerm, Hyper, Rio, and Tabby were compared from documentation
  only.** No binary was run. Where a brief's evidence was documentary, absences
  attributed to those products are only as strong as their docs and trackers.
- **Tervin facts were read from the tree at f9f560a** — code, tests, and docs —
  not observed by driving the app. Tervin was deliberately NOT run as an app in
  this pass; the owner tests by hand. A claim like "the gate denies" rests on the
  named test, not on a session.
- **No head-to-head performance was measured** against any competitor except the
  existing Terminal.app numbers in PERFORMANCE.md (single-launch samples). Ghostty
  and kitty were undrivable on the research machine; Hyper and Tabby were never
  run. No relative speed or memory claim beyond Terminal.app should be repeated
  from this document.
- **One internal inconsistency found and resolved in favor of the specific
  evidence, since confirmed against the file:** the Rio, Hyper, and iTerm2 passes
  treated inline images as absent from Tervin; TerminalPane.tsx loads xterm's
  ImageAddon with `sixelSupport: true, iipSupport: true`, bounded at 48 images
  per pane, and skips it on the DOM fallback renderer, where there is no canvas
  to composite into. Images are shipped-partial: present on WebGL and canvas,
  absent by design on the fallback.
- **Two Tervin-side facts the comparisons could not settle have since been read
  from the tree.** `TERM` is `xterm-256color` (`terminal-core/src/pty.rs:189`),
  as the kitty comparison's terminfo argument assumed. The 10,000-line
  scrollback default (`store.ts:1178`) is a real per-appearance field the pane
  consumes, but Settings draws no control for it — from the interface it is not
  user-raisable today, which slightly strengthens the scrollback rows in the
  kitty and iTerm2 comparisons.
