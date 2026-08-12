# End-to-end verification

> **Runs 3rd of 25 for the harness and behavioural coverage; the visual-regression half is
> pinned to 22nd, immediately after Paper Chrome.** The split is a constraint rather than a
> preference — see below. The `23` in this filename is an identifier, not a position, and
> both numbers above are read from `docs/v1/ORDER.json`, which carries the visual half as
> its own entry, `23-e2e-verification.md#visual`.

## Context

This project's testing standard is *"test against the real thing, or say plainly that you
did not"*, and it is honoured everywhere except one place: **nothing tests the assembled
application.** Real PTYs drive real `vim`; a real ACP agent speaks over a real pipe; a
hand-written SSE server exercises the model adapter. But no test opens the window.

The cost of that gap is written down all over this roadmap. Spec 02 could not assert its
own headline claim — jsdom does not resolve `var()` in `getComputedStyle`, so "every
overlay has visible corners" was left to a screenshot. `docs/MANUAL-TEST.md` opens §4 with
*"Nothing here is covered by the automated suite"* and then lists the product's central
claims. And the bug spec 01 found — ten IPC commands defined and never registered, so six
features failed at runtime — was invisible precisely because `surfaces.dom.test.tsx` spies
on the `api` module instead of crossing it.

**The foundation already exists** on branch `tauri-e2e-debug` (`af81055`), and it solved
the part that was genuinely hard. macOS has no WKWebView driver, so `tauri-driver` cannot
run here at all — Apple ships no WebDriver for WKWebView, and Tauri's own documentation
supports only Linux and Windows on the desktop. The route through is
`@wdio/tauri-service`'s embedded provider: `tauri-plugin-wdio-webdriver` compiles into the
binary and serves W3C WebDriver from inside the app, with no external driver.

Two things that branch got right and this spec must not undo:

- **The plugin is behind an `e2e` Cargo feature, off by default.** It can script the
  window, so shipping it would put an automation endpoint inside a terminal that runs
  shell commands. `cargo tree -p tervin-app -e normal` shows no wdio crate without the
  feature.
- **The upstream guide's own recommendation is wrong and was rejected.** It suggests
  `[target.'cfg(debug_assertions)'.dependencies]`; Cargo does not evaluate
  `debug_assertions` when selecting dependencies, warns, and links the crate into the
  release build anyway — the exact opposite of the intent.

## Why the visual half cannot run early

Behavioural tests keyed to what the app *does* survive a restyle. Baselines keyed to what
it *looks like* do not. Twenty specs sit between here and Paper Chrome, and they add five
surfaces, delete an entire information architecture, change both themes and replace the
typeface. Baselines captured now would be regenerated on nearly every spec, and a baseline
regenerated that often stops being a test and becomes a formality.

So: the harness, the fixtures and behavioural coverage land 3rd, where they verify
everything after them. Pixel baselines land once the thing being pictured has stopped
moving.

## The three lanes, and what each may claim

Naming these matters, because two of them are weaker than they look and the difference
must be stated rather than blurred.

**Lane 1 — the real application on macOS.** The `e2e` feature, the embedded WebDriver, a
real window, a real PTY, real SQLite, real IPC. This is the primary lane and the only one
that may claim a behaviour is verified end to end.

**Lane 2 — headless UI in a browser.** Vite dev server, no Tauri. Fast, runs on any
runner, no windowed session needed. **It cannot cross the IPC boundary**, so anything it
touches must be genuinely not-under-test: routing, keyboard scoping, overlay focus, layout
at widths, empty states. The moment a scenario needs a Block or a Thread, it belongs in
lane 1. A lane-2 test that fakes `invoke` to assert backend behaviour is mocking the thing
under test, and this repository's standard forbids it.

**Lane 3 — visual.** Screenshots from lane 1. Split in two: capture-and-attach runs from
the start and is evidence for a human; pixel-diff baselines start after Paper Chrome.

## Slices

### 23.1 — Adopt the harness and give it a home
Take the `tauri-e2e-debug` foundation as the base rather than rebuilding it. Establish the
layout — `tests/e2e/` for scenarios, `wdio.conf.ts`, `scripts/e2e-spec.mjs`, artefacts to a
gitignored directory — and the two scripts: `pnpm e2e` (local, headed) and `pnpm e2e:ci`.

Keep the throwaway `HOME` that branch already uses. A test writing the developer's real
`workspace.sqlite3` would be a bug of exactly the kind `MANUAL-TEST.md` warns about when
it tells you to point test agents at `~/tervin-testbed` and never at Tervin's own source.

*Exit:* `pnpm e2e` runs the existing font scenario green on a clean checkout. The `e2e`
feature is still absent from `cargo tree -p tervin-app -e normal`.

### 23.2 — Fixtures: a known workspace, built not assumed
Every scenario needs a starting state, and it must be constructed rather than inherited.
`scripts/testbed.sh` already builds `~/tervin-testbed` — a real repository with a genuine
failing test and a dirty tree — for manual work. Reuse its reasoning: a throwaway `HOME`,
a seeded `workspace.sqlite3`, a git repository with known Blocks and known history.

Determinism is the whole game here. A scenario that depends on the developer's shell,
theme, or `~/.ssh/config` passes on one machine and fails on another, and an
intermittently red suite trains people to re-run rather than read — which `HANDOFF.md`
already records as a live problem.

*Exit:* two consecutive runs on the same machine produce identical results, and a run on a
machine that has never opened Tervin produces the same.

### 23.3 — Cover `MANUAL-TEST.md`, and mark what cannot be covered
`docs/MANUAL-TEST.md` is already the specification for this slice: it is ordered so an
early failure tells you not to trust what follows, and it exists precisely because none of
it is automated. Walk it and convert what can be converted.

Highest value first, and §8 is not a close second:

> **§8 The permission gate.** *"The most important section. Tervin's central claim is that
> it can stop an agent, and this failed open on every single call until recently."*

An e2e test that proves a denied tool call did not execute — the command did not run and
the agent was told why — is the most valuable test in the product. It is also the one the
`TERVIN_LIVE_CLAUDE` opt-in currently covers only against the real CLI.

Then: §1 a pane is a clean shell and the first character is not eaten; §4.2 Blocks survive
a relaunch, which is the one that proves persistence rather than in-memory state; §4.3
session restore showing *"nothing above is running"*; §4.5 every picker fills the pane and
does not run; §4.8 graceful failure on a nonexistent binary and a `kill -9`'d shell.

**Where an item cannot be automated, write that down in `MANUAL-TEST.md` next to it rather
than dropping it.** Anything needing a real Claude account, a real SSH host, or a human
judgement about legibility stays manual, and the document should say which items the suite
now covers so a reader knows what is left for them.

*Exit:* a named list of `MANUAL-TEST.md` items now automated, and each remaining item
annotated with why it is still manual.

### 23.4 — Lane 2: the headless browser suite
Vite dev server, a browser driver, no Tauri. Scope it to what genuinely does not cross
IPC, and put the boundary in the config rather than in each author's judgement.

Good candidates, all currently untested anywhere: keymap context scoping (an overlay takes
the keyboard and the terminal gives it up, which is `overlayOpen()`'s single guard);
unhandled keys reaching the terminal rather than being swallowed; the width thresholds
from spec 09, where collapse-never-squeeze is a layout claim with no test; and every empty
state.

*Exit:* the lane runs on a Linux runner with no display server and no Tauri build, in
under two minutes.

### 23.5 — CI: both lanes, and an honest failure mode
Add to `.github/workflows/ci.yml`. Lane 2 anywhere; lane 1 on `macos-14`, which the Rust
job already uses.

Two things to establish rather than assume. Whether a GitHub macOS runner gives a windowed
session the embedded WebDriver can drive — **verify it on a real run before claiming the
lane works in CI**; if it cannot, say so in the workflow and keep lane 1 local-only rather
than leaving a job that passes by doing nothing. And mirror the existing Rust job's guard,
which fails the build when `vim`, `less` or `zsh` are missing specifically so silent skips
cannot hide: an e2e job that skips every scenario must go red, not green.

Artefacts — screenshots, the WebDriver log, the app's stderr — upload on failure. A red e2e
run with nothing to look at costs more than it saves.

*Exit:* CI runs both lanes. A deliberately broken selector turns the job red and uploads a
screenshot showing why.

### 23.6 — Lane 3a: capture and attach
Screenshot at the end of every scenario and on every failure, into the artefacts
directory. No comparison yet — this is evidence for a human, and it is what spec 02 needed
and did not have when it could not assert its own headline claim.

*Exit:* a failing scenario produces a screenshot showing the state at failure.

### 23.7 — Lane 3b: visual regression, after Paper Chrome
**Runs 22nd, not 3rd** — `ORDER.json` schedules it as its own entry,
`23-e2e-verification.md#visual`, immediately after the design pass. Baselines for the
surfaces that exist once the redesign has landed, in both Paper and Graphite, at the widths
spec 09 defines.

This is where the claim spec 02 could not make finally becomes mechanical: overlays have
the corners their tokens specify, the well is the darkest surface on screen, and no text
renders below 10.5px — each asserted against a rendered frame rather than a token file.

Two rules, because a visual suite that cries wolf gets ignored and then deleted. A
threshold and an ignore-list for genuinely non-deterministic regions, both with a comment
saying why. And a documented way to regenerate baselines that requires the diff to be
looked at, because a one-command blind regeneration is how a visual suite stops being one.

Until this lands, the absence is written where a reader meets the frames rather than only
here: `docs/TESTING.md` says beside the capture lane that nothing compares a screenshot to
anything, `docs/MANUAL-TEST.md` §10b says the same next to the one section that is a
picture, and every run drops a `README.txt` into `artifacts/e2e/screenshots/` saying it
again. A directory of PNGs left to speak for itself reads as a regression suite to anyone
who did not write it, and that reader is holding the artefacts rather than the docs.

*Exit:* changing a radius token turns the suite red and produces a diff image naming the
surface.

## The security requirement, which is not optional

The `e2e` feature compiles a **WebDriver server into a terminal emulator that executes
shell commands**. If it ever ships enabled, it is remote code execution wearing a test
harness.

- It stays off by default and is never enabled by `tauri dev` or `tauri build`.
- A test asserts `cargo tree -p tervin-app -e normal` contains no wdio crate.
- The release workflow builds without it, and fails if the feature is on.
- Spec 22 (final security sweep) re-checks this against the shipped artefact rather than
  the source, because that is the artefact that matters.

This belongs in `SECURITY.md` under local attack surface, stated the way that document
states everything else: what it is, when it is present, and what would happen if it were.

## Verification

```sh
pnpm e2e            # lane 1, headed, macOS
pnpm e2e:headless   # lane 2
cargo tree -p tervin-app -e normal | grep -c wdio   # must be 0
```

## Sources

- [WebDriver — Tauri v2](https://v2.tauri.app/develop/tests/webdriver/) — platform support: Linux and Windows only, "due to macOS not having a WKWebView driver tool available"
- [WebdriverIO — Tauri v2](https://v2.tauri.app/develop/tests/webdriver/example/webdriverio/)
- [Choochmeque/tauri-plugin-webdriver](https://github.com/Choochmeque/tauri-plugin-webdriver) — W3C WebDriver embedded in the app, macOS included
- [danielraffel/tauri-webdriver](https://github.com/danielraffel/tauri-webdriver) — an independent macOS WKWebView driver, for context on why the embedded route was chosen
