# Implementation Plan: A browser preview an agent can be shown, never one it can reach through

**Branch**: US1 and US2 built in `5a8bd6d` ("Wave 0: attention, quick terminal, preview, ...",
2026-11-15), now in `origin/v3-p4-models`; this file written on `wave-0-plans-034-036` at `e902fd54`
| **Date**: 2026-11-19, after the code | **Spec**: [spec.md](spec.md)

**Input**: `specs/034-browser-preview/spec.md`; the plan reviewed before the code,
`docs/superpowers/plans/2026-11-14-attention-quick-browser.md` (unit D, "Revision 2" findings 1, 2,
8 and 9, and "Open on D, from round 2"); issues #135 and #149; spec 044, which depends on US3; the
tree at `e902fd54`.

## What this file is

Retrospective for US1 and US2, which are built; a pointer for US3, which is not. It says where each
requirement is in the tree and what is still open, and plans no new work. `tasks.md` holds one
line per scenario, requirement and success criterion.

## Summary, as built

The owner chose the separate process (spec, "State on 2026-11-14"). `tervin preview open <address>`
is answered by `crates/tervin-app/src/preview.rs` in `main.rs`, before the app starts, in a process
that never starts Tauri: a `tao` window and a `wry` web view with no IPC handler and no custom
protocol. A page there has no transport of Tervin's to call, which is how FR-001 is met: by
construction, rather than by closing Tauri's Channel transport to a webview inside Tervin's
process. Navigation is to `localhost`, `127.0.0.1` and `[::1]` only, asked of every frame; the data
store is non-persistent (`with_incognito(true)`); `window.open` and downloads are refused; the
window's title is Tervin's words and the address, never the page's title, and says "this page may
load from the internet", because subresources are not blocked.

Not built: US3 (every agent read, its attach request and its audit rows), which moves to wave 7
with spec 044 (#149); FR-005's content rules; FR-006's palette entry; FR-009's cap; the e2e tests
the stories name.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1.

**Primary Dependencies**: `tao` 0.35.3 and `wry` 0.55.1, now direct macOS dependencies of
`tervin-app` (`Cargo.toml`); both were already in the lock file through Tauri, so no crate is new
to it.

**Storage**: none. Nothing is written, and the web view's store is non-persistent.

**Testing**: four unit tests in `crates/tervin-app/src/preview.rs` over the pure functions
(`address`, `on_this_machine`, `may_navigate`, `title`); the CLI table test in `cli.rs`. The web
view itself is not driven by any test; what was seen of it is the spec's "State" paragraph, line
101.

**Target Platform**: macOS only. Elsewhere `show` prints that it is built for macOS only and exits 1.

## Stories to modules

| Story | Where it is built |
|---|---|
| US1 A page on this machine, beside the work | `preview::run_subcommand`, `address`, `on_this_machine`, `may_navigate`, `title`, `name_of`, `show`; `cli::WORD_PREVIEW`, `cli::VERB_PREVIEW_OPEN`, `cli::PREVIEW` (in the one `SURFACE` table, so `tervin man` and the completions carry it); the dispatch in `main.rs` |
| US2 Nothing kept, nothing brought in | `with_incognito(true)` in `preview::show`; no import code exists |
| US3 An agent sees the page only when the person attaches it | Not built. Deferred to wave 7 with spec 044 (#149) |

## Protected areas

| Area | Touched? | Where the review is |
|---|---|---|
| IPC command surface in `tervin-app` | No. No Tauri command was added: the preview is a CLI word, answered before Tauri starts. `browser_open`, which the plan reviewed, was not built. | The plan's unit D, rounds 1 and 2, both **NO-GO** for the in-process design (the Channel transport, P1). The separate process is the owner's answer to that finding. No adversarial review of the separate-process form is on record; the spec's status line calls it unreviewed, and `docs/ARCHITECTURE.md` ("The browser preview is a second process ...") records why no IPC changed. |
| The window model | Not of the app: the preview's window belongs to another process. | Same. |
| Rules engine policy, approvals, audit | No. FR-008's audit rows belong to US3 and are not built. | |
| The ledger's seal | No | |
| SQLite schema in `block-engine` | No | |
| Shell-integration hooks | No | |

## What the spec says that the tree does differently

- **Typed at a prompt, not opened from the palette.** `browser_open` would be a new IPC command and
  needs its own plan and review (spec, line 103).
- **The bar is the window's title.** A refused link is named in the title and on stderr; nothing
  offers the system browser.
- **FR-002's `browser-<n>` label is not used.** There is no Tauri window to label, so no capability
  file could name one; `capability_surface.rs` holds that each capability file binds exactly one of
  `main` and `quick`.
- **There is no capability row for the preview** in the macOS table, so FR-005's `Partial` note has
  no row to live on. The window's title carries the sentence instead.
- **On screen.** The handover of 2026-11-19 lists the preview as observed (spec line 101). What line
  101 records is the page: it loaded, its link off the machine was refused, `__TAURI_INTERNALS__`
  was undefined, a cookie and a `localStorage` value did not survive to the next run, and the exit
  codes. Line 105 says the title bar itself was not seen, "since this session may not read another
  process's windows".
- **Known gaps** (line 105): no menu, so ⌘C, ⌘V, ⌘W and ⌘Q do nothing in the window (built since, 2026-12-23: T032); macOS only.

## What could not be found

- A review of the separate-process design or of `preview.rs`.
- Any test that drives the web view: the navigation handler, `window.open`, downloads and the
  non-persistent store are tested only as far as the pure functions they call, or not at all, and
  rest on the observations of line 101.
- A test that no code path reads another browser's profile (US2's independent test).

## Source files

```text
crates/tervin-app/
├── src/preview.rs     # the whole preview: address parsing, the navigation rule, the title, the tao and wry window
├── src/cli.rs         # WORD_PREVIEW, VERB_PREVIEW_OPEN, PREVIEW in SURFACE
├── src/main.rs        # preview::run_subcommand before the app starts
└── Cargo.toml         # tao and wry for macOS

docs/ARCHITECTURE.md   # "The browser preview is a second process, because a second window could not be made safe"
```

## US3, as planned on 2026-12-18 (`feat-browser-034b`)

The design is spec 044's `security-design.md`, step C ("034 US3: an agent reads a page the person
attaches, once; D5, D6, D10"), which the owner asked for on 034 T031 and which needs only step A
(built). D6, the mark on a Thread that has read the internet, has nothing to mark yet: there are no
internet windows (step B), and a local window does not mark. So nothing here waits on the internet.

- **The verb.** `tervin ctl browser-read <read> [--preview <n>]`, one verb for the spec's four:
  `list` (ids and Tervin's own addresses, nothing the page wrote, no attach), and `screenshot`,
  `snapshot` and `console`, each attached by the person. Only a Thread Tervin launched asks, by the
  token spec 044 D8 hands it, as `browser-act` does; it need not hold a drive session.
- **Captured first, then asked.** A rule that denies is asked first, then the host asks the
  preview which address and document it shows and takes the read, outside any drive
  session (session number 0, which no drive session takes, and which the preview answers for a
  read only), and keeps the answer in memory with the document it was taken from; only then does
  the request exist, put to the person with the address the page showed in the main window as a held approval, `HumanOnce` and `Once` only, so no
  rule or earlier grant can attach for them, and a deny rule still refuses. A screenshot comes back
  as PNG bytes over the channel, and no file is written.
- **Attach once.** On approval Tervin asks the preview which document it shows; one that changed
  since the capture is refused as stale and nothing is handed over. Otherwise the captured read is
  kept for the asking Thread, and `request-status` with that Thread's token hands it over once.
  The client blocks until the request is decided, and says "the person did not attach it" when
  nobody answered before the hold ended.
- **Nobody else answers.** The socket's `answer … deny` is refused for an attach request; no MCP
  tool resolves approvals; the window's `resolve_request` is the person's.
- **Record (D10).** The ask, the hold, the person's answer and what Tervin did are audit rows naming
  the Thread's token and the site (scheme, host and port), never the page's words. An attach whose
  approval cannot be recorded hands nothing over, as a held `browser-act` is not done.

Protected surfaces touched: the control socket (a verb) and the approval path's "not done
unrecorded" rule in `resolve_request`. No new IPC command, no schema step, no rules-engine change
(the read is `ControlEffect::Reads`, the attach-for-one-read effect `read-screen` uses).
