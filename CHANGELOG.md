# Changelog

Notable changes, newest first. Kept by hand rather than generated from commits: a commit
log says what changed, and this is for what it means to someone using it.

## 2.0.0

Shipped on 2026-08-31. A major version because a documented install route was removed:
the npm channel is gone and its packages are unpublished, so `npx tervin` answers `E404`.
What the release is actually about is smaller and more useful, which is that the interface
got readable and several documents stopped saying things that were not true.

### The dark theme was hard to read, and here is why

- **`--tervin-dim` measured 2.87:1.** It draws every timestamp, key cap, badge count,
  placeholder and run subline, at 10.5px, and on four of Graphite's five surfaces it was
  under even the 3:1 large-text bar. `#5E5E6A` becomes `#80808B`, worst surface 4.71:1;
  Paper's `#93939F` becomes `#6E6E79`, worst surface 4.59:1. Both stay a step below
  `muted`, and the Paper step is narrower than it was, which is written where the value is.
- **A primary button's own label was 4.28:1 on its own fill.** The violet caps what any
  label can reach: white is 4.67:1 and the near-white Paper uses for the same slot is
  4.48:1 and misses, so Graphite's `accent-ink` is now pure white.
- **That fix broke the hover**, which is the part worth reading. One token served both a
  link's hover and a filled button's, and those want opposite directions once the label is
  light: accent text on a near-black page gets more readable by lifting, and an accent fill
  under a white label by darkening. Lifted, the label read 3.07:1. `accent-hi` keeps the
  text role; a new `accent-fill-hover` takes the fill and darkens. Paper already darkened
  for both, which is why one token had held.
- **The dock chords composited to 2.56:1** through `opacity: 0.55`, at 10.5px. They are how
  the product teaches its own shortcuts. Now 4.60:1.
- **The dock's selected fill is 1.02:1 and stays.** No surface token in either chrome
  reaches 3:1 here. The state is carried by the label going from muted to ink and by
  `aria-selected`, and the stylesheet's comment used to imply the fill did it. Both
  candidate fixes are named where the code is, because both are decisions.
- Ten entries left `contrast.test.ts`'s `BELOW_AA` list.

### No em dash reaches a reader

- **269 removed from user-facing text**, 126 in `ui/src` across 31 files and 143 in
  `crates/` across 34. Comments keep theirs, because no user reads a comment.
- **The prose came down with them.** `strings.ts` went 11,219 words to 10,962 over its
  1,186 values, and the Rust strings that changed went 2,595 to 2,108, a 19% cut. Most of
  it came from one rule: a sentence explaining why a design decision was made belongs in
  `docs/` and not beside the control.
- **Safety promises were reworded and never dropped.** One did go missing and the tests
  caught it: the Bridge hint lost the clause promising that a refused AppleScript verb
  names the switch you have to turn on, which is the whole job of `ctl::SWITCHED_OFF` and
  is quoted verbatim in a Rust test's own doc comment. Restored word for word.
- **The handoff briefing used the character as a parse marker**, not as punctuation.
  Writer and reader moved together. A briefing written by an older build and pasted into
  this one parses its refusal lines differently, which is the only format this changes.
- `ui/src/design/emdash.test.ts` keeps them out, and walks the TypeScript AST rather than
  searching text: `glyphs.test.ts` records that the last hand-written scan here reported
  comments as rendered text. Rust is not covered and the file says so.

### Four documents predicted a route would die, and it does not

- **Homebrew disables Gatekeeper-failing casks in its own repository on 2026-09-01, not in
  a third-party tap.** Tervin's cask is in this repository's tap, and Homebrew's
  maintainers state that signing is not checked there. `README.md`, `ROADMAP.md` and
  `site/index.html` said the route stops working. `SECURITY.md` had it as one of the two
  things that tipped the decision to buy a Developer ID, so the correction is left on the
  record rather than deleted: what survives is the stronger half, that a checksum is a
  boundary made of somebody choosing to run one more command.
- **The installer printed "Tervin is pre-1.0"** after every successful install. It was
  written for 0.1.0 and had been false since 1.0.0. What it meant is a risk that survives
  any version, so that is what it prints. It also told non-Mac users that Linux and
  Windows builds are "planned", where the README calls Linux deferred and Windows out of
  scope.
- **Five documents opened by calling a released product "In development".** Each now opens
  on what its own notice is about. Every true caveat is kept verbatim: unstable data
  formats, macOS only, unsigned, nothing used in anger.
- `CONTRIBUTING.md` said the branch was a hundred commits past the tag. It was fourteen. A
  count written into prose rots, so it names the changelog's open section instead.
- The notice written beside every captured screenshot listed "all seven surfaces" and
  named Tasks, which is not one of them, while omitting Ledger.

### Two open advisories, and neither is in a shipped build

- Checked rather than assumed. `extract-zip` arrives only through the end-to-end harness's
  `devDependencies` and has no patched version; the vulnerable `glib` arrives through
  Tauri's Linux tray path and is absent from the macOS graph entirely. Both are recorded
  under `SECURITY.md`'s Known gaps with what closes them.

### npm is not a route any more

- **The channel is gone from the tree and from the registry.** `release.yml` loses its `npm`
  and `npm-mirror` jobs, `npm/` and `packaging/npm/` are deleted along with
  `scripts/build-npm-packages.mjs`, and `tervin`, `tervin-darwin-arm64` and
  `tervin-darwin-x64` were unpublished from npmjs.com on 2026-08-29. `npx tervin` now answers
  `E404 Unpublished`. The `curl` installer and Homebrew are the whole of the distribution.
- **It never delivered the product.** An npm package can carry the command line and not the
  window: everything Tervin asks of macOS is keyed to a bundle's `Info.plist`, so that route
  had no notification permission macOS remembers, no `tervin://` and no Touch ID, and its
  `--help` spent six lines saying so. Five release runs were cut from tags and the `npm` job
  is the only job that failed in any of them — v1.0.1, v1.0.2, v1.1.0, v1.1.1 and v1.1.2 each
  shipped every other route and went red on that one.
- **What a reader loses is `npx tervin mcp`**, which served the ledger to an agent over stdin
  and stdout with no window and no install. Nothing replaces that shape today. The bundle's
  own binary still answers `mcp`, and `packaging/install.sh` prints the path to it.
- **Two version numbers are spent permanently.** npm never re-issues an unpublished version,
  so `tervin@1.0.0` and `tervin@1.1.2` can never exist again under those names, and the names
  themselves are blocked from republishing for 24 hours. This is recorded because it is the
  cost of the decision rather than a detail of it.
- **The per-architecture CLI tarballs are no longer built or uploaded.** They existed so the
  binary inside a published package had a digest on the release page to be checked against.
  With no package, a release carries the universal tarball, the `.dmg`, `SHA256SUMS.txt` and
  `install.sh`.
- **`CONTRIBUTING.md`'s digest table keeps a guard.** It was held to
  `packaging/npm/manifest.json`; it is now held to `Casks/tervin.rb`, by
  `the_digest_the_cask_carries_is_the_one_recorded_against_that_artefacts_name`. A number
  nobody wrote down observing is still configuration.

## 1.1.2

Shipped on 2026-08-29, and the release that finally put the command line on npm.

### The npm channel, on its third attempt

- **`npm pack --json` prints a map keyed by package name**, and the builder read an array.
  Two releases shipped everything else and left npm behind on this one line. The parser now
  reads all three shapes it has been seen to print, and reads them from the parsed document
  rather than inferring one from punctuation — the previous fix was deduced from a byte
  offset and was wrong, because the comma it reasoned from is the inner `files` array
  closing in either shape.
- **This release exists to carry that fix to the tag.** v1.1.1 published its assets, its
  cask and its formula correctly and failed only at npm; the fix landed after the tag, and
  a tag points at a tree rather than at a branch. Moving `v1.1.1` would have made the
  published dmg and tarball describe a source that ref no longer held, and
  `CONTRIBUTING.md` records their digests against it.

### Two fixtures wrote an executable and ran it too soon

- **`ETXTBSY` on Linux, in `shell_completion` and `tmux_control_mode`.** Linux refuses to
  exec a file any process holds open for writing, and a child forked by another thread
  while the fixture's write descriptor was open keeps a copy until it execs. macOS does not
  enforce it. Both fixtures now wait for the file to be executable before proceeding; the
  product is not re-run, because reporting the operating system's own reason is the
  behaviour under test.

## 1.1.1

Shipped on 2026-08-28, and both entries are the product claiming something it did
not have. Both were found by running Tervin on Linux for the first time; neither is
platform-specific.

### Two places Tervin claimed something it did not have

- **The composer offered an agent that was not installed.** On a machine with no `claude`
  on it, the top bar read `claude-code | Claude Code`, the composer drew a Claude Code
  dropdown and a Start Thread button, and the status rail underneath said "`claude` is not
  installed" — both halves drawn from the same store at the same moment, with the confident
  one on top. A profile is a line in `agents.toml` and a runtime is a binary on disk;
  `agents.toml` is written at first run whatever the machine holds. `offerableProfiles`
  withholds a profile once discovery has *observed* its runtime missing, and withholds
  nothing before that, because the probe arrives late or not at all and hiding a row before
  it would report an absence nobody looked for.
- **The menu bar drew the retired mark.** `Mark.tsx` became a prompt chevron and a caret
  when the accent went violet; the macOS template image is a rasteriser in Rust with the
  geometry copied by hand, and it kept drawing two tapered halves around a seam. The copy
  is why they drifted — nothing compares the two — and the comment there now says so.

## 1.1.0

Shipped on 2026-08-28. A hundred and ten commits, and the first release since the tree
went past 1.0.2 in every direction at once — the chrome, Settings, the file panel, the
control socket's reading verbs and the Linux packaging were all described in this file
and downloadable nowhere.

Two things a reader should know about the shape of it. **The Linux suite ran for the
first time in this project's history and took five rounds to go green**, and three of
what it found were defects rather than harness noise — a forward connection that reported
an exit code with no reason beside it, a capability assertion that read the build target
where it meant the platform it was asked about, and a help-fallback deadline that was
closed for shells with drivers and left open on the path the fallback exists for. macOS
is still the only platform this project claims; what changed is that Linux is now tested
rather than merely built.

**And `npx tervin` is no longer the odd route out.** Until this release it handed over
1.0.0, published by hand, two releases behind everything else.

### The chrome is violet, the well is two colours, and the mark is a prompt

- **The accent is `#625CFF`.** It replaces an indigo that replaced a teal, and the class
  names have not caught up — `.tone-teal`, `.dot-teal` and `.chip-teal` all resolve to the
  accent token and hold a violet. Renaming them is a separate change with seven call sites
  and no user-visible half.
- **There are two terminal wells rather than one.** The ordinary well a shell draws into
  is `#0F0E13` under Graphite and `#0A0A0C` under Paper; both become `#050506` when a
  program takes the alternate screen. The old single well was the alt-screen colour
  painted all the time, which made `vim` opening look like nothing had happened.
- **The terminal type is 15px at a 1.4 line height**, from 12.5px at 1.55. The leading
  tightens as the size grows because a taller line at a larger size reads as double-spaced.
- **The mark is a prompt chevron with a block caret after it.** It was two tapered halves
  around a seam, drawn for a palette this product no longer has. The chevron is the
  character every run row already opens with, and the caret is the only accent in it.
- **Paper's white well was specified, measured and refused.** The number is in
  `docs/DESIGN.md`: inverting sixteen light-on-dark slots cost more contrast than the
  change bought, so Paper keeps a dark well and takes the same floor.

### Settings is five pages instead of eleven rows in a rail

- **The rail names questions, not subsystems.** Appearance, Ledger, Agents, Bridge and
  About. Eleven flat rows asked you to already know that what an agent may run is under
  "Tervin Rules" and that a machine you `ssh` to is a "Host" — answers you can only look
  up if you have them.
- **Seven sections are one level deeper and none of them left.** Keyboard, Shell
  integration and Terminal profiles open inside Appearance; Triggers and Tervin Rules
  inside Agents; Hosts inside Bridge; macOS inside About. Every one keeps its name, its
  header and its content.
- **This moves routes other documents printed.** "Settings → macOS" is now
  "Settings → About → macOS", and the supervisor row that says whether a daemon owns your
  panes is under Settings → Appearance → Shell integration.

### A click on a file opens the file

- **The tree's primary press no longer writes at your prompt.** It opens the file in a
  panel: markdown rendered, anything else as its own text, editable where Tervin can write
  it. A row whose main press typed into a command you were halfway through writing was a
  row whose most likely outcome was one you had to undo.
- **`Copy path` is the second control, and it copies.** Raw rather than shell-quoted — a
  clipboard handing back `'my notes.txt'` with the quotes on surprises anyone pasting
  somewhere that is not a shell. It is the only route to a file the panel refuses, over
  the size cap or not UTF-8.
- **The panel keeps more than one file open, and notices when one changes underneath it.**
  A conflict used to be found at Save, ten minutes after an agent had rewritten the file.
- **History draws a row's detail in zone 4.** Opening a row used to push every row under
  it down the page.

### The Ledger says a trigger ran it when a trigger ran it

- **Four actors, not two.** `human`, `agent`, `trigger` and `external`. A trigger's command
  and a `send-text --submit` over the control socket were both filed as a person, which is
  the one thing an audit trail must not do.
- **An origin is born gated and only an observed write promotes it.** A gate's *answer* was
  being recorded as a dispatch, so an allow that never reached a pane sat in the queue with
  a trigger's name on it, waiting to attach itself to the next command the user typed.
- **A run reports the gate that actually asked.** Commands a trigger or the control socket
  ran said no rule had asked about them while a rule had allowed them enforceably.
- **A Ledger row reaches the Thread that produced it, and a plan reaches its pane.**

### Any CLI can read a Thread, a plan and the ledger

- **Five more verbs on the control socket, and they answer without acting**:
  `list-threads`, `read-thread`, `read-plan`, `list-runs` and `disclosure`. With
  `list-panes`, `read-block`, `send-text` and `open-tab` that is nine.
- **What leaves is decided in one file.** The reading verbs serve structured state and
  never contents: no scrollback, no file contents, no environment.
- **`read-thread` says whether Tervin was holding a gate**, and `null` is an answer rather
  than a gap.
- **A CLI still cannot drive a Thread**, and `docs/AGENTS.md` says what that would take
  rather than leaving it as an absence somebody discovers.

### Tabs and panes carry the name you give them

- **Renaming a tab was possible and undiscoverable**; renaming a pane was in the store with
  no interface at all, so every pane was `pane 1` for life.
- **A tab is no longer forty characters of `user@host:~/…`** with eight that differ.

### What a screen reader gets, written down and then fixed

- **`docs/ACCESSIBILITY.md` is new, and it says nobody has run a screen reader against
  this.** That is the honest state and it is the first line of the document.
- **Eight states were a colour and nothing else**, which reaches a screen reader as
  silence. Seventeen dialogs told one that the window behind them was inert while Tab
  walked into it. A pane split four ways published four unnamed lists.
- **A build that ended in a pane you were not looking at** was announced to the eye by a
  marker and to nobody else.

### Every user-visible string is in one catalogue

`ui/src/lib/strings.ts`. Nothing is translated yet — this is the extraction, and what it
bought immediately was the sweep: six sentences that said what the sentence beside them had
just said, two hand-rolled plurals, `1 changed files`, and a button named in a sheet that
does not draw one.

### `npx tervin` was published by hand, and it is two releases behind

- **`tervin@1.0.0` went to npmjs.com on 2026-08-24** under the maintainer `quintinbotes`.
  It is the only version there and carries no provenance attestation, which is what a
  publish from a terminal rather than from a workflow looks like.
- **What is on the registry is the older channel** — the launcher that downloads a release
  tarball and checks it against a checksum baked into the package — so it hands over the
  window rather than the command line, and it fetches the 1.0.0 build.
- **The channel this tree builds is three packages carrying thin binaries**, one per
  platform, with nothing downloaded and no install script. Neither platform package is on
  the registry.
- **A tag now publishes over OIDC with no token in the job.** `NPM_TOKEN` is no longer read
  by anything.
- **`packaging/npm/check-manifest.js` refuses a hand publish while this section has entries
  in it**, which is the one thing about a hand publish that is not a typo: every field can
  be right about a release the tree has already moved past.

### Linux builds three package formats and none of them is a claim

- **`packaging/linux/` builds a `.deb`, an `.rpm` and an AppImage**, and publishes none of
  them. The AppImage is pinned to an old glibc deliberately.
- **`Pty`, `ControlSocket` and `Biometrics` are traits**, so a port is a file somebody fills
  in rather than a `#[cfg]` fork. Writing them down upgraded nothing.
- **Building on Linux found a hardcoded `i8`, a `ps` flag that means something else there,
  and four tests that panicked or lied instead of skipping.** A blank window on an NVIDIA
  machine has a fix nobody would guess, and it is written down.
- **`Platform::exercised` is still false.** Nobody has opened a window there.

### Signing and notarisation are wired for a certificate nobody has bought

The position until 2026-08-27 was that this project would never buy an Apple Developer ID,
and that stopped being the position: the cask's 1 September 2026 deadline and the fact that
"verify the checksum instead" only defends one of the two things a signature is for. The
release workflow can sign and notarise, six secrets are named in `CONTRIBUTING.md`, an empty
Apple ID is refused rather than read as a complete credential — and there is no certificate,
so nothing has been signed.

### An application menu, and the account row it will not draw

Warp's account menu opens with a row Tervin cannot honour. This one hands over the command
instead of pretending, and carries the update indicator.

### Fixed since the last release

- **A Thread's first events were dropped** because the window had not been told the Thread
  existed yet.
- **Discovery returned Codex twice**, and the list keyed on `runtime_id`. `tier_for` kept
  its own table of runtime ids and the table never learned Codex had an adapter at all.
- **Discovery ran once when the window opened and said so for the rest of its life.**
- **Settings drew one of two profiles saved under one id**, with two radio members checked.
- **A pane that finished a second command announced the first one.**
- **A machine whose login shell is `ksh` had the session header's first slot missing for
  good.**
- **Six of the 8.3 ms a keystroke took was Tervin's own flush timer.**
- **The 462 MiB memory row was measured with the wrong instrument** — four processes were
  charged for one process's frameworks.
- **The cask told people to run a flag Homebrew had already removed.**
- **A refusal carried through a handoff lost who refused it**, and a second hop carried the
  whole of the first briefing.
- **`ls | head -1` under `pipefail` reported the writer's SIGPIPE as a release failure.**
- **The tag does not start `release.yml`**, and three places said it did.

## 1.0.2

Shipped on 2026-08-25. One defect, and it is the kind this project exists to catch: a
setting was respected the whole way down and what it carried was not.

### A profile's `$HOME/.claude-personal` reached the agent as a literal `$HOME`

- **Picking a profile started a Thread that asked you to log in.** Under an account that
  was already signed in, and to a configuration directory that had never been opened.
- **The profile was respected the whole way down; what it carried was not.** Tervin can
  import the aliases you already have, and the shape it finds is
  `alias claude-personal='CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude'`. A shell
  expands that before it calls `execve`. Tervin deliberately does not go through a shell —
  going through one would mean quoting your input into a command line and letting your rc
  files decide what ran — so the agent was handed the eleven characters `$HOME` as a
  directory name. That makes the path *relative*, and Claude Code resolved it against the
  Thread's worktree, found nothing there, and asked who was running.
- **`~` had been expanded since the beginning and `$HOME` never had.** A profile typed by
  hand in Settings worked; one imported from an alias that spelled it the other way did
  not, and the picker's `config:` line showed the unexpanded value, so the one place that
  could have said so said `$HOME/.claude-personal` too.
- **`HOME` and nothing else is expanded.** Expanding `$VAR` generally would read Tervin's
  own environment, which is the thing a profile's launch scrubs: `CLAUDE_CONFIG_DIR` set
  in the shell Tervin was started from would decide which account runs, under a profile
  naming a different one. What is in `agents.toml` still says what you typed.

## 1.0.1

Everything below shipped on 2026-08-25. Four defects reported from a first day of real
use, and three of them are the same mistake in different places: Tervin saying something
about the machine it had not established, or reading more of the machine than it needed
to.

### `claude` was reported missing on a machine that had it

- **A `.app` launched from Finder cannot see what you installed.** launchd hands it
  `/usr/bin:/bin:/usr/sbin:/sbin`, and every Homebrew, npm, nvm and Nix install is
  somewhere else. Tervin's answer is to ask your login shell for its own PATH and search
  that too, which is what makes the agents visible at all.
- **The asking had five seconds, and a heavy `zsh` takes longer.** Plugins, `compinit`
  rebuilding its dump and an nvm init went past the budget on a reported machine. It is
  ten seconds now — paid once per process and off the hot path, so a generous budget is
  nearly free and a tight one costs every agent you have.
- **A probe that timed out was remembered as if it had answered.** The cache could not
  express "ask me again", so one slow launch meant every lookup for the rest of that
  session ran on those four directories, and starting a fresh Thread re-read the same
  cached silence. Nothing you could do from inside the running app cleared it. A failure
  is now forgotten when you start a Thread, which is the one moment where waiting for a
  shell buys something.
- **And it said "not found on PATH", which was not what Tervin knew.** It knew the binary
  was absent from the four directories it had searched, and that it had never searched
  yours. Those are different sentences and only one of them was true. Discovery had been
  guarded against that wording since the same bug was fixed there; the launch path never
  got the guard.

### Opening Settings while no project is chosen asked for your Photo Library

- **The instruction-file search walked the home directory.** It looks below the project
  root for `AGENTS.md` and `CLAUDE.md`, and Tervin opens at your home directory when no
  project has been chosen — so it stepped into `~/Pictures`, `~/Music` and `~/Documents`,
  each of which is a permission prompt on macOS, raised by a page about agent profiles.
- **The file index had refused those folders for a year; the search next to it had never
  been told.** The rule and its list now live in one place both read, so the next walk
  that needs them cannot be written without them.
- **A project you opened yourself still works.** Someone whose repository really is under
  `~/Documents` asked for it, and one expected prompt for a directory you named is not
  the same thing as a burst about directories you did not.

### Onboarding raised prompts about Downloads and network volumes

- **The folder list resolved names by listing directories.** It offers folders an agent
  has been run in, read from Claude Code's own project list, where each entry is the
  folder's path with `/` and `.` both flattened to `-`. Resolving that is genuinely
  ambiguous, and Tervin resolved it by reading every directory along the way: one entry
  under your home directory listed the whole of it, and an entry naming a network share
  listed every share you had mounted.
- **It asks about paths now instead.** Each `-` was a `/`, a `.` or a literal `-`, so each
  is tried against one exact path and a branch that does not exist is abandoned at its
  first question. A folder five levels down asks about five paths and lists nothing.
- **Its own comment had described the fixed version all along** — "nothing is opened: this
  reads directory names and stats what they decode to". The code now does that.

### Shift and Return submitted the line instead of starting a new one

- **xterm sends the same byte for Return whether or not Shift is held**, so every program
  in a pane saw one keystroke where you had pressed two different ones. In a shell that is
  merely redundant. In an agent CLI it sends the prompt at the moment you meant to start a
  second line, and there is no way to type a paragraph.
- **It sends the escape sequence those CLIs read as a newline**, which is what Claude
  Code's `/terminal-setup` configures iTerm2 and VS Code to send. Tervin does it without
  being configured into it.
- **Nothing that submitted before stops submitting.** Return itself is untouched, `zsh`
  binds the sequence to `self-insert-unmeta` and puts a real newline in the line buffer,
  and bash's readline leaves it unbound and does nothing with it. Both were checked
  against a real shell rather than reasoned about.

## 1.0.0

Everything below shipped on 2026-08-24 and is what the installable routes now hand you.
It was written against v0.1.0, which had been the only tag since 2026-08-02, and for most
of that time each entry was true of a build from source and of nothing anyone could
download. This release is what closed that gap.

### `tervin.ps1` has been executed for the first time, and it does not close a Block

- **PowerShell's hook had shipped since the beginning without anything running it.** The
  test written for it said so in its own comment: it was "the harness for the first
  execution, not the first execution", every assertion in it was what reading the script
  suggested, and no machine here has `pwsh`. A GitHub runner does, and the first push of
  this branch ran it.
- **Two of the three signals arrived. The exit status did not.** `133;A`/`133;B` around
  the prompt and `133;C` for a command start were both observed. No exit status arrived
  for the typed command over a 45-second deadline, with the transcript ending on
  PSReadLine still redrawing the submitted line. The `133;D;0` earlier in that transcript
  belongs to the hook sourcing itself.
- **The assertion is gone rather than kept red, and that is the honesty rule rather than
  a retreat.** It asserted a capability nobody had observed. The two that were observed
  are now measurements rather than beliefs, and the third is printed to the run log so
  the day it starts arriving is visible. What is not known — whether the hook cannot
  report a status at all, or whether it needs a second prompt the harness never waited
  for — needs a `pwsh` to drive, and a fix nobody can run is worse than a written gap.
  **Until then Tervin should not claim Blocks close under PowerShell.**

### A cold start is 627 ms, and the three seconds in the middle of it were one call

- **`refreshAgents()` was inside the boot `Promise.all` and cost 3351 ms of a 4006 ms
  cold start.** Agent discovery spawns a subprocess per configured agent and probes four
  local model endpoints over HTTP; the other six startup calls in that `Promise.all` were
  all done inside 100 ms, and `Promise.all` waits for the slowest. So the first pane's
  shell was held behind a probe of things nobody had asked about yet. It is fired
  unawaited now, beside the Deck's history: nothing that opens a pane reads what it
  writes, and Settings — its only reader — already draws the state where the probe has
  not answered. Medians of nine launches of a release bundle either side, on one machine:
  **4006 ms → 627 ms**.
- **The WKWebView "crash" during startup was a misplaced log line in a dependency, not a
  crash.** `tauri-runtime-wry` emits `log::debug!("web content process terminated")`
  *outside* the closure it belongs to, so it fires once per launch when the webview is
  *built*. The handler it belongs to calls `webview.reload()` and logs `"webview
  reloaded"`, which has never appeared in any run here. Nothing was being paid twice, and
  the suspicion is retired rather than carried.
- **The login-shell PATH probe is the user's own rc files, measured.** 1050 ms median
  against 21 ms under a throwaway HOME, nine runs each under identical load. It is no
  longer on the pre-window path — the whole segment from the first Rust log line to the
  webview being built is 148 ms.

### Documentation cut to what describes the product

- **Seven paths removed**, with the checks that read them repaired rather than deleted
  wholesale: the competitive review, the handoff, both long checklists, the performance
  page, the superseded design mockup, and the whole `docs/v1/` programme — its
  specifications, research and harness. What is left is the seven documents that describe
  what the code does.
- **Two things were moved rather than lost, because a machine-checked guard read each.**
  The release and npm runbook, and the table of published artefact digests, are now in
  `CONTRIBUTING.md`; the five accepted `pnpm audit` advisories are named by id in
  `SECURITY.md` beside the entry that accepts them. A guard that reads an empty list is a
  guard that passes by finding nothing, so the rules that had no subject left were
  deleted and the rest were repointed.
- **Nineteen test files repaired, sixty-two dangling cross-references cleared.** Every
  `FILE.md §N` in the tree resolves, and the recorded exceptions list is empty for the
  first time.

### The Plan surface can actually be worked in

- **Taking the steps out deleted the only control that writes the file.** *Save to the
  file* was drawn inside the document view, and the document view is "the steps have not
  been taken out" — so the one route to a reorder removed the one route to disk, and
  every reorder after that could not reach the file however many times it was made.
- **The plan is read from the file, not from the event.** `plan_save` writes the file and
  appends no event, so `plan.proposed`'s `raw_text` is the agent's *first* proposal for
  ever — a revised, saved plan came back as the original after a restart, with *Save to
  the file* disabled because the surface and the file agreed about the wrong text. A new
  `plan_read` command answers with what the file holds, and is not `fs_read_text`, which
  is confined to the open project and correctly refuses a path under the user's home.
- **A task typed into the document becomes a step, and the two no longer fight.** The
  document-to-steps and steps-to-document effects fed each other: typing `6.` grew
  `6. 6. 6.` along the line under the reader's hands and threw the caret to the end. The
  guard is an identity comparison rather than a consumed flag, because `React.StrictMode`
  double-invokes every effect in a development build and a one-shot flag is spent by the
  first pass.
- **A way back out of the steps view, an editable document beside them, and the view a
  reader left it in remembered across restarts.**

### Things that were drawn wrong

- **Every diff line had its own horizontal scrollbar.** `overflow-x: auto` was on each
  line, so a machine set to *Show scroll bars: Always* drew a scrollbar over the text of
  every line long enough to overflow. Unified scrolls as one hunk; side-by-side is two
  independently scrolling halves, each exactly half the pane.
- **The file explorer follows the focused pane**, draws its disclosure as an inline SVG
  chevron rather than a glyph no bundled face carries, and calls the home directory `~`.
- **The top bar is the mark and the branch, in two controls.** The mark opens the palette;
  the branch opens Review, and is drawn only while the focused pane is inside the
  repository that status describes — `git_status` is confined to the project, so a pane
  that has walked out is a pane the bar knows nothing about.
- **A project change re-reads the background work.** The index walk `open_project` starts
  is a task, and nothing read the list back — so Tasks went on naming the previous
  project's index runs and never showed the new one's.

### Threads can be found and named

- **A filter over the Deck**, matching a row's title, its runtime and the directory it ran
  in, drawn only once there are five rows to narrow.
- **A Thread can be given a name of your own**, by double-clicking its title or through
  the Rename control on the row. A blank name and one past the Deck's column are refused
  with the reason rather than accepted and drawn as a gap.
- **The composer opens at six lines and grows to twenty-four**, so a plan handed off from
  the Plan surface arrives readable instead of in a three-line slot.

### The project root follows the focused pane, and every surface reads the one answer

- **Four surfaces disagreed about which project was open, and the one deciding where an
  agent wrote was the wrong one.** The pane footer read the pane's own directory; the tag,
  the explorer, the status bar and a Thread's launch directory all read
  `environment.project_root`, resolved once at startup and never revisited. The owner read
  the footer, believed it, and a Thread edited a repository nothing on screen said was
  open. That is a safety defect rather than a cosmetic one, and three of the sixteen
  reports from that session are this same fact seen from different rooms.
- **The root follows the focused pane, and resolves to the enclosing repository.** `cd
  src/` inside a project does not re-root the window at `src/` — the root is the git
  toplevel containing the pane's directory, and the directory itself only when there is no
  repository around it. Seven cases deliberately do not move it, each with a guard and a
  test: `/` and the home directory, a directory inside a worktree Tervin cut for a Thread,
  a root that is no longer a directory, a background pane's own `cd`, a remote pane, and a
  round trip that lands out of order.
- **A root that moves under a running Thread says so, and names both directories.** The
  Thread keeps the directory it started in; the move applies to the next one. The notice
  names the Thread's own directory and the new root, because naming only the new one
  leaves the reader to work out that their agent is not in it — which is the guess the
  incident was made of. It is withdrawn the moment nothing is running.
- **The composer says where a prompt is about to go, before Send.** The absolute
  directory, above the button, in a form that can be read — not only in the header once
  the Thread is already running. It is the strongest guard here and it holds even if the
  root is later got wrong again.
- **A file index walk that finishes late no longer replaces the project asked for after
  it.** A moving root makes overlapping rebuilds real: a `cd` starts a second walk while
  the startup walk is still going, and without a ticket the walk that finished last — not
  the one asked for last — installed its snapshot.

### Surfaces that say what they are, to a reader who did not write the code

- **A handoff says what it is before it says what is in it.** Pressing *Hand off* built a
  briefing and announced it as `2 file(s), 12 command(s), 0 problem(s)`, which reads as the
  output of a summariser — and `0 problem(s)` reads as a clean bill of health when it only
  means the Thread recorded no diagnostic, which is also what a Thread that never ran a
  build records. Nothing is summarised: the Thread's own record is copied. The line says
  that now, in words, and the absent case is written as an absence rather than as a zero.
  **The decision the specification asked for, made deliberately: a handoff stays a
  composer prefill and does not become a plan.** The Plan surface means one thing — a plan
  the agent proposed by calling `ExitPlanMode` — and a briefing for the *next* agent is
  not that; putting it there would make the surface mean two things and neither clearly.
  Nothing is transmitted before Send, and that is now asserted as behaviour rather than as
  a sentence: the test checks no send route was called, so a check on the wording alone
  cannot go on passing if the text were sent.
- **An empty Plan surface reads as an empty surface.** The paragraph was correct and its
  placement was not: `.empty` is a panel's missing rows, sitting where the first row would,
  and a full-screen surface has no frame to make that legible — so a true, well-written
  sentence sat in the top-left corner of a blank window at a plan's own width and read as
  content that happened to be short. `.empty-surface` centres the block; the sentence
  inside it stays left-aligned, because a 62ch measure with a ragged left edge is harder to
  read, and what needs centring is the block.
- **No control is named after the invariant it upholds.** *Fill the pane* is Tervin's own
  shorthand for a rule that is right and stays — a picker fills the pane and only a
  sequence consented to in full submits — and it had become a button label, so the control
  named the guarantee instead of the effect. Reported as "I did not know what the hell it
  meant". Every such control now says what pressing it does, and the sentence that nothing
  runs until you press Return is still beside each one. A test holds both halves.
- **The Tasks surface says where its rows came from, above the rows.** "Where the hell
  does the tasks feed from? It seems to be prepopulated with some random shit." It is not
  random and none of it could run: every sequence is a file in `.tervin/` that arrived with
  the repository, and consent is per sequence. All of that was already true and all of it
  was below the list, so it read as "Tervin found these for you". One line at the top now
  says which project committed them, that Tervin runs none of them, and which of the three
  things on the surface is the one Tervin did start.
- **A discovered runtime's dot says what was observed.** It was a bare green dot, and what
  it knows is narrower than "this works": the binary resolved somewhere Tervin can run it.
  Discovery is not evidence that an agent functions — which is the honesty rule's own
  distinction — so the dot carries the sentence rather than leaving it to the colour.
  *The setting the report described, "auto enable newly discovered agent profiles", does
  not exist.* Reading the panel was the specification's first instruction and it settles
  the finding: nothing is adopted automatically, each candidate has its own **Add profile**
  button, and the panel says so. The product already does the defensible thing.

### A control is offered only where it can act, and a refusal looks like one

- **A control that cannot show reasoning is no longer offered.** It was offered
  everywhere and answered, once pressed, that this runtime reports a count rather than
  words. The sentence was true and it was still a control that could never do what its
  label said. The question was settled by watching rather than by reading the adapter: a
  live `claude` 2.1.241 run at `--effort max` with `--include-partial-messages` produced a
  `thinking` content block, 31 `thinking_delta` events and a `signature_delta` — and every
  one of those deltas carried `"thinking": ""` and a running token estimate. The assembled
  block was empty too. So `reasoning_text` is a capability now: **Supported** for ACP
  agents, which send real thought text; **Partial** for Codex, which sends a summary of
  its reasoning rather than the whole of it; **Unsupported** for Claude Code, with the
  observation as the reason. Where it is unsupported the reason stands in the control's
  place. Where a runtime *can* send text and has not yet, the button stays — that
  distinction is the whole point of asking the runtime rather than the transcript.
- **A refusal on a Thread's timeline no longer reads like a usage update.** Asked to
  `rm -rf`, the timeline drew the refusal in the same grey as "Usage updated", so the most
  important line on the surface was the least visible. Three levels carry a tone now and
  no more — a refusal, an error, a warning — each in a colour the product already spends
  on that meaning, and each with the word beside it so a reader without colour gets it
  too. **What is deliberately not done is read the sentence.** An agent that declines in
  prose produces an ordinary message and stays grey, because a classifier that reads "not
  going to run" would read "not going to run the slow variant" the same way. What Tervin
  knows is when a *gate* refused, and that is the row it makes loud.
- **The inspector toggle says why it will not act, where it was pressed.** Refusing is
  correct — the Agents surface *is* the Thread — and the reason was reachable two ways
  that both miss the moment: a `title` needs a hover from somebody who has already decided
  to press, and the notice is a dismissable row that may have been scrolled past or
  cleared. From outside, that is "show inspector does nothing". The sentence now arrives
  with the press, names which of the two refusals is in force, is announced as the
  control's own description, and is taken back when the reason stops holding.
- **A Thread that a restart cut off stays on the Deck instead of vanishing.** It cannot
  come back: a Thread holds a live agent process launched as a child of the window, and
  the daemon that keeps pseudo-terminals alive does not cover it. That was established
  before anything was built rather than assumed. What was wrong was the silence — the
  session snapshot recorded no Threads at all, so a restart lost them without a trace. It
  records the unfinished ones now, and each comes back as a row saying it did not survive
  the restart and what it was doing when the window closed. Not "failed": it did not fail,
  and the difference is what tells a reader whether to look for a mistake or simply start
  again. Same rule `pane://supervisor-lost` already gets right for a pane.

### Resizing that tracks the pointer, and a file tree that reads like one

- **A divider follows your pointer, and comes back to it after hitting a stop.** The drag
  sent *increments* and both ends clamp, so every pixel spent past a stop was discarded by
  the layout and kept by the pointer: a divider dragged into the edge and back finished
  offset by exactly that travel and stayed offset for the rest of the gesture. Reported as
  "resizing split panes is horrible and I have no control, it jumps to different sizes".
  Positions are now absolute — each move recomputes the boundary from where the pointer
  actually is — so a clamp costs only the frames it happens on.
- **The file explorer column resizes.** It had a draggable edge the whole time and the
  drag went nowhere: the handler read the column's width out of the render that started
  the gesture, so every move recomputed `widthWhenTheDragStarted + oneFrame` and the edge
  twitched around its starting size however far the pointer travelled. Both handles are
  one implementation now, `ui/src/lib/drag.ts`, which takes pointer capture — so a drag
  that leaves the window still ends — and hands back a position rather than a change.
- **The tree is a tree rather than a table of records.** A row was 41.68px, which is
  fifteen entries in a full-height column and mostly air; it is 20.68px and thirty now.
  The hairline under every row is gone, because it ran the full width of the column and
  therefore straight across the indentation, which is the only thing carrying the
  hierarchy. Monochrome folder and file marks in the row's own ink — three shapes, not one
  per language, because the name beside them already says `.rs` while an empty directory
  draws no disclosure triangle and the folder is the only mark that it is one. The *Open*
  button on a markdown row appears on hover, focus or selection instead of standing as a
  second column of controls down the panel.
- **What is not covered.** The e2e drag dispatches pointer events into a real window with
  real layout; it is not operating-system input, because the WebDriver plugin this suite
  runs on synthesises `mousedown` rather than `pointerdown`. That a trackpad press reaches
  the handle at all, and that a drag continuing outside the window keeps receiving events,
  stay in `docs/MANUAL-TEST.md`.

### zellij sessions take four actions, and a `layout.kdl` opens as tabs

- **From a pane Tervin opened onto a zellij session, the command palette carries zellij's
  own verbs to it**: New tab, New pane, Rename tab, and a Go to tab row per tab the session
  reports. Each is one `zellij action` against that session and nothing else — the line is
  rendered by the host from the argv it will run, put to Tervin Rules on that line, and
  never composed from what the pane is showing, so what is judged is what happens. Rename
  asks for the name in the palette itself, the query box becoming the answer box, because
  zellij renames the *focused* tab and its CLI offers no rename-by-target. The rows read
  the session off the pane's own launch details, so they are there for a session opened
  from Connections and not for one you reached by typing `zellij attach` yourself — the
  capability note says which, because Tervin cannot see a session name in a pane's output
  and will not guess one. They are the palette's one set of rows that act on a press: a
  zellij pane has no prompt for a line to land at, so the consent moves earlier and covers
  the whole of the one command that is sent. `crates/session-manager/tests/zellij.rs`
  round-trips every verb against a real zellij 0.44.3 session it stands up itself, isolated
  to its own temporary directory; `palette.zellij.dom.test.tsx` holds the refusals — a
  denial, a request answered Deny, an edited command line a verb cannot honour, a word from
  the host this build has no case for, and a line the host could not render each send
  nothing — and the approval that arrives from the macOS banner instead of the sheet.
- **A `zellij action` classifies as low risk and no shipped rule names zellij**, so that
  gate usually says yes, and an allowed row leaves no record: Tervin writes audit rows for
  an unattended actor and not for a person pressing a button. What is recorded is a
  decision somebody took, when a request is held and answered.
- **A tab name is part of the line Tervin Rules reads.** Renaming a tab to something like
  `git push --force` raises the approval sheet under the shipped "Force push" rule, showing
  that rule's sentence about remotes over an action that talks to a local socket. Matching
  inside a quoted argument is deliberate — `sh -c 'git push --force'` has to be caught the
  same way — and it fails towards asking, so the rename box now says the name becomes part
  of the command line before you type one.
- **A zellij `layout.kdl` imports as tabs and splits.** Connections → Launch
  configurations → Import a zellij layout… reads the file — starting no zellij, and
  needing none installed — and opens the layout's tabs, its nesting and roughly its
  fractions as Tervin's own panes, in the directories it names, with a command a pane
  carries typed at that pane's prompt and never submitted. A size in rows is an equal
  share with a note saying why, because rows measure the terminal the layout was written
  on. Plugin panes, floating panes, stacks, `edit=` and everything else Tervin has nowhere
  to put are named in a sentence each rather than dropped, and a file that is not a layout
  is refused in one sentence naming the file, saying where the parser stopped, and ending
  "Nothing was imported."
- **What is not built is zellij's bound and not Tervin's, and the capability note says
  whose it is.** zellij has no control-mode equivalent — no machine-readable protocol that
  streams pane output and layout events the way `tmux -C` does — so a zellij session's
  tabs cannot become Tervin tabs until zellij ships one. Connections shows that note
  verbatim; where no zellij resolved, the reason distinguishes "it is not installed" from
  "your login shell did not answer" and asks for the thing that would change the answer,
  rather than collapsing the two into an install instruction the user may already have
  followed.

### Tervin can be driven from outside itself, through the same gate as everything inside

- **`tervin ctl` is a socket beside the daemon's, and it is off until you turn it on.**
  Four verbs, one JSON object per line over `ctl.sock`: list panes, read a Block, send text,
  open a tab. Send text is a bare fill through the same door every picker uses — it appends
  nothing, and a return anywhere in the payload is refused whole rather than quietly
  stripped, because a caller that meant to submit should have to say so. `--submit` is the
  one verb that runs anything, and it reaches Tervin Rules as an *external tool* rather than
  as you: the audit reads `external tool "tervin ctl"`, an allowed line runs, a denied one
  comes back carrying the reason, and a line that would raise an approval sheet resolves
  denied on the spot instead of leaving a request nobody in the window asked about. Both
  audit rows are written for every mutating verb. Settings → Bridge draws its checkbox from
  the running status alone and shows the socket path only while something is listening.
  `external_control.rs` drives all of it over a real Unix socket against real `/bin/sh`
  panes — `the_ctl_socket_does_not_exist_until_the_setting_turns_it_on` and
  `a_denied_submit_is_actually_denied_and_lands_in_the_audit_log` are the two claims worth
  reading first. The gate is the point of the surface rather than an apology for it.
- **AppleScript gets a dictionary, and it has no `do script`.** `Tervin.sdef` declares a new
  tab, a workflow run and three read-only properties, each routed through the same code path,
  the same containment and the same two audit rows as the socket verbs, with the actor
  rendered as AppleScript. There is deliberately no verb that runs a shell command: that is
  an unattributed, ungated shell, and it is the half of macOS scripting this refuses.
  Running a workflow resolves a name against the project's own `.tervin/` — found by exact
  name, refused by name on a miss, refused rather than chosen between when two files claim
  one name — and claims only that it asked the window to open that workflow's consent
  surface, because whether a surface appeared is the window's to know and not the verb's;
  the Settings row, the module and the manual script all say that same sentence. The
  window's half is wired and asserted in `ui/src/app.scripting.dom.test.tsx`, which drives
  the listener with the payload the host emits and checks the named workflow's lines are on
  screen with nothing submitted to reach them. `scripting_dictionary.rs` validates the file against Apple's
  own grammar and cross-checks every verb and property against the Rust registrations in
  both directions, so a dictionary entry with nothing behind it fails the build.
- **Blocks over SSH are proven against a real sshd rather than described.** The suite now
  stands up a real sshd on a probed loopback port, with throwaway keys and config in a
  temporary directory, killed when the fixture drops; a machine without sshd skips instead
  of going red. A real PTY then runs the exact `ssh` argument list Tervin builds, into a
  login zsh carrying the real shell hook, and two Blocks close over that connection with the
  real exit codes and the far host's own name on them, which is the claim
  `a_block_forms_at_a_prompt_reached_over_a_real_ssh_connection` makes: the marker crossed a
  real wire rather than a loopback the scanner correctly folded into "local".
  What is left for a person is a genuinely foreign host and a container, and
  `docs/MANUAL-TEST.md` now says that rather than "nobody has run this end to end".
- **One input box, with the route always visible and never guessed.** The Thread composer
  carries an Agent and a Terminal setting side by side, resting at Agent on every mount and
  moved only by you, with ⌘I bound in the composer's own scope through the same keymap as
  every other binding — the route is the composer's own state, so the key works exactly
  where the change can be seen and nowhere else. Routed at Terminal it writes to the pane
  through the pickers' one door, appending nothing, and refuses several lines whole with a
  stated reason. Nothing routes itself: prose promoted
  into your prompt would inherit consent nobody gave, and a command guessed into an agent's
  turn is the rule about sending what you did not attach, broken by a heuristic.
  `docs/UNIVERSAL-INPUT.md` is that argument written down before the box was built, and the
  built box matches it. The test watches the byte boundary rather than the screen —
  `a_line_routed_at_the_terminal_fills_the_prompt_and_never_carries_a_return`.
- **Port forwards are one control per stanza, and file transfer stays a note.**
  `LocalForward`, `RemoteForward` and `DynamicForward` now accumulate per host alias rather
  than taking the first and dropping the rest, one invocation shape is shared by the app and
  its test, and Connections gains a Start/Stop per stanza — per stanza and not per line,
  because `ssh -N` offers no per-line selectivity to claim — backed by a real child process
  whose status is read rather than assumed. Real connections prove it twice: bytes crossing
  an `-L` tunnel with the port closing when it is killed, and a forward declared only in
  your config opening with no flag on the command line. File transfer stays **`Partial`**,
  and its note is the whole answer: Tervin launches your own `ssh` and does not transfer
  files; use `sftp` or `scp`, which obey the same config. No transfer path was built without
  a fixture that could prove one.
- **The memory row was measured before anything was cut, and the number is small.** Two
  xterm addons — search, and inline images — now load at first use instead of at every
  pane's mount, and that took a consistent 2.5 MiB off the idle web content process across
  five launches a side on the same harness, medians 102.2 down to 99.5 MiB, with the loaded
  medians unchanged inside a spread wider than the move. `docs/PERFORMANCE.md` carries both
  tables and still says plainly that Tervin loses the memory row to Terminal.app by roughly
  two to one; the renderer rewrite that would close it stays refused, so that row is the
  price of the rest of Tervin, paid knowingly.
- **The plugin question has an answer on record.** `docs/EXTENSIBILITY.md` names the four
  routes that already exist — gated triggers, a project's own `.tervin/` behind its build
  guard, agents as ordinary processes, and now the socket and the dictionary above — weighs
  what the other terminals ship, and lands somewhere rather than nowhere: in-process plugins
  refused permanently, a sandboxed out-of-process API no-for-now with a written bar for
  revisiting it, and growth through more gated verbs instead. `docs/COMPETITIVE-SPEC.md`
  gained the refusal entry that absence had been missing.

### tmux control mode, a program's own progress number, and keys that go two deep

- **Attaching to a `tmux -CC` session renders its windows as tabs and its panes as splits.**
  Typing reaches the session, output streams back, and detaching leaves everything running
  for the next attach. This is stage one, the capability is **`Partial`**, and it says which
  half in its own words rather than in a summary of them: *"Not yet: creating or moving tmux
  windows from Tervin, Block capture in control-mode panes, exact split geometry, zellij,
  and flow control beyond pipe backpressure."* A window rename follows tmux unless you have
  pinned the tab's title, and control-mode panes are left out of session-restore snapshots
  with the reason recorded. When control mode ends — `%exit`, or the pipe closing — the panes
  are told that and nothing more: no process end was observed, so none is claimed, which is
  the distinction `pane://supervisor-lost` already exists for. Driven against the tmux this
  machine actually runs; an earlier untracked attempt claimed a different version, and
  running the real one disproved it immediately, because an unquoted format string parses as
  a tmux comment and the window and pane listings had therefore never worked.
- **A program's own progress number reaches the Block row and the tab without being
  flattened.** OSC 9;4 is parsed in the scanner the way everything else there is —
  non-destructively — and the shape it parses into carries the honesty rule: a stated
  percentage is kept verbatim and a number outside the range is refused rather than clamped
  into looking valid, and the indeterminate state carries no field a bar could be drawn from,
  which is the rule a task's progress already followed. The sub-command has to be exactly
  four, so the plain OSC 9 notification text other terminals emit keeps parsing as it did. A
  real PTY drives real emitted sequences. The daemon protocol moved a version for the new
  chunk metadata, and both directions of a version-skew handshake are tested against a
  literal older peer.
- **A keybinding can now be two chords, carry an argument, or emit bytes.** The keymap stays
  one data table rather than growing a second dispatch idiom: two-chord sequences with a
  ceiling of two, reasoned where the constant is; a catalog of actions that take an argument;
  per-binding fall-through, so a bound keystroke can still visibly reach the program in the
  pane; and your own bindings layered over the stock table. A half-typed sequence shows its
  pending prefix on the status rail. `runAction` still returns a bool and only a handled
  action calls `preventDefault`, which is what keeps `vim` and `emacs` usable —
  `the_second_key_of_a_broken_sequence_reaches_the_terminal` is the pin on it. Emitting bytes
  is the one new send path, and its unescaper is enumerated: anything outside the enumeration
  is refused in a sentence, and nothing on that path appends a carriage return, so a binding
  that submits a line is one whose author typed the return themselves.
- **Selecting from the keyboard was investigated instead of built twice.** Ghostty's own
  documentation says its selection action does nothing without a mouse-made selection to
  extend, and Tervin's modal vi scrollback mode starts, extends and yanks a selection with no
  mouse involved — so on this row Tervin already does more rather than less. Recorded in
  `docs/COMPETITIVE-SPEC.md` rather than rebuilt.
- **Scrollback is a Settings row, with both of its bounds reasoned.** A floor of 1,000 rows,
  because one verbose command already prints hundreds and a buffer smaller than that has
  discarded the start of the output somebody scrolled up to read; a ceiling of 100,000,
  because xterm keeps three 32-bit words per cell, so a pane filling that ceiling holds on
  the order of ninety megabytes — per pane, and Find in terminal walks all of it.
  Consumption is proven by behaviour rather than by the setting being stored: a real xterm
  wired to the real Settings panel through the store is fed a marker row, has the slider
  dragged to the floor through the DOM, is fed thousands more rows, and the marker provably
  falls out of the buffer.
- **A `.terminal` file imports, a Unicode picker inserts at the cursor, and a palette can
  come from an image.** The `.terminal` reader decodes real archived colours and answers the
  colour-space question from real data rather than assuming an answer: explicit sRGB imports
  exactly, device RGB — which is what every stock profile on this machine actually stores —
  reads as sRGB with a note saying so, and generic RGB, catalog colours and translucent
  colours are each refused by name rather than silently misread. Six fixtures are committed,
  two of them real stock profiles. The picker is on ⇧⌘U — deliberately not the system
  character viewer's own chord, which taking would have put Tervin in front of a control
  the OS already offers — and is a curated, size-budgeted table of codepoints inserted
  through the same door as every other fill, with no return appended. Theme generation
  quantizes an image by hue role and then raises lightness until every slot a program can
  pick clears the contrast bar on both chromes' wells; the well itself stays chrome-owned
  and darkest, untouched by the generator.

### Tervin can check whether a newer version exists, once you say it may

- **Off until you turn it on, and the refusal is on the Rust side of the boundary.**
  Settings → About gains the version line, a consent toggle that is off by default and
  reverts if the write fails, and a **Check now** button that is disabled with a reason
  beside it until you consent. The check reads that stored answer itself, before any HTTP
  client exists, rather than trusting the window to have asked — the toggle is a
  convenience, and a webview that was buggy or worse cannot reach around the gate. The
  page could not make the call in any case: the content policy pins outbound requests to
  the app's own origin, and loosening it for one request would hand the same reach to
  everything else. Absent means off, and nothing writes a default row, so "off" and "never
  asked" stay distinguishable in the database while behaving identically. `update_check.rs`
  stands up a real listener and proves the unconsented state opens no connection at all.
- **One `GET`, and nothing is ever downloaded.** The check asks this repository's latest
  release and composes "vX.Y.Z is available, you run vA.B.C" with the upgrade command for
  the route this copy actually came through — Homebrew only when the executable's own path
  runs through a Cellar, and otherwise the plain admission that the route cannot be told,
  with all of them listed. A reply it cannot read is a failed check that names what is
  unknown, never "up to date". There is no code in that module that writes a file at all: an
  unsigned application replacing itself is a security decision nobody made, and the module is
  shaped so it cannot drift into making one. The enumeration of outbound calls names this
  one and fails the build if the list grows, and onboarding's privacy paragraph adds it as
  the fourth place Tervin opens a connection — the only destination on that list Tervin
  chose rather than you, so it is named with its condition in the same breath.

### The npm publish is one guarded command

- **`packaging/publish-npm.sh` is the publish**, and the bare command is the rehearsal:
  it runs `check-manifest.js`, reads the four version-bearing files live, compares every
  digest in `manifest.json` against the release's own `SHA256SUMS.txt` fetched from the
  URL the manifest names, requires `npm whoami` to answer, and holds the packed file list
  to exactly the four the package promises — then runs `npm publish --dry-run` and stops.
  Only `--for-real` sends anything, after rerunning all of it, and it must be the only
  mode on the line: `--dry-run --for-real` in either order exits 2 rather than letting
  argument order decide, because a command recalled from history and appended to still
  reads as the rehearsal it was. Each refusal is driven on scratch trees in
  `ui/src/design/docs-consistency.test.ts`, with `curl` and `npm` stubbed on `PATH` as
  the only two reaches outward; on this tree the command refuses today, naming
  `CHANGELOG.md`'s `## Unreleased` entries, which is the publish order enforced rather
  than described. `CONTRIBUTING.md` § Releasing names the one command.
  That suite is the only thing in the repository that runs the script — never with
  `--for-real`, and its one run on the real tree with the real `PATH` is the refusal
  above, which arrives before the script's first reach outward. No automation runs it at
  all.

### The binary documents itself: tervin(1) and shell completions

- **`tervin man` and `tervin completions zsh|bash|fish` are new words**, answered like
  `daemon` before any window exists, and rendered from the same table in
  `crates/tervin-app/src/cli.rs` the parser matches on — so the manual page, the three
  completion scripts and the usage text cannot name a word the binary does not answer.
  `tests/man_and_completions.rs` drives every table word through the real binary, loads
  the completions in a real zsh, bash and fish, renders the roff under a real `mandoc`,
  and fails by name when a verb is added to the table or the parser alone. The Homebrew
  formula installs `man1/tervin.1` and all three completion files by running the freshly
  built binary during its install step — guarded on the source file that implements the
  words, because a tag that predates them opens the workspace instead of answering. The
  `curl` installer prints the same commands with the in-bundle path. The tap delivers
  these only after the next release regenerates `Formula/tervin.rb` from a tag that
  carries the words; v0.1.0's binary has none of them.

### The Homebrew formula route was run as a route, and it found two things

- **The public route fails today at `npm ci`, after the whole toolchain download.**
  `brew tap … && brew install --formula tervin` from the real tap on GitHub, 2026-08-19,
  Homebrew 6.0.17: the tap cloned, 25 build dependencies poured — node 26.7.0, rust 1.97.1,
  llvm 22.1.8 at 1.9GB among them — and the build stopped on the formula's own first line
  with the same `EUSAGE` the extracted-tag run recorded. The tap serves `Formula/tervin.rb`
  as `main` has it, and the pnpm repair sits on this branch, so the route delivers only
  after this branch lands on `main`. The same run then proved the repaired formula through
  Homebrew itself, from the same tap name pointed at this checkout: pnpm honoured the
  pinned `10.32.1` inside the sandbox, the v0.1.0 tag built in 7 minutes, the `bin/tervin`
  shim resolved on `PATH`, and `daemon status` through it reached a binary that opened the
  workspace rather than answering — the exact prediction the README's route table makes
  for that version. The run was then
  uninstalled, untapped and diffed clean against a pre-run listing.
- **Homebrew 6 refuses an untrusted third-party tap outright, with no interactive
  prompt** — *"Refusing to load formula … from untrusted tap"*, on a real PTY as much as
  in a script. Every offer of the route — README, the release notes `release.yml` writes,
  the `setup-distribution.sh` checklist — now carries `brew trust quintinbotes/tervin`
  between the tap and the install, and a rule in `ui/src/design/docs-consistency.test.ts`
  fails on an offer without it.

### A file explorer column, opened by a chord and reading git's own ignore rules

- **⇧⌘E opens and closes the explorer column.** It joins the one binding table, so the
  command palette and the keyboard reference pick it up rather than each declaring a row of
  their own. Revealing switches to the terminal surface first — nobody can see a column
  arrive on a surface they are not looking at — and hiding does not switch, the same
  asymmetry broadcast already has. Before this the column was reachable only through a
  Settings checkbox, which is a mouse route to a piece of chrome in a keyboard-first product.
- **The tree reads git's own ignore rules, and offers you the ignored rows rather than
  hiding them.** The walk the index does is tuned for completion and is not what `git`
  answers, so the explorer now asks git's matcher about each child by name, rooted at the
  repository, which is what makes `target/` exclude `target/debug` the way git does. The
  verdict travels per entry instead of being filtered away in Rust, so an **Ignored** button
  beside **Dotfiles** can draw them in the muted ink without a second round trip, and the
  choice persists. Anything the matcher cannot read is answered "not ignored" rather than
  guessed at.
- **A directory is read when you open it.** Expanding reads only the directory you clicked,
  collapsing takes its whole subtree off screen, reopening replays what was already read
  rather than reading again, and refresh drops the cache —
  `expanding_a_directory_reads_that_directory_and_draws_its_children_indented` and the three
  claims beside it, which the flat-listing test could not exercise and a green suite was
  therefore not checking.
- **Selecting a file fills the pane and does not run it**, which is the picker rule
  unchanged: the explorer writes through the one door and appends no return.

### A release starts when the version changes, not when a build passes

- **`main` tags itself when the workspace version moves**, and only then.
  `.github/workflows/tag-on-version-change.yml` waits for CI to succeed on a push to
  `main`, checks that `Cargo.toml`, `tauri.conf.json` and `package.json` say one number,
  and pushes `v<version>` if no tag names it yet — which is what `release.yml` has always
  reacted to. A version nobody edited finds its tag already there and stops.
- The reason it is not "tag every green build" is that **one tag publishes to npm, and an
  npm version number is never reusable** — `npm unpublish` frees the name, not the number.
  Tagging eagerly does not produce noise, it burns versions and ships releases nobody
  decided to make.
- The tag lands on **the commit CI actually tested**, not on whatever `main` points at by
  the time the event arrives, and a run from a fork or a pull request cannot reach the
  job at all.
- **Nobody has watched it run.** It cannot be observed until it is pushed and a version
  actually moves; `docs/TESTING.md` says so beside the seven guards that are asserted.

### Tabs have a bell, a close, a title and an order

- **⌘↑ and ⌘↓ move between commands** rather than scrolling ten lines. They walk the
  prompt marks a pane already registers, stop at either end instead of wrapping, and a
  pane with no shell integration says so rather than looking dead.
- A **bell** marks the pane and its tab, as a 180ms inset hairline that does not reflow
  the grid. The sound is synthesised rather than shipped as an asset and is **off by
  default**, because a shell rings on every ambiguous completion.
- **⇧⌘W closes a tab**, and the confirmation says only what was observed. Tervin has no
  process table, so the question it can answer is whether the pane would have *seen* a
  command start: observed, not observed with the pane's own reason, or no shell at all.
  With nothing to report there is no dialog, because a confirmation that always appears
  is one people learn to dismiss unread.
- **Titles come from OSC 0/2**, de-duplicated because zsh rewrites the title before every
  prompt; double-click renames and pins a tab, and clearing the name unpins it.
- **Reorder with ⌥⌘← / ⌥⌘→ or by dragging**, on all four strip positions. The chords carry
  ⌥ because bare ⌘← / ⌘→ are line-start and line-end in every readline shell.
- **An OSC 52 clipboard read is refused out loud.** It used to look like a sequence Tervin
  had not understood while the program waited for a reply nobody had been told about.
  There is deliberately no field anywhere that could become one. A clipboard *write* asks,
  per pane and per host, and "always allow" is per host rather than global.

### A pane can move without ending its shell

- **⌥⌘T moves the focused pane into a tab of its own** and the pane keeps running: same
  terminal, same scrollback, same process. Detaching to a separate *window* stays out, and
  the reason sits in the capability file rather than in a control that does nothing.
- **⇧⌘T duplicates the pane you are in.** It used to copy four fields, so duplicating an
  `ssh prod` pane silently opened a local login shell wearing the label "Shell".
- **Option-click expands the selection** to the smart-selection kind under the pointer,
  else the word, else the line — and the context menu names what it found, because a
  modifier that silently does something different is a silent disabled control.
- **nushell and PowerShell have hooks now.** nushell already emits OSC 133 and OSC 7 on
  its own, so Tervin's hook supplies the one missing signal and nothing else. Both are
  reported as `Partial` with the missing part named, not as supported.
- **`agents.toml` and `mcp.json` are watched**, and a half-typed save costs nothing: a
  parse failure on reload leaves the profiles that were working in place. A reload cannot
  change a running agent session and the copy says so rather than levelling the two.
- **Named connections**, stored as an id, a label, a kind and a directory. No host, user,
  port or credential is copied — `ssh` re-reads the same config, and a copy taken at save
  time diverges the moment a `Match` block applies. A directory is refused for the kinds
  that would ignore it, with a sentence saying what to do instead.

### Scrollback you can move a cursor over, and input you can send to every pane

- **⇧⌘Space turns on a vi cursor over scrollback**: `h j k l`, `0 ^ $`, `w b`, `gg G`,
  `v V`, `y`, `/ n N`, Escape. A strip names the mode, the line, the selection and the
  keys. It ends by itself the instant the pane stops holding the keyboard, and anything
  carrying a modifier still reaches the shell.
- **⌥⌘B fans typing out to every pane in the tab**, with a strip on each member and a
  count that shrinks when a shell exits. Switching it on states what the interface cannot
  show: the keystrokes leave the pane, **nothing gates them**, and a paste confirmed once
  in the focused pane is sent to every member.
- **A scrolled-behind indicator**, not a scroll lock. xterm already holds a scrolled-up
  viewport and snaps back on input, so there was no lock to build; what there was is a
  React render per output line, now coalesced into one frame.
- **Paste history** — a ring of what crossed Tervin at a paste, a copy, and the context
  menu. It is **narrower than a clipboard manager** and says so in four places: macOS keeps
  no clipboard history for an application to read, and Tervin does not poll the pasteboard
  to fake one. Cleared on quit, by a module that has no way to write to disk at all.
- **A note on a Block, and on a range of its output.** A Block's output is written once
  and never rewritten, so "lines 2 to 4" still means the same text next month. The same
  anchor does not exist for live scrollback, and storing a row index there anyway is
  refused in writing rather than shipped as the version that is quietly wrong.
- **Multi-cursor input is refused**, with the trade written down: a second caret means
  replacing the composer's textarea, which costs IME composition, dead keys, spellcheck,
  the platform's undo, VoiceOver and `@path` completion.

### Themes you can edit, profiles you can save, and a hotkey the OS answered

- **Inactive panes can dim**, capped at 0.5 because the layer covers the bell's hairline.
- **A theme editor** with a contrast report derived from the stylesheet rather than
  hand-copied, split into three groups with different thresholds — one AA threshold flags
  every terminal palette ever published, and a warning that is always on is not a warning.
  Save is never disabled by it. Importing narrows by *shape*: point it at an SSH key and
  the error names the file and never its contents.
- **Follow the system's light/dark setting.** The main window no longer pins its theme,
  which is what made the toggle a real control rather than one that does nothing; the
  native title bar and menus now follow the OS whether the toggle is on or off.
- **Terminal profiles and launch configurations.** A profile leaves `program` absent for
  a login shell rather than freezing today's `$SHELL`, arguments named against no program
  are refused at save, and a launch configuration can type a command at the pane's first
  prompt — and reports that it did not, rather than typing blind, if no prompt arrives.
- **A global hotkey.** Settings says **"registered with the system"**, never "working":
  the OS accepting a chord is not proof a keystroke arrives, and nothing on either side of
  that boundary can observe it. The panel asks the host rather than reading what is stored.
- **Window opacity and background blur are refused**, in the design document, in the
  competitive spec and in Settings' own row, which renders no control rather than a
  disabled one. Both are one compile-time switch on macOS, so this is a refusal rather
  than a gap.

### Every keybinding is editable, and the interface stopped naming chords that do nothing

- **A Keyboard section in Settings**, grouped by scope, every action with a Record button.
  Only overrides are stored, so a row you never touched follows a default that changes.
- **A conflict names its rival** — "⌘J is Jump to a directory" — and taking the chord
  unbinds the loser in one write, so the state the dialog says is not stored cannot be
  stored by the write meant to prevent it.
- **A bare or shift-only chord is refused** in terminal scope and named; a Control chord
  is allowed and warned about, naming the nine readline and tty keys it takes. Telling
  someone what they are taking is the constraint, not stopping them.
- **A hint bar** (off by default) and a **reference sheet on ⌘/**, both built from the
  keymap in force. Every chord the interface displays is now a lookup by action id, and
  **six of the literals it replaced were wrong** the day they were written — a zoom chord
  for an action bound elsewhere, two written in an order the formatter never emits, and
  three in the About list naming other actions' keys.
- **A table of chords is not a table of features.** Every action records whether anything
  answers its keystroke, and five reach nothing: the sheet prints the reason rather than
  dropping the row. `agent.approve` was the expensive one — it consumed the key, switched
  surface behind the approval sheet, and left the request unanswered with nothing said.

### Completion comes from your own shell, and guesses nothing

- **⌘E asks the shell you actually use** what completes the line, in the pane's own
  directory: zsh's compsys driven on a pty, fish's `complete --do-complete`, or bash's own
  completion entry point derived from PATH. A private tool with its own completion spec
  works for free; a tool with none is reported as having none.
- **Tab is untouched**, for the third time in this keymap's history. Accepting a candidate
  types the missing characters and does not run anything.
- The answer is a value with a **support level on it**, not an array, so "your shell had
  nothing for this" cannot be drawn as an ordinary empty list. On stock macOS, bash answers
  `git checkout ` as `Partial` with the reason and what still works.
- **A shell Tervin cannot drive says so once, by name**, in Settings rather than as a
  message per keystroke, and says that path and command-history completion are unaffected.
  zsh, bash and fish render no row at all: a row reading "supported" would be a capability
  claimed from configuration.
- **`--help` parsing exists and is off**, and the off state is what is tested. Turned on,
  it runs only after the shell has answered with nothing, only for a flag, and only
  `<program> --help` — never `-h`, which is `--human-readable` on `df`, `du` and `ls`, and
  never any word the user typed. Bounded at one second and 128 KB per stream, because BSD
  `yes --help` prints forever.
- The approach was **checked against a real zsh 5.9 before it was built**, which is where
  the pager prompt, the `^T` race against the line discipline, and the column packing came
  from; each of those fails silently and looks exactly like a shell with no completions.

### The line you typed, as the classifier reads it

- A strip above the completion menu shows **what has already been typed**: how many
  commands, each program with its arguments in the order they were written, its tier, and
  the classifier's own sentence.
- It ends in the word **observed**, and the word is read off the assessment rather than
  written into the component. Tervin can see a line typed at a prompt and cannot stop it;
  the bytes go to a pty and the shell runs them.
- **One parser, not two.** The strip reaches the same assessment the gate would, proved by
  comparing it against the gate rather than against its neighbour — which is how the
  `curl … | sh` shape was found reading as two muted low chips on the one surface built to
  say otherwise.
- **Aliases are expanded first**, or the tier would be the tier of a word. A shell
  *function* is not an alias and expands to nothing, so it is reported as Moderate with the
  reason on its own row; an alias table that could not be read says so in the words
  Settings already uses; a zsh global alias is named and its value shown, with the tiers
  stated as having been read without it.

### Blocks over SSH and inside nested shells

- **A pane says when it stops forming Blocks, and why.** `ssh build-server` used to end
  Blocks with no error and no empty state — the surface that was the reason to use Tervin
  quietly became a scrollback pane. The decision is made about the command line the shell
  reported, never about an absence of bytes, and it is withdrawn by evidence: a prompt mark
  from the far side, or a Block that actually formed.
- **The hook can be installed on the other side**, shown in full before a byte is sent and
  typed into the connection you are already sitting at. No second connection, no
  ControlMaster, no cached credential. It reaches `docker exec` too.
- **`ssh -t -o SendEnv=LC_TERVIN`** is the one thing that crosses to a remote host, and it
  is the whole exception to "nothing you did not attach is ever sent": `TERM_PROGRAM` does
  not survive an `ssh` hop, so a hook installed there would return on its first line
  forever. `docker exec`, `kubectl exec` and a hand-typed `ssh` are given nothing.
- **Which second shells lose the hook was measured**, not reasoned about, and recorded as
  inherited, lost with a note, or unobserved with a note. A local subshell is offered one
  line naming a file on *this* disk.
- **History can be narrowed to one machine**, once there are two, and a Block row carries
  its host when it is not local.
- **Nobody has run the join.** No test opens an SSH connection and nothing starts a
  container or a cluster; the classification is tested as text and the install against a
  local filesystem standing in for a remote one.

### A project's own `.tervin/`, and nothing in it runs until you say so

- Opening a project **lists what a cloned repository's `.tervin/` holds** — workflows,
  notebooks, saved commands, layouts — and runs none of it. Consent is recorded against a
  digest of the directory's own bytes, so a `git pull` that rewrote a workflow reads as
  stale rather than as approved.
- **Workflows** parse Warp's published format field for field, plus a `steps:` form for
  the multi-step case that format cannot express. Every command line is shown unrendered
  and holes-and-all before it runs: a row saying "2 steps" would be asking someone to
  approve a number.
- **Each step goes through Tervin Rules** and the run stops at the first step that does not
  succeed. A pane Tervin cannot observe is refused by name, re-checked before every step,
  and any approval the run raised is denied on the way out.
- **A notebook's output is never written into the file.** `.tervin/` is committed, and
  output carries tokens, hostnames and home directories; a run leaves a reference that
  resolves through the Blocks store instead, distinct from a reference this machine has
  never had.
- **Export writes the committed bytes verbatim** rather than re-serialising somebody's
  comments and key order away. Neither surface says share, link, publish or cloud anywhere,
  and a test asserts it across every rendered string.
- `commands.toml` and `layouts/*.json` are **listed and adopted by nothing**, which is
  recorded rather than left to be discovered.

### Triggers watch a pane's output

- **A regex over every line a pane produces**, matched after Tervin's own markers are
  stripped and outside the alternate screen, so a trigger cannot see Tervin's sequences or
  fire inside vim. Watching a pane costs throughput, measurably: plain build output that
  matches nothing goes from 655 MiB/s with no triggers to 218 MiB/s with fifty, about a
  third of what a pane with no triggers pays. Almost all of that is the first trigger —
  ten to fifty is a further 7%, because fifty patterns are one pass over the line rather
  than fifty. `docs/PERFORMANCE.md` has the corpora and the limits that are still real.
- **notify** puts one line in the rail per match. **capture** annotates the finished Block,
  findable by the trigger's name in search.
- **run** is dispatched **through Tervin Rules like any other command**, with the trigger
  itself as the actor so a denial is attributed to it rather than to you or to an agent.
  It **waits for the Block to close**: a match lands mid-command, and Tervin has no
  foreground-process knowledge beyond what a shell's hook reports.
- **start_thread** attaches the finished Block's output, cut at 64 KiB and stated in the
  prompt, and gets a worktree of its own. A hit with no Block refuses by name rather than
  attaching something smaller under the same label.
- **highlight is accepted, stored, and performed nowhere** — marked *(not performed)*
  everywhere the action is shown, because decorating a live pane means owning a marker's
  position through reflow and the alternate screen. It stays in the vocabulary so a
  project file naming it is read rather than silently dropped.
- A project's triggers are held back from `run` and `start_thread` until consent, re-asked
  rather than cached, and a withheld match names the reason and the panel to open. **When a
  trigger last fired is in memory only** and does not survive a restart.

### One search across Blocks, prompts, files, commits and live panes

- **⇧⌘F queries every source at once.** A source that cannot answer **says so by name**
  instead of returning zero rows that read as "nothing matched" — outside a repository,
  commits say so, and sessions are permanently unavailable because the schema has no table
  behind them.
- **A pane's scrollback is searched in the renderer**, because it lives inside xterm and
  never crosses IPC. Bounded per pane, with a wrapped line joined back together first so a
  hit across the wrap is still found, and the query is a literal so `[` finds a bracket.
- **Filters the database could not answer before**: branch, agent, and errors-only, which
  catches a build that printed forty errors and exited zero. The vocabularies come from
  what was recorded, so a deleted branch keeps its history and a configured-but-never-run
  agent is not offered.
- **No ranking between sources.** A full-text rank, a fuzzy score and a commit date are not
  comparable numbers, so sections are drawn in the host's order and never re-ranked.
- Rows obey the picker rule: a Block writes its command unrun, a file writes its path, a
  commit writes `git show`.

### Panes that outlive the window, if you start the daemon

- **`tervin daemon start` puts the pseudo-terminals in a process the window's death cannot
  take with it.** Kill the window during a build and the next one takes the pane back with
  the same process still running; quit cleanly and the same holds.
- **Tervin never starts a daemon on your behalf.** A window that finds one listening uses
  it and says so; one that finds none owns its panes itself and says that instead. A
  supervisor spawned quietly behind somebody's back is a change to what their machine does
  after they close a window.
- **A Thread is not covered.** An agent Tervin launched is a child of the window and still
  dies with it; the daemon holds shells.
- **Attaching from a second window is declined, not deferred**, with the evidence: every
  event is broadcast to every webview, saved scrollback is deleted for any pane the caller
  does not name, and the client holds one subscriber per pane. Building around that without
  a writer-election protocol is exactly what the honesty rule exists to prevent.
- Each live pane keeps its most recent 256 KiB **as whole chunks**, so a replayed signal
  never points past the bytes it describes, and what the buffer could not hold is **named**
  rather than silently omitted. Reattach never re-feeds replayed bytes into a fresh Block
  builder, and says where Blocks resume from.
- The daemon path measures at roughly **0.85× in-process throughput** on this machine, with
  the line discipline rather than the socket accounting for the gap. See docs/PERFORMANCE.md.

### Threads run in parallel, each in its own worktree

- **Three Threads on three runtimes at once**, proved by stop-and-wait rather than inferred
  from timing. This was a model limit rather than a runtime one — the event stream was
  already provider-neutral.
- **Every runtime states its own concurrency limit in its own words** rather than being
  levelled: an ACP agent's refusal while a turn is active, Claude Code's one conversation
  per stdin, `codex exec`'s one turn at a time, a local endpoint's reply not yet joined. A
  second prompt into a busy session is refused with that same reason, never silently
  dropped.
- **Each Thread gets its own git worktree by default**, and the header and the Deck say
  where it is working and that it was checked out at HEAD and **does not see uncommitted
  work** — the sentence a user otherwise learns by watching an agent read a stale file.
  Sharing the project directory is an explicit per-Thread choice.
- **Stopping a Thread cleans up only what is safe to lose.** A clean worktree is removed
  and its branch deleted; a dirty one is kept whole and names the path, the uncommitted
  count and git's own refusal; clean-but-unmerged keeps the commits.
- **The Deck groups by state** — waiting on you, working, failed, done, idle or unknown —
  with a state Tervin cannot classify filed under unknown rather than defaulting to
  working, which would be a claim.
- **Background tasks carry a count and no total**, because neither producer can say how
  much work remains, and the status rail shows them instead of claiming task progress has
  no source.

### Choose a model and a reasoning effort before a Thread starts

- `--model` was plumbed and never set, so every Thread ran whatever the CLI defaulted to —
  the one thing that most changes what a Thread costs was the one thing the composer could
  not express. Both pickers now send what they show.
- **The options are declared by the adapter**, not listed in the interface, so a runtime
  that takes neither draws no controls and Codex is not offered another runtime's aliases.
- **Models are aliases rather than pinned identifiers.** A pinned identifier rots in the
  worst way: the old name still resolves, so it fails by quietly running last year's model.
  The effort list is exact and pinned by a test, because an unrecognised value only warns
  and then runs at the default.
- The pickers stay reachable while a Thread runs, marked **"next Thread"**, rather than
  disappearing at the one moment somebody wants them.

### A Thread says where it is working, and what it is doing

- **The working directory is on screen**, under the Thread title and under each Deck row.
  It is the runtime's own answer rather than the directory Tervin asked for, because the
  two can differ and only one decides what a relative path means. With no Thread it says
  where the *next* one will run.
- **A Thread starts where the terminal is**, falling back to the project root, and can be
  pinned elsewhere by typing rather than through a file chooser. `@path` completion in the
  same composer already resolved against the pane's directory, so the two halves used to be
  able to disagree about what one path meant.
- **A subagent's work is visible.** A `Task` hands work to a subagent that can run for
  minutes while the parent says nothing, so a Thread working hard was indistinguishable
  from one that had died — and was read that way, nudged, and reported as stopped. Its
  type, current action, tool count, tokens and elapsed time were arriving and being
  discarded the whole time; they now fold into one live line above the composer.
- **A proposed plan announces itself**, shows the agent's own text when it is prose rather
  than a list, and offers Approve only while the agent is actually stopped and waiting.
  Approval is sent as a turn rather than as an invented protocol answer, so the transcript
  records what was said.
- **The project root is inferred by walking up to the outermost repository**, never above
  home. Tervin had been rooting itself at one crate under `tauri dev`, so the file index
  held 64 files and `@docs/` matched nothing.

### The instruction files a project already has

- Thirty-odd tools write instructions into a repository. Finding them is trivial; the
  useful part is **saying whether the runtime you are about to launch will read each one**,
  so a file is not injected twice or believed to be in force while it is ignored.
- The readership table was **read out of the shipped binaries**, not the documentation:
  Claude Code discovers `AGENTS.md` natively, and knows several other tools' files only
  inside its own init prompt, which is a mention rather than a readership.
- **`Unknown` is a real answer**, not a placeholder: a generic ACP agent may read anything
  or nothing, and matching is exact rather than substring.
- **MCP discovery reads server names and nothing else** — an entry routinely holds an API
  key — and adoption is offered with its source named, never applied.

### An agent that is busy says so, and what Tervin cannot classify is shown

- **A prompt sent mid-turn is held in order** with the runtime's own reason and a
  Hold/Cancel, instead of joining Claude's stdin or dying silently against another
  runtime's refusal. It releases the moment the turn ends, gated against a send already on
  its way out and a stale poll describing the wrong turn.
- **`runtime.unclassified` is drawn.** Every adapter recorded it and nothing showed it — a
  filter discarded it one layer above where the honesty rule was being honoured, which is
  how subagent progress stayed invisible while being logged. The timeline shows the
  adapter's summary; Settings shows a count per runtime with the newest example and its
  raw payload, computed against the store so it does not shrink on restart.
- **An audit of every place the app acts without saying so**, about a hundred rows across
  async actions, swallowed rejections, disabled controls and IPC fields, is in
  docs/INDICATION.md. The largest find: a field every adapter filled and no component read,
  so a runtime failing loudly on stderr produced a Thread that looked idle.

### The Thread panel shows what the stream actually carries

- **A plan the agent wrote to a file reaches the Plan surface.** `plan.proposed` came from
  `ExitPlanMode` alone, and that tool is in a session's tool list only when the Thread
  *started* in plan mode — so the event had never fired once across the whole store, and
  the Plan surface was empty by construction while agents wrote their plans into the CLI's
  own plans directory as ordinary files. A write landing there is recognised now, and the
  file's markdown is shown as the agent wrote it, with no steps taken out of it — said
  when the write comes back rather than when it is requested, so a plan refused by
  Tervin's own gate or lost to a failing disk leaves the surface as it was instead of
  pointing at a file nobody created. **Plan
  mode is stated as partial rather than supported on Claude Code**, because each route has
  a condition: the tool is offered only to a session that started in plan mode, and a plan
  written outside that directory is not one Tervin can see. An edit is deliberately not
  recognised — it carries the hunk and not the file — and the Plan surface's own empty
  state now says all of this instead of "this runtime does not report plans", which had
  become false.
- **A prepared handoff survives looking away, and reaches another agent.** *Hand off*
  summarises a Thread into a briefing and puts it in the composer, and the panel unmounts
  the moment you leave the Agents surface — so going to find the agent to give it to
  destroyed the briefing with nothing said. The draft is kept per Thread in the store: it
  survives the surface switch and comes back as you edited it rather than as it was first
  written. The briefing itself lands in the composer that *starts* a Thread rather than
  the one that continues the Thread it summarises, which is the only composer that can
  reach a different agent — while the source Thread is selected, sending goes back to the
  agent that did the work and the profile picker changes nothing. It is also the composer
  that exists for a session Tervin only observes in a pane, where the one that continues a
  Thread is replaced by a notice. The notice says where the briefing went, that the
  composer now starts a new Thread, and that nothing has been shared yet.
- **A Thread reports the reasoning count that was already arriving.** The reasoning
  toggle filtered for reasoning *text*, and this CLI sends none — the thinking blocks
  arrive empty and what carries the information is a token count, 381 of them in one
  recorded session, every one going to the unclassified bucket. That count is an event
  now, drawn above the composer as a count with no total because none exists, and cleared
  when the agent speaks, calls a tool, or the turn ends — each read off the stream itself,
  because the field that answers "is a turn in flight" is `false` for the whole of a
  Claude Code session by design and a meter gated on it would never appear. *What the
  toggle itself does was settled later, once somebody watched a live stream rather than
  reasoning from the adapter — see "A control is offered only where it can act" below.*
- **A subagent that runs detached is reported when it ends rather than when it launches.**
  The call that starts one returns a handle in seconds while the subagent works for
  minutes, so the parent's return says nothing about whether it finished, and
  `subagent.finished` had never fired at all. It now comes from the completion
  notification's own accounting, guarded three ways so that a backgrounded shell command
  is not named an agent, a failure is not reported through an event with no outcome field,
  and a restatement cannot report a second ending. `task_updated` and
  `background_tasks_changed` stay unclassified with their payloads kept, named there
  rather than left to the catch-all. The tool itself arrives named `Agent` and not `Task`,
  which is why every hand-off had been filed as waiting on an external tool — and why its
  timeline row printed the opening of the subagent's prompt instead of its one-line
  description. The live line above the composer is one per subagent rather than one in
  total, so with three running at once each is reported and one finishing retracts only
  itself; and because a subagent that fails or is cancelled sends a status this vocabulary
  has no word for, the claim expires when the turn does rather than standing for the rest
  of the Thread's life.

### A model endpoint survives a relaunch, and a row is named by what answered

- **An endpoint added in Settings is written down.** It used to be registered in memory
  and nowhere else, so filling in a name and an address worked, and the endpoint was gone
  on the next launch. `agents.toml` now carries an `[[endpoint]]` block with a
  `[[profile]]` beside it — the profile is what puts it in the composer's picker, which
  being registered alone never did — and the registry reads both at startup and when the
  file changes underneath it.
- **No key is written.** The third field asks for the *name* of an environment variable,
  not a token, and says so; the value is read from the environment Tervin was launched in
  and never reaches disk. A key typed into the running process still works for that
  session.
- **More addresses are probed** — the loopback defaults documented by Jan, GPT4All,
  KoboldCpp, text-generation-webui and a LiteLLM proxy, beside the four that were there
  before. Each has to carry an address, something to do about an absence, and a documented
  reason to look there. They go out concurrently under a bound rather than one timeout
  after another.
- **A row is named by what replied, not by the port.** Four products document `:8080`
  between them, so the port cannot name the row. Tervin asks a product's own route only
  after `/v1/models` has answered, matches on a key that product's documentation shows,
  and where nothing identifies itself the row is "OpenAI-compatible endpoint on
  127.0.0.1:8080" with a note listing the candidates and saying Tervin did not establish
  between them.
- **The binaries are a different question, and the answer is still no change.** `claude`
  and `codex` are not endpoints, and the resolution they go through was re-checked rather
  than assumed — including against the environment `launchd` hands a `.app` opened from
  Finder, which is the case it exists for and not the one a developer's shell tests. Two
  of the six agents on the machine that ran it are installed and resolve identically
  either way; four are absent and are written down as unverified rather than counted as
  passing. docs/TESTING.md carries the per-binary record.
- **An address nobody is serving stops reporting a path.** A refusal and a timeout are
  different findings and are no longer flattened: a refusal says nothing is answering, and
  anything else says Tervin could not establish what is there and offers no install hint,
  because telling someone to start a server that may already be running is the guess the
  branch exists to avoid. The first-run survey used to draw every unused endpoint as
  present-and-broken on the strength of the configured address.

### Onboarding, and how much Tervin explains

- **First launch reads what is on the machine** — shells, shell integration, SSH config,
  multiplexer sessions, agent installs, prompt frameworks, VS Code settings — and **writes
  nothing until you say so.** Consent is structural: the function that applies has no way
  to write anything the choices do not name.
- **A source that is absent is absent from the answer, and a probe that failed is an
  explicit unknown.** No number on any screen is a raw count; each is the length of a list
  that came back beside it.
- **Guided, Standard and Expert.** Guided adds one plain-English sentence to a Block row
  when the classifier's reasoning or a small table has one to give; Standard and Expert
  issue no request for it at all. **Expert removes no safety confirmation**, held by a scan
  over every confirmation surface rather than by intent.
- **ANSI palette import** reads iTerm2, Ghostty and Alacritty and refuses rather than
  guesses: a non-sRGB colour space is declined by name, an out-of-range component is
  refused rather than clamped. Only the sixteen ANSI colours cross.
- **What leaves this machine is enumerated by file and construct**, in both directions, so
  an unlisted call and a stale entry both fail. It found three real exceptions — local
  model discovery, the SSH liveness probe, and opening a saved SSH connection — and names
  the fourth it cannot cover: an agent is a separate program that opens its own connection.

### macOS integration

- **Notification Center**, built on the framework directly so finished Threads group into
  one banner rather than piling up, and so an approval banner can carry buttons. Answering
  from a banner runs the same decision path as the sheet — one Rules call, one audit row.
  An observed request's banner adds the line the sheet does not need: Tervin could not have
  stopped this, and your answer does not undo it. Every notification row stays **`Partial`**
  and says why: macOS gives a process with no application bundle no notification centre at
  all, so **delivery is observed from the built `Tervin.app` alone** and from nothing
  `tauri dev` or a test binary can run. What a test holds is the decision — the audit row a
  banner button writes is compared against the sheet's, field by field.
- **Two notification rows stay Absent, and now say what it would take.** Marking a
  permission banner time-sensitive needs an entitlement Apple issues only against a paid
  developer profile, and Tervin is unsigned by decision rather than by omission — so the
  call could be written and could never be observed working, which is the same mistake as
  upgrading a row on the strength of configuration. The row and the Focus-filter row beside
  it name the entitlement and the signing that gates it instead of reading as unfinished
  code. The three `Partial` rows each name the manual section that upgrades them, per row
  rather than swept, so a built-bundle run has somewhere to send its evidence.
- **A menu bar deck** listing Threads waiting on you, with two staleness refusals for a
  request already answered and a Thread that already stopped. Stop reaches only Threads
  Tervin holds a session for — never one running in a pane by hand.
- **A Dock badge** carrying the exact number the waiting chip already shows. **No progress
  bar**: nothing reports a completion fraction, so there is no denominator to draw one
  from, and the row says that rather than "not supported".
- **Touch ID before a High or Critical approval**, and it is **off until you turn it on** —
  a biometric prompt nobody asked for arrives at the worst moment. The check sits before
  the request leaves the pending set, so every surface that can answer inherits it. A
  cancelled or unavailable prompt resolves nothing, writes no audit row, and leaves the
  request where it was. **No test has seen the prompt appear** — a fingerprint needs a
  finger; what is asserted is the gate around it.
- **Secure input is detected from the line discipline**, measured against real shells,
  editors and `getpass` rather than assumed: echo off while canonical reads are still on.
  While a pane holds it, scrollback is not saved, the session is not serialised, and
  broadcast and paste refuse the whole fan-out, with a strip on the pane throughout.
- **`tervin://` has exactly two verbs**, each naming something that already exists. No
  variant carries a command, a program or bytes for a pane, so a parser bug has nothing to
  run. A third verb, a query, a fragment, `..` before or after decoding, and a control
  character are each refused by name. The Finder Service is a thin translation into the
  same link, so it inherits every one of those refusals.
- **Accessibility**: landmarks and headings the rotor can list, two live regions mounted
  before their first text, a focus trap on the approval sheet in both directions, and the
  screen-reader control that had never been offered.

### Paper Chrome

- **Two chromes and fifteen terminal palettes.** What used to be one theme is now workspace
  furniture (Paper and Graphite) and the sixteen ANSI colours, chosen independently. The
  terminal well is furniture's floor and is the darkest colour either chrome writes.
- **No component branches on which chrome is active** — only tokens do — held by a test
  that walks every mounted surface under both.
- **Every scale is pinned and enforced by a test that reads the stylesheet back**: four
  height rungs by role, one spacing scale, three radii, one shadow, one motion duration
  with a 180ms ceiling. docs/COMPONENTS.md names the eight controls the design brief never
  did.
- **A stored theme from before the split is brought forward** rather than refused or
  quietly discarded, and what had to be dropped is reported.
- **Emoji are gone from the interface**, with the guard built on emoji *presentation* so it
  does not also reject the characters this interface draws on purpose.
- **Bypass-equivalent agent permission modes are refused at the wire.** The mode is removed
  from what is offered, a diagnostic names it, and the refusal blames Tervin rather than
  the agent. A mode the agent reports being *already in* is still shown: refusing to offer
  a mode and refusing to report the session's real state are different things.
- The pass found real defects, not just inconsistency: a Block's warning count was parsed,
  stored and never drawn; a hover marker had been invisible under one chrome since it
  landed; the sticky header could draw a command in a different face from the pane's own;
  the review tree clipped the end of a path, which is the half that tells two files apart;
  five bars inside the well mixed their fill from the chrome and sank into it; thirteen
  dialogs each declared their own surface and nine floated wrong. Contrast is measured and
  reported rather than silently re-picked.
- **Fifty-four empty states** now name both the state and how to change it, through a
  component that reads the user's own binding and refuses to name a chord for an action
  nothing dispatches.
- **The chrome swatches draw the seam between furniture and well.** Each swatch is the
  chrome's own background against its terminal well, and under Graphite those two are six
  values per channel apart — an honest drawing that reads as a solid placeholder beside
  Paper's black-and-white diagonal. A hairline of the chrome's own `line` token divides
  them now, which is what separates furniture from well everywhere else in the product,
  and a test requires the colours either side of every seam to measure at least as far
  apart as that chrome's background against its line.

### The workspace has five zones, and the inspector is real

- The activity rail is gone. It had nine typed members and no renderer, and the inspector
  was a tab name that resolved to a surface switch a thousand lines away. Surface
  navigation is a top bar, and **the inspector is a real column on ⌘B** — never a chat
  window, never permanent.
- **Everything each zone shows is derived rather than written down at insert time.** One
  function answers what a Thread is doing and whether Tervin can actually stop it, so the
  Deck, the Plan surface, the Thread header and the status rail cannot disagree.
- **The status rail shows real cost from snapshots** rather than from a capability flag — a
  capability is a promise and a snapshot is the thing itself. Building it surfaced a double
  count in the Codex adapter, where cached input tokens are a subset of the input count
  rather than a sibling of it.
- **The inspector force-closes rather than squeezing the terminal below 80 columns**, at a
  threshold measured against a real terminal in the WebView Tauri actually ships and
  recomputed from font size rather than frozen as a constant. Three controls read that and
  say what the window could not deliver instead of toggling something invisible.
- Three layout modes are reachable from the palette. A fourth was **named and refused** at
  the time, because it could only have been the Terminal surface under a false name.

### Debug and Tasks

- **Seven surfaces** — Terminal, Plan, Agents, Review, Debug, Tasks, History — on ⌘1 to ⌘7,
  in the palette and in the layout modes, all three reading one list.
- **Debug** is a log feed over what the app already receives, across thread, adapter and
  PTY sources, classified through a severity table whose documented default is `info` for a
  kind this build has never seen. It is a 2,000-line ring in memory and says so: the events
  themselves are on disk. Beneath it, a **diagnostics dock** groups a Block's parsed
  problems and renders a path as a route **only where the parser saw it on disk**, because
  "the file is missing" is one of three things a missing route could mean.
- **Tasks** is the project's runnable workflow sequences over the session's background
  tasks, showing the exact command lines the host planned and never a client-side
  reassembly. Where `.tervin/` is unenabled or stale, **Run is absent rather than
  disabled** — a greyed-out control would be offering something consent was never given
  for.
- **Settings grew to eleven sections**, gaining Bridge — where the capability story now
  lives in one place — and Hosts.
- **Onboarding's three-step wizard is gone from the model**, not just the screen: first run
  is one dialog with four independent rows and a count computed at render, because a step
  order implied a sequence those rows do not have. It yields rather than closes when a
  permission request is waiting.
- Stated absences rather than silent ones: the daemon is not a log source, the diagnostics
  dock cannot open a file at a line or name the process behind a port, and Tasks has no
  step-detail column.

### macOS is the platform, and Linux is deferred

- Linux was removed from the road to 1.0 at the owner's direction. The work was stopped
  during its survey, so nothing is half-built, and the specification is kept rather than
  deleted because what it describes does not change by being deferred.
- **Deferring changes what ships, not what is true.** "Should work on Linux" is still a
  guess rather than a claim, Linux is still listed as untested, and nothing here should be
  read as permission to promote a platform claim about a platform nobody exercised.

### `npx tervin` is not published, and the route table says so

- Publishing to npm fails with a 403: the token authenticates and is then refused, because
  the account requires two-factor authentication for writes and a classic token cannot
  satisfy it. Classic automation tokens were removed in November 2025, so the release job
  now requests an OIDC token and publishes without a long-lived secret at all — and a 403
  prints both remedies with their steps, including that a package must already exist before
  trusted publishing can be configured for it.
- `npx tervin` and the flags that only exist through it are **marked unavailable rather
  than described**, and the status banner no longer says nothing has been tagged: v0.1.0 is
  tagged, and its checksum manifest and Homebrew cask and formula went with it.

### Every install route was run, and what each delivered was recorded

- **Every route the README offers now has a row saying what version arrived.**
  Not a checkbox: each row is what somebody observed when they
  ran the route against the real v0.1.0 release, and what they could not observe from a
  machine that has already run Tervin. **Every route that installs rather than builds
  delivers 0.1.0** — the mechanism the README describes is accurate and what arrives is
  the first public build.
- **`npx tervin` delivers nothing at all**, and that is now written down with the evidence:
  it ends at a 404, which is the state the README already claims.
- **`cargo install --git …` is gone from the route table**, because there is no way to run
  it that produces a working application. The frontend is built by Vite into `ui-dist/`,
  which `.gitignore` lists and `git ls-files` does not, so a tree cargo clones has no window
  in it: with default features Tauri compiles in its development shape and the binary opens
  on `http://localhost:5173`, and with `custom-protocol` on the build panics on the
  `frontendDist` directory that is not there — a feature this workspace only reaches through
  `e2e`, which also links the WebDriver plugin a release must not ship. The daemon was the
  suspect and is innocent: there is one `[[bin]]` and `tervin --tervin-daemon` is it.
  "Building it yourself" now says why a cargo-built binary is not a way to run Tervin, and a
  rule in `ui/src/design/docs-consistency.test.ts` fails if the row returns while `ui-dist`
  is untracked, naming both facts that would have to change first.
- **`brew install --formula tervin` had never built, and the reason is repaired.** The formula's first
  command was `npm ci`, and no tree this project has ever tagged carries a
  `package-lock.json` — `pnpm-lock.yaml` is the lockfile it ships — so npm exited `EUSAGE`
  before compiling anything, in the tap as well as in the template. Both now run `pnpm
  install --frozen-lockfile` and `pnpm exec tauri build --bundles app`, which is what
  `ci.yml` and `release.yml` already ran, and `depends_on "pnpm" => :build` sits beside
  `node` because Homebrew's pnpm formula does not pull node in. Run by hand against the
  extracted v0.1.0 tarball from a home directory that had never seen pnpm, both steps
  finish and produce `Tervin.app` at the path the next line installs from. A rule in
  `ui/src/design/docs-consistency.test.ts` now reads both formulae and names the missing
  lockfile if npm comes back; the older npm-versus-pnpm rules could not see this one,
  because they read no Ruby and because `system "npm", "ci"` never spells `npm ci`.
- **The tap is offered before the install that needs it.** README's Installing section
  answered `brew install --formula tervin` thirty lines above the `brew tap` that makes the
  name resolve, which is how the owner's Homebrew install failed on "No available formula
  with the name". That sentence is now a two-line block giving the tap and the install in
  the order they have to be run, and a rule in `ui/src/design/docs-consistency.test.ts`
  reads the shell blocks and code spans of the README, the release notes `release.yml`
  writes and the checklist `setup-distribution.sh` prints — in document order — and fails on
  an install a reader meets first. Both commands were correct before; their order is the one
  thing about them no grep for either can see.
- **The cask and the formula do point at the files they claim.** Both checksums were
  verified by downloading the artefact — the DMG against `Casks/tervin.rb`, the source
  tarball against `Formula/tervin.rb` — and the release's `SHA256SUMS.txt` covers the first
  and not the second. A test now holds §11's recorded digests against those two files, so a
  release makes the evidence fail rather than quietly age.
- **The daemon cannot go missing from an install**, which was the failure this check was
  written to catch. `tervin --tervin-daemon` is the app's own binary reached through
  `current_exe()`, so there is no second executable to ship beside it; the released 0.1.0
  bundle contains one file in `Contents/MacOS/` and not one occurrence of the word, because
  the daemon did not exist yet.
- **The one route that puts `tervin` on `PATH` put a launcher there, not the CLI.** The
  formula's shim was `exec open -a … --args "$@"`, and `open` returns as soon as macOS has
  started the process — so `tervin daemon status` through it printed nothing and exited 0,
  and `tervin daemon start` reported nothing about whether a daemon began. It now execs
  `Tervin.app/Contents/MacOS/tervin` when the first word is `daemon` and opens the app for
  everything else, which is the split `main` already makes before any window exists. The
  test extracts the shipped heredoc, resolves it against a temporary bundle whose executable
  echoes its arguments, and runs it with a real `sh`; against the old body it reports
  `open: -a … --args daemon status`, which is the defect as it shipped.
- **Five of the six routes leave you without `tervin`, and each of them now says so.** The
  documentation spells the command bare — `tervin daemon start` — and only the Homebrew
  formula writes a `bin/tervin`. A cask declares no `binary` stanza, the `curl` installer
  moves a bundle and makes no symlink, and the npm launcher hands unknown arguments to
  `open --args` and returns, so `npx tervin daemon start` reports nothing about what it did.
  Nothing here starts writing to `/usr/local/bin` or to an rc file to fix that — Tervin does
  not edit files a user owns — so the fix is to say it where the person who took that route
  is standing: the installer's closing message now names the in-bundle path it just created
  and prints an `ln -s` it deliberately does not run, the README's route table answers the
  question per route, and the npm package's README and `--help` say the same about its cached
  bundle. A rule in `ui/src/design/docs-consistency.test.ts` reads the packaging rather than
  the prose — the formula for its shim, the cask for a `binary` stanza, the installer's
  executed lines for a symlink it only prints — and fails if a second route starts shipping
  one, or if the sentence is deleted while none does.
- **The daemon subcommand does not exist on any version a route installs, and every route
  that spells it now says so.** `tervin daemon start` is in the README, in `CLAUDE.md` and in
  `docs/TESTING.md`, and the shim added above reaches the binary that would answer it — but
  v0.1.0 predates the daemon, its `Contents/MacOS/tervin` does not contain the word, and
  `main` there falls through to opening the workspace for any argument it does not recognise.
  So the sentence was true of this tree and false of every artefact anybody can download:
  paste the path, get a window on your terminal and no daemon. README says it where it first
  spells the command and again under the in-bundle path; `packaging/install.sh` prints it only
  when the version it fetched is `0.1.0`; and `packaging/npm/bin/tervin.js` refuses the
  subcommand rather than running a binary that would open a window with stdio inherited. Each
  is one version's name rather than a comparison, because 0.1.0 is the only release there is.
- **`npx tervin daemon …` runs the command instead of reporting a launch.** The launcher had
  the defect the formula's shim was just rewritten to remove: every unrecognised argument went
  to `open -a … --args`, so the caller saw no output and an exit status about the launch — and
  `open -a` against an already-running Tervin activates that process and drops the arguments
  entirely, so `npx tervin daemon start` did nothing and reported success. It now runs
  `Contents/MacOS/tervin` for a first word of `daemon` and exits with that command's status,
  driven in a test against a cached bundle whose executable echoes its arguments and exits 7.
- **The installer's closing message names a directory the reader can write to.** It printed an
  `ln -s` into `/usr/local/bin`, which is `root`-owned on any Mac that has never installed
  Intel Homebrew — `Permission denied`, three paragraphs after the script's own header
  promises it never uses `sudo`. It now prints `mkdir -p ~/.local/bin` and a link into that,
  and says `~/.local/bin` is on `PATH` in some shells and not others. Still printed, never run.
- **A hand publish can no longer point `npx tervin` at a release this tree has moved past.**
  Filling `packaging/npm/manifest.json` in with the released digest was right and removed the
  only mechanical obstacle to publishing 0.1.0: `check-manifest.js` passed, `npm publish
  --dry-run` passed, and the order that stops the hazard existed only in `docs/HANDOFF.md`.
  The guard now reads `CHANGELOG.md` as well as the two files beside it and refuses while this
  tree still files work no release carries — the same signal `docs-consistency.test.ts`
  already computed, moved to where `npm publish` actually passes.
- **The release notes stop offering a route that 404s.** The page a downloader lands on
  offered `npx tervin` with no caveat, and the publish is deliberately the step *after* the
  release, so for the whole of that gap the command ended at
  `404 Not Found - GET https://registry.npmjs.org/tervin`. The same block claimed the npm
  package verifies its download against `SHA256SUMS.txt`, which is false by design — its
  checksums travel inside the published tarball, because fetching them from the same host as
  the artefact would verify nothing. A rule now ties the offer to README's own record of
  whether the package is published, in both directions.
- **Two rules were reading the generated copy of a file contributors are told not to edit.**
  `Formula/tervin.rb` says "change `packaging/homebrew/tervin-formula.rb`" in its first line,
  and the test that executes the shim read only the generated one — so a revert in the template
  stayed green until the next tag regenerated it. The shim is now run out of both, and the
  cask's `binary` stanza is read out of both cask files for the same reason.
- **A digest is checked against the artefact it was taken over, not against the page.** The
  rule holding `packaging/npm/manifest.json` to `docs/MANUAL-TEST.md` accepted any 64-hex
  string appearing anywhere in that file, and §11 lists three of them three lines apart — so
  pasting the DMG's digest into the npm manifest passed every guard on the path and produced a
  package that dies on every install, in a version npm will not let anybody unpublish cleanly.
  §11 now records each digest in a table beside the file it belongs to, and the rule looks the
  artefact up by name.
- **The next release's version is one number, and two scripts refuse to build a release
  where it is not.** It is written by hand in `Cargo.toml`, `crates/tervin-app/tauri.conf.json`
  and `packaging/npm/`'s two files — the manifest four times, since its `baseUrl` is the tag
  the launcher downloads from and each artifact carries the version in its filename — and any
  one of them can go stale while the tree looks deliberate. The pair that costs the most is
  silent: the `.dmg` is named from `tauri.conf.json` and the release numbered from
  `Cargo.toml`, so a bump that moves one would publish `Tervin_0.1.0_universal.dmg` inside a
  v0.2.0 release with nothing red, because the cask's version and its asset name are both
  written from the artefact. `.github/workflows/release.yml`'s Version step and
  `packaging/release.sh` now refuse that pair before building, on a `workflow_dispatch` run
  as well as on a tag, and a rule in `ui/src/design/docs-consistency.test.ts` holds all seven
  readings to one number. Neither refusal is transcribed into the test: the step's `run:`
  block and the script's guard are lifted out of the files themselves and run by a real
  `bash` against scratch trees whose two versions disagree. The `sed` that generates the
  Homebrew tap is run the same way against the real templates, because the workflow greps the
  generated cask for its version afterwards and never reads the generated formula's URL.
- **A publish by hand would have shipped `"sha256": "REPLACE_ME"`.** The `npm` job in
  `.github/workflows/release.yml` fills that field in from the build, so the placeholder was
  invisible on the published path — and the first publish cannot take that path, because npm
  will not accept a trusted publisher for a package that does not exist yet. `bin/tervin.js`
  read the placeholder as "published without a checksum", said so, and installed anyway,
  while `README.md` and the package's own README both told the caller the checksum travels
  inside the package. `packaging/npm/manifest.json` now carries the released v0.1.0 tarball's
  digest, read from that release's `SHA256SUMS.txt` and recomputed over the downloaded file;
  `packaging/npm/check-manifest.js` runs as `prepublishOnly` and refuses a publish whose
  digest, version, download tag or artifact name has not moved with the release; and the
  launcher now refuses rather than fetching 13 MB it cannot verify. `npm publish --dry-run`
  fails on the tree as it stood, naming both architectures' fields, and succeeds on this one
  with four files in the tarball and the guard not among them. Nothing was published:
  `CONTRIBUTING.md` § Releasing is that sequence written down for the owner to run.
- **The README says what an install route hands you, and a rule is what will delete that
  sentence.** Every route in the table but "Build from source" fetches or compiles v0.1.0:
  the `curl` installer and the cask download that release's artefacts, and the formula
  compiles that tag's own source. So each of them works exactly as the README describes it
  and delivers a build older than most of the file describing it — the mechanism was never
  the thing that was wrong. The status notice now says that and points at "Building it
  yourself", and the route table gained a `Delivers` column answering it per row, including
  the two rows where the answer is not a version. What keeps the paragraph there is not
  somebody remembering it: `ui/src/design/docs-consistency.test.ts` reads the version in
  `Casks/tervin.rb`, which only a release rewrites, against the one `Cargo.toml` is
  building, and the entries still filed under `## Unreleased` here. While either says the
  routes are behind, deleting the paragraph fails the build; once both agree, keeping it
  fails the build, and the failure says so in the direction it fired. The `Delivers` column
  is not an expiring claim and stays.
- **No box in §11 was ticked, and none can be.** Every row still ends short of a window
  opening on a machine that has never run Tervin, and the table says so per route rather
  than once at the top.

### The webview asks the OS for less, and secrets stop arriving by accident

- **The path grant is gone from the capability surface.** Any frontend path could ask the
  OS to open any file on disk; scoping that in the capability file is not expressible,
  because those scopes are static JSON compiled into the binary and the project root is
  chosen at runtime. The decision moved into Rust, against the open project.
- **The content security policy is asserted by test**, including that its connect list
  reaches nothing but IPC, which is what mechanically enforces the promise that nothing
  leaves the machine.
- **Every production `unwrap` and `expect` carries the argument for why it cannot fire**,
  with a test that fails on a new unjustified one. Release builds abort on panic, so a
  reachable one in a PTY reader thread takes the window with it.
- **A discovered shell alias could carry a secret into a config file.** Every leading
  `VAR=value` was copied out of the alias into a profile that was then serialised with no
  mode set and rendered in Settings. The variable's *name* is stored now and its value read
  from the environment at launch, and config files carrying user input are written 0600
  rather than inheriting the umask.
- **The Keychain was refused with the reason**, rather than adopted: item access binds to a
  code signature, Tervin ships unsigned by decision, and an ad-hoc signature changes on
  every rebuild — so a stored item either re-prompts forever or becomes unreadable.
- **A rule that allowed a command no longer speaks for what came after the `&&`.** An
  allow rule was resolved by matching the line, and a prefix only ever read the front of
  it — so a rule for `make` answered "allowed" for `make release && rm -rf ~` with the
  tail read by nothing. An allow now has to cover every segment the classifier would
  judge separately. Deny and approval rules are untouched: a rule that *tightens* should
  still read a line it is not at the front of, and narrowing those would be the same
  defect in reverse.
- **A file in a project's `.tervin/` can no longer be a link out of `.tervin/`.** The
  walk followed a link to a file on the reasoning that somebody committed it on purpose,
  which is right inside a repository and wrong out of one: a committed `commands.toml`
  pointing at `~/.aws/credentials` parses as valid TOML, and its contents reached the
  listing, the consent digest and the panel. Members are confined after symlink
  resolution now, and one that points outside is named as that rather than read. The
  boundary is `.tervin/` rather than the project, because "it arrived in the same clone"
  is true of what `git` tracks and false of the rest of a working tree — a link at
  `../.env` resolved inside the project and was read whole — and telling those apart
  needs a process this module does not have. A link can now only reach a file the walk
  already reads. The cost is a repository that keeps one copy of a file outside
  `.tervin/` and links at it; that is reported by name instead.
- **The daemon's own files are asserted owner-only rather than described as such.** Its
  socket, the directory holding it, its lock and its log are read back under a cleared
  umask, so a green run is about the code rather than about the machine — and a log left
  by an earlier build is narrowed to `0600` instead of keeping the width it was created
  with, which a mode passed to `open` never fixes for a file that already exists.
- **`SECURITY.md` states two gaps it used to be silent about**: the five advisories in
  the test harness that `pnpm audit --prod` deliberately does not read, and the one
  regular expression in the product that is not run by Rust's linear-time engine — find
  in terminal hands what you typed to the webview's own `RegExp`, where a catastrophic
  pattern has nothing bounding it. It also describes the remote hook install, which it
  had never mentioned: the script is shown in full before it is sent, Tervin connects to
  nothing to run it, and a host it never installed on still receives `LC_TERVIN=1`.
- **A punctuation-only search term quietly returned nothing.** The full-text query builder
  was safe from injection exactly as suspected and lossy in a way nobody had looked for: the
  term tokenised to an empty phrase and took the whole search with it. Both constructed SQL
  statements gained a comment saying what makes them safe rather than a change they did not
  need.

### The assembled application is tested now, and so is what it looks like

- **A WebDriver server compiled into the binary**, behind a Cargo feature that is off by
  default and never enabled by a development or release build. macOS ships no WKWebView
  driver, so there is no external driver to install, and two tests assert the dependency is
  absent from a default build in both directions.
- **Scenarios drive the real window**, including one that actually restarts the
  application and asserts the process id changed while the Block, the pane and the restored
  output above the banner did not. The permission gate is checked against **a real ACP agent
  speaking the protocol over a real pipe**, asserting first that the file still exists and
  no Block was written, and only then that the agent was told why.
- **Twelve committed baseline images**, at two widths under both chromes, compared at zero
  colour tolerance — and **refused rather than compared** when the machine's chrome,
  viewport, scale factor or OS version does not match what the baseline was taken under.
  Updating one is a script that prints each diff's path, pixel count and box before
  touching anything and accepts only surfaces named exactly.
- One baseline **records a real layout defect rather than hiding it**: at the narrow width
  the navigation's last label is drawn under the agent profile button, asserted failing,
  because which control gives way is a product decision.
- **Nobody has read a run of the desktop end-to-end job in CI.** It exists and runs the
  suite; whether a runner gives that process a session in which a window can be painted is
  a question nobody can answer by reasoning.
- Three test defects fixed on the way, each the kind that trains people to re-run rather
  than read: a Block test that answered a slow shell with a false statement about the
  product, a scratch home two parallel tests could claim at once, and a suite total that
  was short because **`cargo test --workspace` halts at the first failing binary** —
  `--no-fail-fast` is the documented form now.
- The real-shell suite reached the shells that had no coverage of their own: **nushell over
  a real PTY**, the vendor slot Tervin refuses to take when the user has already set it,
  and a **PowerShell test that is written and has not yet run** — it is the harness for a
  first execution rather than the first execution, and it says so where it skips. A test
  needing a binary this machine does not have returns early rather than failing, so a green
  suite there has proved nothing about that shell.

### Fixed since the first public build

- **The permission gate an ACP agent went through classified the wrapper instead of the
  command.** A command an agent asks Tervin to run arrives as a tool named `execute`, so
  the classifier was asked about `execute {"command":"rm -rf /tmp/x"}` and answered *low* —
  the program it sees is `execute`, and no `rm` is ever parsed. Every such command passed
  the gate while the timeline beside it showed the high-risk assessment the adapter had
  computed from the same text. The tools that mean "run this shell command" are now named
  across every adapter, and the adapter's own second hole — asking the gate about a label
  the protocol makes optional — is closed with it. Earlier in the same area: the gate
  **failed open on every single tool call** because an async decision was bridged from
  inside an async context and the task died, and later it **ended every Thread at its first
  tool call**, because Tervin's word for "no objection" is not a word the protocol knows
  and any unknown answer ends the turn reporting success. The hook now prints nothing when
  Rules do not object. **None of that changes what the hook is:** it can refuse and never
  approve, and it is still non-blocking if Tervin is unreachable, so an unreachable Tervin
  does not stop your work and does not check it either. The session's permission text says
  so, and the hook writes that the call was not checked rather than failing quietly.
- **The multi-line paste warning arrived after the paste had run.** The listener was
  registered on the same element xterm registers its own on, earlier, and xterm's handler
  never consults whether the event was prevented — so "Paste 2 lines?" rendered while the
  two lines were already on their way to the shell. That is an observation wearing the
  clothes of a gate. It attaches on the ancestor in the capture phase now, proved by
  reverting it and watching the test fail with the shell's own echo in the message.
- **Switching tabs closed the shells in the tab you left**, and opening History closed every
  pane in the workspace: the pane tree rendered only the active tab, and a pane's teardown
  closes its process. Panes now mount on first view and are hidden rather than unmounted.
  The same defect had a second form — **every pane reshape silently killed shells.**
  Splitting closed the pane you split, closing one half of a split closed both, and zooming
  ended every shell in the tab. All measured against a real spawn log rather than inferred.
- **A pane's directory still did not follow `cd`, after a release said it had been fixed.**
  The event names a pane by the id the *backend* generates, and the store keys panes by the
  id the interface made before the shell existed, so the listener looked one up in the
  other, found nothing, and did nothing quietly. It now lives in the one place both ids
  exist. Its sibling: left- and right-clicking the same underlined file opened two different
  files, because the link provider had captured the directory the pane was *spawned* in
  while the context menu followed `cd`.
- **A restored pane could come back empty and then lose the output for good.** The restore
  hung off frame callbacks, which a window that is not on top can have throttled, so the
  path that actually starts the shell ran without it — and the save that followed deleted
  what the restore had not read yet. Both routes go through one latched start now, and live
  keys are kept for one generation.
- **Ten IPC commands were defined and never registered**, while the interface invoked all
  ten by name. Saved commands, command history, directory jump, SSH reachability, SSH key
  status and the colour-scheme reply had therefore been failing in the shipped application.
  The suite could not see it because the interface tests stood in for that boundary and one
  of the failures was swallowed by an empty catch. A static test now fails when an invoked
  name is not registered.
- **A released Tervin reported every installed agent as missing.** An application launched
  from Finder inherits launchd's four-entry PATH rather than the shell's, so Homebrew was
  invisible — Tervin blaming the user's machine for its own short PATH. Resolution now runs
  once over both the inherited PATH and a login-shell probe (a *login* shell, because
  Homebrew's line lives in a file only that reads), every adapter spawn takes the resolved
  absolute path, and the answer is four-way: on PATH, on the login PATH only, not installed,
  or unproven — because "installed somewhere Tervin cannot see" and "not installed" need
  different sentences.
- **Seven CSS custom properties were read in production and defined nowhere**, and CSS gives
  no error channel for that: a declaration containing an undefined variable is dropped at
  parse time. Every overlay drew square corners, every dialog title at inherited size, the
  sticky command header in generic monospace, and three list overlays lost the fill on their
  selected row. **No font had ever loaded** either — the file the design document pointed at
  did not exist and the typeface it named has never been in this repository. Both are fixed,
  with the interface and monospace faces bundled as subsetted local files.
- **Input written a moment too early was destroyed, not delayed.** A line editor discards
  what is already queued when it starts reading, so a command could run one character short
  — a command that does not exist rather than a useful error. Input is now held until the
  child takes the terminal out of canonical mode, bounded, because plenty of programs read
  canonically for their whole life and must not be held.
- **Tervin reported its own gate failures as the user's configuration.** Detection matched a
  flag the runtime echoes back only when a hook *blocked*, so the flag was present whenever
  the gate worked and absent every time it broke: Tervin found its own dead socket, saw no
  flag, and blamed the user's hooks at the one moment the distinction carries weight.
- **A failed probe hid the profiles somebody had configured.** One command answered two
  unrelated questions — what is in the config file, and what is installed on this machine —
  so a subprocess failing anywhere threw away a perfectly good profile list and showed "no
  agent profile configured". They are two commands now, and the shell probe is bounded.
- **Every local `cd` looked like it had happened on another machine.** The parser treated
  only an *empty* host as local while the shells announce a hostname, so recent directories
  stayed empty after weeks of use and a pane's directory never moved from where it spawned.
- **A pane inherited the environment Tervin was launched from**, including a marker that
  makes an agent conclude it is a child session and stop saving transcripts, and eighteen
  variables from the build tool that told the shell it was running inside a package script.
- **Output was being dropped in front of a marker** whenever a prompt sequence began in an
  earlier read that the pump had already coalesced into the same chunk; the assembler now
  carries the marker's head across the reads it spans. In the same pass: a **bash pane
  silently got no shell integration**, because a login bash reads neither of the flags it
  was being given, and `--norc` — the escape hatch the manual test hands a reader — was
  dying on a usage dump because bash stops accepting long options after a short one.

## 0.1.0

First public build.

### A sticky header says which command you are reading

- Three screens into a build log, the command that produced it has scrolled away and
  nothing on screen says what you are looking at. A small header now pins that command to
  the top of the pane while its own line is out of sight.
- **It appears only once the command's line has scrolled above the viewport.** While the
  line is still visible the header would duplicate what you can already read, which is how
  a sticky header turns from useful into clutter.
- **Nothing over a full-screen program.** vim and htop draw their own interface, and what is
  on screen then is not a Block's output.
- It is pinned over the output rather than pushing it down. Taking a row away mid-session
  would reflow everything and misalign a full-screen program, and the shell was already
  told how many rows it has.
- Positions come from xterm's own markers, which move with reflow and dispose themselves
  when their line leaves scrollback. A marker is registered inside a write callback rather
  than immediately: `term.write` is buffered, so at the moment the event arrives the bytes
  that moved the cursor may not have been applied, and the marker would land a line or two
  off.
### Search every command you have ever run

- **⌘R searches your whole command history**, across every pane and project, and says
  whether each command **failed the last time you ran it**. That last part is what a shell's
  own `Ctrl-R` cannot do: it searches one shell's history, on one machine, with no idea
  whether the command worked.
- Ranked by fuzzy match combined with frecency, so twenty runs of one command make it easy
  to find rather than filling the list with twenty rows.
- Scoped to every project by default. "That command from the other repo" is the reason this
  beats a shell's history, so narrowing it by default would remove the point. There is a
  toggle for the current project.
- Like the other pickers, it fills the command in and leaves the newline to you. Reusing a
  command from last week is exactly when you want to glance at it, because it may name a
  branch that no longer exists.
- The status reported is the **most recent** run, not the best one. What someone wants to
  know before rerunning something is whether it worked last time.

### Fixed: two defects in the test suite from an earlier conflict resolution

The `ConnectionsPanel reachability` suite had been duplicated, and the `SavedCommands`
suite lost, when I resolved a conflict by taking one side of a file wholesale. Both are
restored, and the duplicate is gone.

### SSH keys: knowing before it asks

- Connections now say **"key not loaded"** for a host whose key is not in the SSH agent, so
  a passphrase prompt is never a surprise. The tooltip gives the `ssh-add --apple-use-keychain`
  command to fix it.
- **Tervin does not store passphrases, and will not.** That would make it a place worth
  attacking, duplicate what the operating system already does properly, and buy nothing that
  `ssh-add --apple-use-keychain` does not already give you. The problem actually worth
  solving is narrower: knowing a connection is about to ask.
- **No private key is ever read.** Identity is established by fingerprint: `ssh-add -l`
  reports what the agent holds, `ssh-keygen -lf` computes one from the *public* half, and
  the two are compared. Matching on the agent's comment field would have been easier and is
  wrong, because a key loaded under a different comment would be reported missing.
- A key whose public half is missing is reported as **not checkable**, not as missing: it
  may well be in the agent, and saying otherwise sends someone looking for a problem that
  is not there. An unreachable agent is likewise "unknown" rather than "not loaded".
- A loaded key shows nothing at all. A row decorated with "fine" for every host is noise
  that hides the one that is not.
### Codex, read over `codex exec --json`

- Codex prints structured JSONL, so every message, command, file change and token count
  arrives as **data** rather than text scraped off a screen.
- **Built against the real thing, not documentation.** `codex exec --json` was run against
  codex-cli 0.146.0 and its stdout captured; the item vocabulary comes from
  `codex app-server generate-json-schema`, which the binary generates itself.
- One finding that matters more than it looks: **stdout is pure JSONL and the tracing logs
  go to stderr.** A reader that merged them would try to parse a log line as an event on
  every reconnect.
- **Where the format was genuinely ambiguous, both readings are accepted.** The `exec`
  envelope is snake_case and the app-server schema is camelCase, and *both* spellings of
  `commandExecution` appear in the binary, so every field carries an alias for the other
  casing rather than a guess that might be wrong.
- **Codex is read-only, and Tervin says so.** `codex exec` is one non-interactive turn:
  nothing to send a follow-up down, and no permission request to answer. Tervin Rules
  cannot gate it, and the capability strip states that instead of offering an approval
  control that would never fire.
- Its `exitCode` is nullable in its own schema, so a command with no reported status keeps
  its outcome and shows no number. A **declined** command is reported as a refusal rather
  than a failure, it never ran, and credited to Codex rather than to Tervin Rules.

### Saved commands, with the parts that change named

- Half the commands anyone runs are a shape with one thing different: deploy to *this*
  environment, tail *that* service. Shell history gives you the last one you happened to
  type, which is the wrong instance of the shape more often than not, so people keep a
  scratch file and copy out of it. **⇧⌘S is that file**, with the holes made explicit:
  `kubectl logs -f {{service}} --namespace {{env:staging}}`.
- **It fills in and does not run.** A saved command is often the destructive kind, and
  seeing the filled-in line before sending it is the whole safeguard.
- **A hole left blank stays visible in the command.** `rm -rf {{path}}` with nothing filled
  in must not become `rm -rf`: a command that fails loudly beats one that runs with an
  argument silently missing.
- **The parser is deliberately narrow.** A hole is exactly `{{name}}` or
  `{{name:default}}`. `${HOME}`, `awk '{print $1}'`, a JSON body and `mv x.{txt,md}` are
  ordinary text and survive byte for byte: treating any brace as a hole would corrupt the
  command someone saved, and they would only find out when it ran.
- Parsing and rendering happen in Rust, not in the UI. A second implementation would
  eventually disagree about `${HOME}`, and the disagreement would be a broken command.
- A name repeated in a template is one parameter filled in both places, and saving over an
  existing name refines it without resetting how often you have used it.
### `cd` knows where you have been

- **⌘J jumps to any directory a pane has sat in**, ranked by how often you go there and
  how recently, then by what you typed. An empty box shows where you usually are; a typed
  one shows the thing you mean. This is what people install `z` or `autojump` for.
- It **fills in `cd` and leaves the newline to you**. Running a command in someone's shell
  because they pressed Enter in a picker is a more surprising thing than filling it in, and
  a wrong path is trivial to fix before sending.
- A directory that has since been deleted is **shown struck through with an offer to
  forget it**, not hidden. Quietly dropping it looks like a lost result, and "gone" is
  exactly what someone needs to know before wondering why `cd` failed.
- Bound to **⌘J**, not Tab. zsh and fish completion is better than anything Tervin would
  write for arbitrary commands, and taking Tab would replace something good with something
  worse.

### Fixed: a pane's directory never updated after it opened

`pane://cwd` had been emitted since Blocks existed and nothing listened to it, and
`BlockEvent::CwdChanged` did not carry a pane id, so nothing *could*. A pane's directory
stayed whatever it was when it spawned, which made the status rail stale, saved the wrong
directory into a restored session, and made per-pane completion impossible.

With that fixed, `@path` completion in the composer is now scoped to the focused pane's
directory, so `@src/…` in a split means that pane's `src` rather than the project root's.
### Commands an agent ran are Blocks now

- A command an agent runs is the same kind of thing as one you ran, so it becomes a
  **Block**: searchable with the rest of your history, bookmarkable, with parsed
  diagnostics you can jump to. `Block::thread_id` existed for this and had never been set.
- **It does not claim an exit code unless a runtime reported one.** An ACP terminal
  reports a real status; Claude Code reports success or failure and nothing more, and the
  0/1/130 on its events is Tervin's inference. A Block from the latter carries no number
  and says *"no exit status reported"*: because an exit code is the one field people read
  as fact, and a fabricated one is worse than an admitted gap.
- **It says the log is partial, and for the right reason.** Adapters pass a bounded
  excerpt, which is a different thing from a shell Block hitting the capture limit:
  showing the wrong reason would send someone looking for a setting that is not involved.
- A Block an agent ran is **marked as such** in the list. In a mixed list that is the
  difference between "I did that" and "an agent did that", which changes how a failure
  reads.
- This covers agents Tervin launched *and* one you ran yourself in a pane: a `Bash` call
  in a session transcript now produces a real command with its stdout and stderr, paired
  to its own call by id rather than by position.

### Programs in a pane are told when the theme changes

- Tervin ships fifteen themes, and switching between them is a normal thing to do, but
  until now a program in a pane never learned the background had changed, so a
  light-theme editor stayed styled for a dark one.
- DEC mode **2031** is now tracked per pane, `CSI ? 996 n` ("is your background light or
  dark?") is answered, and a pane that subscribed is told when the theme changes.
- The report goes **only** to programs that asked. Sending an unsolicited `CSI ? 997` to
  a shell that never enabled the mode would put stray characters on its command line.
- The scanner records queries rather than answering them, for the same reason it does not
  answer an OSC 52 clipboard *read*: the reply travels back as input to the program, so it
  belongs where the rest of Tervin's writes are made, not inside a byte tap.
- Light or dark is read from the theme's own declaration rather than measured from its
  background colour, because the theme's author already decided.

### The workspace comes back when you reopen it

- **Tabs, splits, each pane's directory and its recent output are restored on launch.**
  Losing the arrangement you built, four panes, each in the right place, one on a remote
  host, is the cost that keeps people running tmux under a terminal that cannot do this.
- **The processes are not revived, and each pane says so.** They exited with the app. A
  restored pane starts a fresh shell below its old output, under a line reading *"restored
  from your last session; nothing above is running"*: because a restored screen is
  otherwise indistinguishable from a live one, and someone could believe a command is
  still going.
- Restored output is written straight to the terminal and never through the PTY, so
  replaying it cannot fabricate Blocks for commands that already ran.
- A pane's saved output is only returned if the pane is running **the same program**. A
  local shell's history cannot reappear inside an SSH session, which on a remote host
  would be misleading in a way that matters.
- Panes hosting an agent Tervin launched are deliberately left out: that session is gone,
  and reopening it as a bare shell would be a different thing wearing its title. Those
  Threads are on disk and reachable from History.
- Output is capped, kept in the same local database as Blocks, ages out on the same
  retention window, and is **deleted the moment the setting is switched off**, which the
  UI says at the time rather than leaving to be discovered.

### Agents you start yourself are now part of the workspace

- **Open a pane, type `claude`, and it becomes a Thread.** Titled after your first
  prompt, with the replies, tool calls and file changes on the timeline, and searchable
  in prompt history afterwards. Nothing to install and nothing to configure.
- It works by reading `OSC 777;notify;warp://cli-agent`, which Claude Code already
  emits, and then the transcript it already writes: the sequence and its fields were
  captured from a real PTY rather than taken from documentation. Verified that it is
  *not* gated on `TERM_PROGRAM`, so Tervin setting its own does not suppress it.
- **An observed session is read-only, and says so.** Tervin has no channel to a process
  it did not spawn, so the Thread shows an explanation instead of a composer rather than
  a text box that silently does nothing.
- Only the interactive TUI announces itself; `claude -p` in a pane is a Block like any
  other command. And Tervin Rules do not gate a session you started by hand: that gate
  is installed when Tervin launches the agent.
- Any agent adopting the same envelope is picked up the same way.
- A desktop notification requested over OSC 777 is surfaced in Tervin's notice rail
  rather than raised as a system notification: a process asking for one is not the same
  as the person wanting one, and the request can come from a remote host.

### Every component is reachable, and tested where it mounts

- A static test now fails the build if a component is imported nowhere. It caught
  `GitPanel` and `ConnectionsPanel`: both complete, both unreachable, both the same
  shape as the crash that shipped in History. `GitPanel` now sits beside the diff in
  Review; `ConnectionsPanel` opens on `⇧⌘O`.
- Surfaces are mounted in tests against the data that actually breaks rendering: null
  exit codes, a mid-rebase detached HEAD, an unusable SSH pattern, control characters,
  a command long enough to be a paste accident.

### The permission gates became real

- **Claude Code now has a genuine pre-execution gate**, through a `PreToolUse` hook that
  answers over a Unix socket. A refusal stops the tool before it runs: verified against
  the real CLI, not against documentation.
- Tervin **never answers `allow`** through a hook, only `deny` or `defer`. `allow` would
  skip Claude Code's own permission checks, and a safety feature that disables another
  safety feature is not one.
- A capability is upgraded **by evidence, never by configuration**. `claude --help`
  states that settings files failing validation are silently ignored, so an installed
  gate that has never fired is indistinguishable from no gate, and is reported as
  unproven until it fires.
- The hook gate **fails open** by design: any exit code but 2 is non-blocking, so an
  unreachable Tervin does not stop your work. The session's permission text says so, and
  the hook writes `This tool call was NOT checked against Tervin Rules` rather than
  failing quietly.

### One adapter for every ACP agent

- Gemini CLI, GitHub Copilot CLI, Claude Code via the Zed bridge, and anything else
  speaking the Agent Client Protocol: added from Settings by command line, with no
  release needed. Under ACP the agent *blocks* waiting for Tervin's answer, which is a
  stronger gate than a hook.
- Tervin hosts the agent's filesystem and command work, confined to the project root
  after symlink resolution, refusing credential-shaped files, and routing every command
  through Tervin Rules first.

### Local models

- LM Studio, Ollama, vLLM, llama.cpp, and any OpenAI-compatible endpoint. A new
  `Conversational` tier says plainly that a model answers and cannot act, rather than
  dressing it up as an agent with most capabilities switched off.
- Token counts are reported; **no price is invented** for a model on your own machine.

### Moving work between agents

- **Hand off** turns a Thread into a briefing another agent can read: task, plan, files,
  commands and exit codes, tests, open problems, and what was refused. It drops reasoning
  traces, because a receiving model reads a predecessor's thinking as established fact,
  and it states what it left out.

### History

- A **History surface**: every command searchable months later by its output as well as
  its text, which a shell's history cannot do.
- **Agent prompts are searchable too**, with a 30-day retention window. Blocks are never
  pruned: a command and its output stay useful for years, while a transcript does not.

### Prompt editing

- `native`, `emacs`/readline, and `vim` modes for the composer. `⌘⏎` sends and plain `⏎`
  is a newline, because a prompt is usually several paragraphs.

### Layout

- The tab strip can live on any of the four sides, and `+` makes a tab rather than
  splitting the current one, which used to make a tab look like it had been renamed.
- A **file explorer**, lazily loaded. Clicking a file types its shell-quoted path into
  the focused pane rather than opening an editor.

### Fixed

- **A spurious macOS media-library prompt on every launch.** The file index rooted at the
  home directory walked `~/Music`, and macOS asks about your media library when anything
  reads it. Five hypotheses were eliminated first: it is not in the Info.plist, no media
  framework is linked or loaded, it happens with the canvas renderer as well as WebGL,
  and a hardened runtime with no media entitlements does not stop it.
- **Keystrokes reached the terminal while a dialog was open**: including `Return` in an
  approval sheet, which ran a command instead of answering a question about running one.
- **`shutdown()` leaked the agent process.** `AsyncWrite::shutdown` does not close a
  child's stdin, so the agent never saw EOF and outlived the session.
- **A profile's binary and arguments were ignored**, and empty environment values were
  *set* rather than removed, so `CLAUDE_CONFIG_DIR=""` selected the wrong account and
  produced a 401 that looked like an expired login.
- **A deadlock in `permissions()`**: two `lock()` calls in one struct literal, where the
  temporaries live to the end of the statement and the lock is not reentrant.
- A cancelled model turn hung forever if the server went quiet.
- Fuzzy matching is **17× faster** on a specific query and **1.9× faster** on the worst
  case: a subsequence prefilter plus reused scratch buffers. See docs/PERFORMANCE.md.
