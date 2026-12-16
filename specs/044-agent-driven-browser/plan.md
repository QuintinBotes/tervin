# Implementation Plan: A preview an agent can act on

**Branch**: `044-agent-driven-browser` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/044-agent-driven-browser/spec.md`, checked against the tree at `5049452` (`plans-018-022`).

## Summary

The owner decided on 2026-11-14 that an agent may drive the browser: pages on this machine only,
every action through Rules and the ledger, no import ever, never typing into a password field. This
plan builds that on the preview process that exists (`crates/tervin-app/src/preview.rs`) without
giving the page a route to the host. The main app starts a drivable preview as its child with an
inherited, unnamed socket pair (no path, no port); the preview reads a closed list of message kinds
on a thread that posts to its `tao` loop through `EventLoopProxy`, as `Told` already does. The person
grants a drive session in the main window to one agent's pane or Thread for one preview and one
origin. An agent asks through one new `ctl` verb, `browser-act`, under spec 040's access rule; the
main app evaluates each action with `RulesEngine::evaluate` before writing to the channel, and
writes one audit pair per action or refusal. What comes back is the page's word, labelled so.

Three things are unknown and decide how much Tervin may claim: whether wry 0.55.1 can deliver a
click or keystroke without page-visible script, whether a socket pair survives the spawn into the
`tao` child, and whether a network summary can be observed outside the page. T003 finds out before
any product code; until then "dispatched" is the most a reply says.

Nothing here is buildable before spec 040's access rule and verb machinery, and US3's reads lean on
spec 034 US3; both have a spec only.

Protected, each covered by one `review-gate.md` (T002): the rules engine's policy (a new kind of
action and its default answers); the audit rows; the IPC command surface (`preview_open`,
`drive_grant`, `drive_stop`, `drive_list`) and the `browser-act` verb; `SECURITY.md`'s statement of
what a session sends to the agent's runtime. No SQLite schema step: sessions live in memory and end
with the app. No new outbound call from Tervin's code: the preview opens loopback addresses only, and
what page script fetches is the page's own, already stated in the title.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the session row and the
grant sheet.

**Primary Dependencies**: none new. `tao` 0.35.3 and `wry` 0.55.1 (`crates/tervin-app/Cargo.toml:110-111`);
the socket pair from `std::os::unix::net::UnixStream::pair`.

**Storage**: none persistent. A drive session is an in-memory record in the main app, ended at Stop,
at the preview closing or at the app exiting. Audit rows through `Store::append_audit`
(`crates/block-engine/src/store.rs:1853`), as `ctl::audit` (`crates/tervin-app/src/ctl.rs:798`) writes them.

**Testing**: `crates/tervin-app/tests/external_control.rs` against a hand-written HTTP server on
`127.0.0.1:0` serving test pages (a click counter the test reads from the server, a password field,
a hostile page) and the real preview process started by the real binary; unit tests in
`preview.rs` and a new `preview_control.rs`; `rules-engine` unit tests for the new kind.

**Constraints**: no `with_ipc_handler` and no custom protocol in the preview, held by a source scan;
no message kind carries a cookie, storage value or profile path; denied actions reach nothing
(SC-001); one audit pair per verb (SC-002); nothing after Stop (SC-005); typed text at most 4096
bytes; `wait-for-text` at most 30 s; summaries at most 100 rows (`mcp_server::MOST_ROWS`).

**Scale/Scope**: one new module (`preview_control.rs`), edits to `preview.rs`, `ctl.rs`, `cli.rs`,
`rules-engine/src/policy.rs` and `classify.rs`, the Agents surface, `SECURITY.md`,
`docs/EXTENSIBILITY.md`, `docs/ARCHITECTURE.md`, the man page.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Tervin says "dispatched", "refused", "timed out", never "the page changed"; page text is `untrusted_page_text` with `observer: "page"`; driving is `Partial` while 034 FR-005 is unobserved; a secret field declared as `type="text"` is named as not caught. |
| II Real-thing testing | Pass | The real preview binary, a real loopback server counting requests, a real socket pair. |
| III Consent | Pass | Only the person opens a drivable preview and grants a session; no verb, tool or command grants or extends one; Stop in two places. |
| IV Gate integrity | Pass with required review | A new action kind and its defaults, audit rows, four commands and one verb: T002 before every `[REVIEW]` task. Approvals are drawn in the main window, never in the preview. |
| VII One list | Pass | `preview::on_this_machine` and `address` stay the one test of "this machine"; the verb sits on 040's surface, not a second socket. |
| VIII Smallest change | Pass | No new process type, no MCP tool, no persistence; `ctl::audit` and `send_text`'s evaluate-then-act order are reused. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `run_subcommand` (`preview.rs:94`), `Told` (`:123`), the no-IPC
comment (`:150`), `with_incognito(true)` (`:153`), `on_this_machine` (`:48`), `may_navigate` (`:58`),
`title` (`:66`) ending "this page may load from the internet"; `main.rs:72` answers `tervin preview`
before the app starts; nothing in `crates/` outside `preview.rs` and `cli.rs` names `WORD_PREVIEW` or
`VERB_PREVIEW_OPEN`, and `ui/src/lib/api.ts` has no preview command, so the main window opens no
preview; `RulesEngine::evaluate(action, kind, ctx)` (`crates/rules-engine/src/policy.rs:503`) with
`ActionKind { Command, FileWrite, FileDelete, ToolCall, NetworkRequest }` (`:417`);
`ActionContext::agent` (`:226`) and `::external` (`:313`); `send_text` (`ctl.rs:845`), `audit` (`:798`),
`audit_pair` (`:812`); nine `ctl` verbs (`cli.rs:43-60`); `MOST_ROWS = 100`
(`crates/tervin-app/src/mcp_server.rs:89`); `external_control.rs` exists in `crates/tervin-app/tests/`.

### Already built

- The preview process (034 US1 and US2), committed in `5a8bd6d`. Nothing of 044: no channel, no
  session, no verb, no action kind, no bar.

### Where the spec is wrong or stale

1. **"Spec 040 gives each agent an identity the audit row can name" does not hold.** 040's FR-002
   establishes a user id and a peer process id, and its owner decision is one access rule for every
   verb, processes started in a Tervin pane by default. The `tool` a request names is a self-report
   (`ActionContext::external`). So a session is granted to a pane or a Thread, not to a name: the
   verb is accepted only from a peer whose process descends from that pane's or that Thread's
   process, and the audit row names the pane or Thread and the self-reported tool as
   "(self-reported)".
2. **The spec's own owner decision is taken**: driving is wanted, on the terms above. The other
   three decisions remain open (T020, T024, T025).
3. **`docs/ARCHITECTURE.md:2001-2017` moved** to `:2110` ("The browser preview is a second process").
4. **Spec 034's status line says US1 and US2 are uncommitted**; they are in `5a8bd6d`. 034 has no
   plan, so its FR-006 (`browser_open`) and US3 (per-read attach) have no tasks to wait on; T008
   builds `browser_open` under 034's name so there is one opener.
5. **`ctl` reads write no audit row** and the spec says not to copy that; under 040 every verb
   shares one access rule, and this plan writes an audit pair for every `browser-act` read as well
   as every action.
6. **A bar of Tervin's own (FR-011) has no mechanism yet.** A second webview would be a second page;
   T003 finds out whether a native view above the web view is reachable from `tao` on macOS.
7. **Under spec 048** the session row belongs on Agents (048 T063) and the approval on the Terminal's
   approval path (048 phase 3); there is no Browser surface.
8. **T003, answered 2026-12-16** with a throwaway program outside the tree, on macOS 27.2.1
   (26B131), wry 0.55.1, tao 0.35.3, against a page served from `127.0.0.1`:
   1. **A click and a keystroke without page-visible script: yes, by one route.** An `NSEvent`
      handed straight to the web view (`mouseDown:`, `mouseUp:`, `keyDown:`, `keyUp:`) reached the
      page as `isTrusted == true`, with the window neither key nor active. The same events given
      to the window (`sendEvent:`) reached nothing in an app that is not frontmost, also after
      `makeKeyAndOrderFront:`. Finding where to click needs the element's box, which only script
      knows: script run in a `WKContentWorld` of Tervin's own was not visible to the page (a
      global it set read `undefined` from the page). So a reply may say "dispatched to the page as
      a click at the element's box"; it may not say what the page did with it, and the page sees
      the event as the person's.
   2. **The socket pair through `Command::spawn`: yes.** `UnixStream::pair` opens both ends
      close-on-exec; the child's end has it cleared in `pre_exec`, which also closes every other
      descriptor above 2 (one left inheritable on purpose was closed in the child). The child read
      the line on a thread that posted to `EventLoopProxy`, and saw end-of-file when the parent's
      end closed.
   3. **A network summary outside the page: yes, through WebKit's private API.** In a local window
      the guard sees nothing (macOS sends this Mac's own addresses round a proxy, `spikes.md`). The
      view answers `_setResourceLoadDelegate:`, and the delegate was told of every load, the page
      and its `fetch`, with address and status, from outside the page. It is private, like the
      `_features` the window already uses, so it is checked with `respondsToSelector:`, and a Mac
      without it gives no summary rather than the page's word.
   4. **A native bar above the web view: yes.** With the view made as a child and given the window
      less 32 points, a label and a Stop button added to the window's content view sit outside its
      frame: a hit test at the bar found the button and one on the page found the web view, and
      `performClick:` reached the button's own target. The page cannot draw there.

   None is a "no", so no decision in the security design is held up by them. The bar is built in
   T009 on answer 4; answers 1 and 3 are for T013 and T015.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| "Open preview for an agent", the grant sheet, the session row with Stop and last action | Agents (048 T063) and the palette | 4 |
| A held browser action's approval | The approval in the Terminal and Agents (048 phase 3, T063) | 4 |
| The preview's own bar | The preview process, not React | none |

## Open questions

- **Q1** Reads inside a session: does the grant cover them until Stop, or does each read need the
  person's attach (034 FR-007)? Default: the grant covers reads for that preview until Stop. T020.
- **Q2** Is a session bound to the origin it was granted on? Default: yes; a navigation to another
  port ends it. T024.
- **Q3** The new action kind's default answers. Default: allow click and wait, ask on the first `type`
  per session and on every `navigate`. T025.

## Project Structure

### Documentation (this feature)

```text
specs/044-agent-driven-browser/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/preview_control.rs  # NEW: message kinds, bounds, secret-field rule, staleness
crates/tervin-app/src/preview.rs          # --control-fd reader thread, Told::Act, the bar
crates/tervin-app/src/ctl.rs, cli.rs      # browser-act verb under 040's access rule
crates/tervin-app/src/lib.rs              # preview_open (browser_open), drive_grant, drive_stop, drive_list
crates/rules-engine/src/{policy,classify}.rs   # the browser action kind and its defaults
crates/tervin-app/tests/external_control.rs
ui/src/surfaces/agents/, ui/src/lib/api.ts
SECURITY.md, docs/EXTENSIBILITY.md, docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A spike task before code (T003) | Three platform facts decide what Tervin may claim | Building on `evaluate_script` and finding later that the page can see and intercept every action would mean the claims were wrong from the start |
| Grant to a pane or Thread, not to a named agent | 040 identifies a process, not an agent | A name the caller writes is a self-report and cannot hold a grant |
