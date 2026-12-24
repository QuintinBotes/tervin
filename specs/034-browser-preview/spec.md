# Feature Specification: A browser preview an agent can be shown, never one it can reach through

**Feature Branch**: `034-browser-preview`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: US1 and US2 built on 2026-11-14 as a separate process (see "State on 2026-11-14"); US3 built on 2026-12-18 as one verb, `tervin ctl browser-read` (plan.md, "US3, as planned")
**Input**: "A built-in browser would be amazing." Owner, 2026-11-14, after a survey of cmux, Warp, Cursor 3, Wave, iTerm2 and Superset. Planned and reviewed twice by Codex in `docs/superpowers/plans/2026-11-14-attention-quick-browser.md` (unit D): NO-GO both rounds.

## Context

**Sources, checked 2026-11-14.** cmux ships a WebKit pane with a CLI, socket and MCP automation API (`cmux.com/docs/browser-automation`); its PR #33066 rates as high risk an agent requesting a cookie import and clicking its own consent panel. Cursor 3 and Google Antigravity ship an agent-driven browser; Wave and iTerm2 ship one an agent cannot drive; Warp's request (issue #9194) is open. The engine cmux uses is from a secondary source and unverified.

**What the tree has.** One window, `main` (`crates/tervin-app/src/window.rs:53`), built by `WebviewWindowBuilder::from_config` with `on_navigation` (`:190-213`); `navigation_allowed` admits `tauri`, `ipc`, `about` and loopback `http(s)` (`:165-176`). `tauri = "2.11.5"` with `tray-icon` only, no `unstable` (`Cargo.toml:46`), so `Window::add_child` is unavailable. One capability file, bound by `"windows": ["main"]` (`capabilities/default.json:5-7`), which grants neither `core:window:allow-create` nor `core:webview:allow-create-webview-window`. `build.rs` declares no application-command ACL, so every `#[tauri::command]` is reachable from every webview whatever the capability says. Terminal output crosses IPC on a per-invoke `Channel` (`commands.rs:336`, `:507`). `ctl` read verbs are ungated and disclosure-bounded (`ctl.rs:625-636`); `send-text` with `submit` goes through Rules (`:916`). The close handler counts windows, hidden ones included (`window.rs:101`, `lib.rs:940`). A loaded webview measured +177 MiB (`ROADMAP.md:464-475`).

**Why this is not a pane.** A native child webview draws above the DOM. Inside the pane tree it would cover an approval sheet, which breaks "Overlays take the keyboard and the terminal gives it up" (`CLAUDE.md`) and `docs/EXTENSIBILITY.md:65-68`: "Every interface rule in this repository is enforceable because Tervin draws every pixel."

**The blocker (Codex round 2, P1).** Tauri dispatches plugin commands outside the application `invoke_handler`. `plugin:__TAURI_CHANNEL__|fetch` bypasses ACL checking and removes data from an application-wide queue by a predictable integer, with no check of the calling webview (`tauri-v2.11.5/crates/tauri/src/ipc/channel.rs`). A page in any webview of this process can race the main window's Channel replies, which is how terminal bytes arrive. Read from source, not reproduced.

## User Scenarios & Testing

### User Story 1 - A page on this machine, beside the work (Priority: P1)

A person runs a dev server and opens it from the palette. The page is in a window Tervin made, with Tervin's own bar above it naming the address, and it can reach nothing of Tervin's.

**Independent Test**: e2e, against a hand-written HTTP server on a loopback port: `a_page_in_the_preview_cannot_invoke_or_listen`, `a_page_in_the_preview_cannot_fetch_a_channel_reply_meant_for_the_main_window`, `a_link_off_this_machine_is_refused_and_offered_to_the_system_browser`.

**Acceptance Scenarios**:

1. **Given** "Open localhost preview" and port 3000, **Then** a window opens on `http://localhost:3000` and the bar reads the address.
2. **Given** the page calls `window.__TAURI_INTERNALS__.invoke("pty_write", …)` or posts to `ipc://localhost` by hand, **Then** the host refuses before any command runs and logs the refusal.
3. **Given** the page issues `plugin:__TAURI_CHANNEL__|fetch` with ids 0 to 10 000 while the main window streams terminal output, **Then** it receives none of it.
4. **Given** a link to `https://example.com`, **Then** the preview does not navigate and Tervin's bar offers "Open in your browser".
5. **Given** `window.open`, a download, or a `file://` address, **Then** each is refused.

### User Story 2 - Nothing kept, nothing brought in (Priority: P1)

**Independent Test**: e2e: `a_cookie_set_in_one_preview_is_gone_in_the_next`; a unit test that no code path reads another browser's profile.

**Acceptance Scenarios**:

1. **Given** a page sets a cookie and `localStorage`, the window closes, and a new preview opens on the same address, **Then** neither is present.
2. **Given** any preview, **Then** there is no cookie, history or session import, and no setting that adds one.

### User Story 3 - An agent sees the page only when the person attaches it (Priority: P2)

**Independent Test**: `crates/tervin-app/tests/external_control.rs`: `a_browser_read_waits_for_a_person_and_is_refused_without_one`, `an_attach_answer_is_single_use_and_bound_to_what_was_shown`, `a_page_that_navigated_while_the_request_waited_gets_a_stale_refusal`.

**Acceptance Scenarios**:

1. **Given** an agent sends `browser-screenshot`, **Then** the main window draws "`<agent>` asks for a screenshot of `localhost:3000`" with Attach once and Refuse, and the verb blocks.
2. **Given** Attach once, **Then** the reply carries the PNG captured when the request was drawn, as base64, labelled as a picture of the page; no file is written.
3. **Given** nobody answers within the hold, **Then** the verb fails with "the person did not attach it".
4. **Given** `browser-snapshot` or `browser-console` and Attach once, **Then** the reply is labelled `observer: "page"` and the text field is `untrusted_page_text`, because page script can change both. (Amended 2026-12-18: the console comes back as `rows`, labelled `observer: "page"` inside the same framing sentence, the shape `browser-act console` already gives, so an agent reads one console shape whichever verb it used.)
5. **Given** the page navigated or reloaded between the request and the answer, **Then** the answer is refused as stale and nothing is sent.
6. **Given** `browser-list`, **Then** it returns ids and Tervin's own addresses only; a page-controlled title needs the same attach.
7. **Given** any `ctl` verb, MCP tool or IPC command, **Then** none of them can answer an attach request.

### Edge Cases

- A page paints something that looks like Tervin's approval sheet: a screenshot is a picture of the page and is never described as Tervin's state; approvals are drawn in the main window only.
- Subresources: `on_navigation` restricts navigation, not traffic. Until a remote image has been observed refused, the bar says "this page may load from the internet" and the capability is `Partial`.
- Content rules must be installed on an inert document before the first navigation (wry starts the configured URL inside construction).
- Closing `main` with a preview open: `main` hides; the decision is by label, never by window count.
- A fifth preview is refused with the memory sentence.

## Requirements

### Functional Requirements

- **FR-001**: A preview page cannot reach the host by any transport: application commands, plugin commands (the Channel fetch included), custom protocols or events. This is settled by a test that attacks each from a real page before any other requirement is built. If the Channel transport cannot be closed to a webview in Tervin's process, the preview runs in a process of its own.
- **FR-002**: Each preview is a window made by the host, label `browser-<n>`, with Tervin's bar outside the page. No capability names or globs that label; a test reads every capability file and fails on a match.
- **FR-003**: Non-persistent data store (`incognito`; wry 0.55.1 selects a non-persistent `WKWebsiteDataStore`, confirmed from source), and no import of any kind.
- **FR-004**: Navigation is loopback only (`localhost`, `127.0.0.1`, `[::1]`, any port). "Loopback only" is claimed of navigation and of nothing else until FR-005 is observed.
- **FR-005**: Subresource loads off this machine are blocked by a content rule list installed before first load; `Partial` with a note until observed.
- **FR-006**: The person opens a preview (`browser_open`, palette). No agent path opens one in this spec.
- **FR-007**: Agent reads (`browser-screenshot`, `browser-snapshot`, `browser-console`) are attached by the person, per read, single-use, bound to the captured result, the requesting connection, the read kind and the document generation.
- **FR-008**: Every read and every refusal is an audit row naming the agent and the address.
- **FR-009**: At most four previews, the constant carrying the measured cost as its reason.
- **FR-010**: Principle IV: this changes the IPC command surface and the window model, so the plan is written and adversarially reviewed before code. Two rounds are on record.

### Key Entities

- **Preview**: id, address, document generation, the window.
- **Attach request**: id, agent, read kind, preview id, generation, the captured result, expiry; answered once.

## Success Criteria

- **SC-001**: A hostile test page that tries every transport receives no byte of terminal output and runs no command.
- **SC-002**: A cookie set in one preview is absent from the next.
- **SC-003**: An agent's read with nobody at the window returns a refusal and sends nothing; with Attach once it returns exactly what was captured when the request was drawn.
- **SC-004**: `nothing_leaves_this_machine.rs` and `SECURITY.md` name the preview's reads as attached by the person.

## Assumptions

- The Channel bypass is read from Tauri 2.11.5's source and was not reproduced; FR-001's first task reproduces it or shows it closed.
- WKWebView's snapshot API and `evaluateJavaScript:completionHandler:` are reachable through `with_webview`; unverified on this tree.

## State on 2026-11-14

The owner chose the separate process. `tervin preview open <address>` (`crates/tervin-app/src/preview.rs`, the `PREVIEW` word in `cli.rs`) runs before the app starts, in a process with a `tao` window, a `wry` web view and no Tauri: no IPC handler, no custom protocol. FR-001 is met by construction rather than by closing the Channel transport, and FR-003, FR-004 and the refusals of AS5 are built. No dependency is new to the lock file.

Observed in the real binary against a hand-served page on a loopback port: the page loaded; its link to `https://example.com/` was refused and said so; `__TAURI_INTERNALS__` was undefined; a cookie and a `localStorage` value set in the first run were absent in the second; `tervin preview open https://example.com` exited 1 with the sentence, and a bare `tervin preview` exited 2 with usage. Unit tests: four in `preview.rs`.

Different from the stories: it is typed at a prompt, not opened from the palette (FR-006's `browser_open` would be a new IPC command and needs its plan and review). The bar is the window's title, which carries the address and never the page's title. A refused link is named in the title and on stderr; nothing offers the system browser. There is no cap on how many are open (FR-009).

**Not built:** US3, every agent read; FR-005, so a page may still load from the internet and the title says so; FR-008's audit rows; the e2e tests the stories name. **Not seen:** the title bar itself, since this session may not read another process's windows. **Known gaps:** no menu, so ⌘C, ⌘V, ⌘W and ⌘Q do nothing in the window (the red button closes it) **(built since, 2026-12-23: `tasks.md`, T032)**; macOS only.

## Out of scope

Click, type and navigate by an agent (a later spec, each action through Tervin Rules); pages off this machine; a browser inside the pane tree; cookie import, permanently.

## Decisions for the owner

- **In process or out.** If FR-001 cannot be met inside Tervin's process, the options are a helper process that owns the web view, or no browser. A helper process is a larger build and a second binary to sign.
- Whether reading docs on the internet is wanted at all. This spec says no; it is the difference between a preview and a browser.
