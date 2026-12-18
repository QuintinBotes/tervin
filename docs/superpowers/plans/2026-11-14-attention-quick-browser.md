# Attention, a quick terminal and a browser: the plan before the code (2026-11-14)

Branch `v3-p4-models`. The owner asked for the features cmux, Warp and the popular terminals have
that Tervin lacks, and for a built-in browser. A survey on 2026-11-14 (cmux, Warp, Ghostty, iTerm2,
Kitty, WezTerm, Wave, Cursor 3, Zed, Conductor, Superset) set against an inventory of this tree left
four gaps: agent-attention alerts, a quick drop-down terminal, a browser, and theme import. This
document plans the first three. Units B, C and D change the IPC command surface or the window
model, so under `CLAUDE.md` none of their code is written before an adversarial Codex review of
this plan is GO.

## Not planned: theme import

Theme import from iTerm2, Ghostty and Alacritty is one of the nine deletions of the v3
specification's section 12 (`012d336`, the removal itself `0bbdbe4`: "doors onto other people's file
formats, and neither is in the v3 specification"). Restoring it reverses an owner decision and is
not done here. `git show 0bbdbe4^:crates/session-manager/src/palette.rs` is where it would come back
from.

## Unit A: a pane says it wants you, and one key goes there

No protected boundary is crossed: no command, no capability, no event vocabulary change, no hook.

What exists. OSC 777 `notify;title;body` is parsed (`terminal-core/src/signals.rs:448-475`), becomes
`BlockEvent::NotificationRequested` (`block-engine/src/builder.rs:752`) and is emitted as
`pane://notification {paneId,title,body}` (`tervin-app/src/commands.rs:1326-1341`). Signals are read
on the alternate screen as well; only byte capture pauses there (`builder.rs:894`). The UI listener
(`ui/src/App.tsx:831-838`) pushes a notice and ignores `paneId`. A pane has `bell: boolean`, set by
`markPaneBell` unless the pane is visible and focused and cleared when it is selected
(`ui/src/lib/store.ts:5741`); it draws a tab dot and a 180 ms pulse.

Change.
1. Plain `OSC 9 ; text` becomes `ShellSignal::Notification { title: "", body: text }`. `parse_osc9`
   (`signals.rs:365`) returns `None` for it today on purpose; `9;4` stays progress and a body that
   begins with `4;` stays progress, because that is how ConEmu's sequence is told apart and a
   notification whose text starts `4;` is the rarer case to lose. It reaches the notice rail only,
   as OSC 777 does: no system banner (unit B decides that).
2. `pane://notification` marks the pane the same way the bell does (`markPaneBell(paneId)`), so an
   unseen notification leaves the tab dot and is cleared by looking at the pane.
3. A pane that is waiting draws a static ring (no animation, `DESIGN.md` rejects looping motion)
   while it is not the focused pane. "Waiting" is one derivation, `paneWantsYou(pane, threads)`:
   `pane.bell`, or a Thread whose `windowPaneId` is this pane is in `waitingOnYou`. The tab dot and
   the ring read the same function.
4. A keymap action, `pane.focus.waiting`, moves focus to the next pane for which `paneWantsYou` is
   true, in tree order after the focused one, across tabs. With none waiting it is not handled
   (returns `false`), so the chord reaches the terminal, per "Unhandled keys reach the terminal".
   Default chord: Cmd+Shift+U (cmux's), if the keymap's own conflict check accepts it.

Tests. A signals test for plain OSC 9 (body kept, `9;4;…` still progress, empty body refused). A DOM
test that a `pane://notification` for an unfocused pane draws the ring and that selecting the pane
clears it. A store test for `pane.focus.waiting`: next in order, wraps, crosses tabs, unhandled when
none wait.

## Unit B: a program's notification as a macOS banner, opt-in

This reverses a stated decision (`macos.rs:1480-1483`, `commands.rs:1331-1333`, `signals.rs:61-63`):
"a process asking for a notification is not the same as the person wanting one". The reversal
rests on the person's own switch, and it is off by default.

- A fourth `NotificationPrefs` switch, `program`, default **off**, stored with the other three under
  `notifications.enabled` (`state.rs:1890`), decided in Rust by `should_notify_program(prefs,
  pane_focused_and_visible)`. The webview gains no route to the decision, as today.
- The banner cannot pass for Tervin's own. Its title is fixed by Tervin, `"<pane title>: a program
  asked to notify you"`, and the program's title and body go in the body, each on one line and
  capped. `category: None`, so it carries no action buttons: an approval banner is the one with
  buttons, and a program must never draw one.
- One banner per pane per 10 s; the rest stay on the rail. A loop printing OSC 9 is otherwise a
  notification flood the person turned on by accident.
- A pane on a remote host (SSH profile) is named as such in the title, because the sequence came
  from that machine.
- Clicking it focuses the pane: the pane id travels in the notification `id`, the responder
  (`macos.rs:2064-2075`) gains a branch, and the host emits `pane://focus-request {paneId}`. That is
  a new emitted event, not a command.

## Unit C: the quick terminal

A second window, label `quick`, made by the host and never by the webview (no
`core:window:allow-create` grant, as today). A second hotkey, `hotkey.quick`, unset by default,
shows it: borderless, the full width of the screen the pointer is on, 40% of its height, at the
top. It hides when it loses focus or the chord is pressed again. Hidden is not closed: its one pane
keeps running (the daemon already owns PTYs across window life).

Alternative rejected: moving the main window into drop-down geometry. It wrecks the person's layout
and its session save, and the main window is the one with every surface in it.

What has to change because a second window exists:
- The window loads the same bundle with `?window=quick` and renders one `TerminalPane` with no
  chrome. Its label is added to the capability's `windows` (`capabilities/default.json:5-7`) with the
  same permissions, since it runs the same code. `capability_surface.rs` audits that file and keeps
  auditing it.
- `app.emit` broadcasts to every webview (`pane://*`, `block://*`, `thread://*`, `ctl://open-tab`).
  The quick window acts on the events for its own pane id only, and ignores `ctl://open-tab`, the
  session events and `HIDDEN_EVENT`. Its pane is not part of the saved session.
- `notify_long_command` checks only `main`'s focus (`commands.rs:1031,1050`). "Tervin was in front
  of you" becomes "any Tervin window was focused", or the person gets a banner for a command they
  watched finish in the drop-down.
- `Hotkey` is deliberately one slot (`hotkey.rs`). It becomes two named slots, each with its own
  `HotkeyStatus`, so Settings says per chord whether macOS accepted it.
- Commands: `quick_terminal_status` and `quick_terminal_set_chord`, mirroring the summon chord's
  pair, each with its caller in Settings for `ipc.registered.test.ts`.

## Unit D: the browser (spec 034, phase 1)

What it is for: an agent's work on a web UI, previewed beside it and read back as evidence. Phase
1 is a page on this machine, read by an agent, never acted on by one.

**A window, not a pane.** A native child webview draws above the DOM, so a browser inside the pane
tree would sit on top of an approval sheet, which breaks "Overlays take the keyboard" and
`EXTENSIBILITY.md`'s "Tervin draws every pixel" on the one surface where the pixels matter. It would
also need Tauri's `unstable` feature. Each browser is its own window, label `browser-<n>`, made by
the host.

**No IPC.** No capability lists a `browser-*` label or a glob that matches one, so the page cannot
invoke or listen. A test reads every capability file and fails on a `windows`/`webviews` entry that
matches `browser-1`, and an e2e test asserts `window.__TAURI_INTERNALS__` is undefined in the page.

**No persistence and no cookies brought in.** `incognito(true)`, a non-persistent WebKit data store:
closing the window drops every cookie and storage entry. There is no cookie import, now or in phase
2 (cmux's PR #33066 shows the agent asking for one and clicking its own consent panel).

**Loopback only.** `on_navigation` allows `http` and `https` to `localhost`, `127.0.0.1` and `[::1]`
on any port, and refuses the rest; a refused link is offered to the system browser by Tervin's own
chrome, not followed. `window.open` and downloads are refused.

**Who opens one.** The person: a palette row, "Open localhost preview", which asks for a port, and
`browser_open(url)` as its command. Not an agent in phase 1.

**What an agent may read** (new `ctl` read verbs, ungated and disclosure-bounded like `read-block`,
`ctl.rs:625-636`, each an audit row):
- `browser-list`: id, URL, title.
- `browser-screenshot {id}`: PNG of the page, written to a temporary file whose path is returned.
  Taken by the host through `with_webview` and WKWebView's snapshot API. This is Tervin's
  observation of pixels.
- `browser-snapshot {id}`: URL, title, and the page's visible text and outline, capped. Read by the
  host through `evaluateJavaScript:completionHandler:`. The page's own script can change what this
  returns, so it is labelled `observer: "page"`, and the text field is named `untrusted_page_text`.
- `browser-console {id}`: console messages and uncaught errors since load, captured by an
  initialization script into an in-page buffer and read the same way. Also `observer: "page"`.

**Phase 2, not built now.** Click, type and navigate as actions classified by Tervin Rules, each
asked in Tervin's main window. Nothing a browser verb returns may include Tervin's own interface.

**Cost.** A loaded webview measured +177 MiB (`ROADMAP.md:464-475`). At most four browser windows
at once; the fifth open is refused with that sentence.

## Questions for the review

1. Unit A: does treating plain OSC 9 as a notification break any program that sends `OSC 9` for
   something else (ConEmu's other sub-commands `9;1` to `9;12`)? Should those be refused as well?
2. Unit B: is a fixed title plus `category: None` enough to stop a program's banner passing for
   Tervin's own? Is the remote-host naming reliable when the SSH is typed rather than launched from
   a profile?
3. Unit C: which `app.emit` listeners would misbehave in a second window running the same bundle?
   Is adding `quick` to the existing capability safer than a narrower second capability?
4. Unit D: can a page with no capability reach the host any other way (custom protocols,
   `ipc.localhost`, `postMessage` to the main window)? Is `incognito(true)` on wry 0.55 really a
   non-persistent `WKWebsiteDataStore`? Can page script forge a screenshot, or only the text
   verbs? Does reading page text into an agent's context break "nothing the user did not attach"?
   The person opened the page, but the agent chose to read it.

## Revision 2, after Codex's round 1 (2026-11-14)

Codex reviewed revision 1 read-only against the tree and returned NO-GO on all four units. Every
finding is listed with what it changed. Where this section and the units above disagree, this
section wins.

| # | Unit | Finding | Disposition |
|---|---|---|---|
| 1 | D | P1. Leaving `browser-*` out of the capability does not block IPC: `build.rs` declares no application-command ACL, so every `#[tauri::command]` is reachable from every webview. | The host refuses before dispatch: the `invoke_handler` is wrapped, and any invoke whose webview label starts `browser-` is rejected and logged without reaching a command. Custom URI scheme handlers check the label the same way. The test drives a real `invoke` from a browser window in the e2e harness and asserts the refusal, not the absence of `__TAURI_INTERNALS__`. |
| 2 | D | P1. An agent reading the page breaks "never send anything the user did not attach". Opening a preview is not attaching it, and an audit row is not consent. | Every read is attached by the person. An agent's `browser-screenshot`, `browser-snapshot` or `browser-console` becomes a request drawn in the main window ("`<agent>` asks for a screenshot of `localhost:3000`"), answered Attach once or Refuse. No `ctl` verb, MCP tool or agent path can answer it. The request waits a bounded time and then fails with "the person did not attach it". The browser's own chrome also offers "Attach to Thread…", which needs no request. |
| 3 | C | P1. A second window running `App` subscribes to `TRIGGER_FIRED_EVENT` and would run a trigger's commands twice. | The quick window has its own entry point, `quick.html` → `ui/src/quick.tsx`, which mounts one `TerminalPane` and subscribes only to `pane://*` events whose id is its own pane's. It mounts no `App`, so there are no trigger, session, Thread, task, workflow, approval or Dock-badge listeners to isolate. A DOM test fails if `quick.tsx` imports `App`. |
| 4 | C, D | P1. The close handler counts windows, hidden ones included (`window.rs:101`, `lib.rs:940`). With a hidden `quick`, closing `main` destroys it and summon finds nothing. | The close decision is made on the label `main`, never on a count. A test opens a second window, hides it, closes `main`, and asserts that `main` is hidden, not destroyed. |
| 5 | A | P2. `pane://notification` carries the backend's session id; `markPaneBell` takes the store's pane id. | Fixed in unit A: translated through `paneIdForBackendPane`, and a session no open pane holds marks nothing (`marks_nothing_when_no_open_pane_holds_that_session`). |
| 6 | B | P2. The "fixed" title interpolated the pane title, which the program sets with OSC 0/2. | The title has no program text in it: "A program in Tervin asked to notify you". The body starts with the pane's place (tab and pane number, Tervin's own), then the program's title and body. Control characters, bidi overrides (U+202A to U+202E, U+2066 to U+2069) and line separators are removed, and each field is capped. The notice rail gets the same provenance prefix, which it lacks today (`App.tsx:831`). |
| 7 | B | P2. "Remote host" is not observed: an `ssh` typed into a local shell leaves no trace in the profile. | Say only what was observed: "launched from the SSH profile `<name>`" when it was, and nothing about the host otherwise. Never "local". |
| 8 | D | P2. `on_navigation` restricts navigation, not traffic. A localhost page can load remote scripts and fetch anything. | "Loopback only" is claimed of navigation and nothing else. Subresources are blocked by a `WKContentRuleList` installed through `with_webview` that blocks every load whose host is not loopback. Until a test has observed a remote image refused, the window's chrome says "this page may load from the internet" and the capability row is `Partial`. |
| 9 | C, D | P2. Persistence: the quick window could restore or save the session, and screenshot files outlive the window. | `quick.tsx` reads and writes no session (finding 3). Screenshots are not files: the PNG goes back in the `ctl` reply as base64, so nothing is left on disk. |
| 10 | A | P3. The parser change was already in the tree. | It was this branch's working tree, read mid-edit. ConEmu's numeric sub-commands stay refused, as recommended. |

Codex also confirmed two things this plan depends on, from source: wry 0.55.1 chooses a
non-persistent `WKWebsiteDataStore` for `incognito`, and page script cannot substitute the bytes of a
WebKit snapshot. It can still paint something that looks like Tervin, which is why a screenshot is
labelled as a picture of the page and never as Tervin's state. The text and console verbs are
forgeable by the page, and stay `observer: "page"`.

Command surface after revision 2. New commands, each with its caller: `browser_open` (palette),
`browser_attach_answer` (the attach request, main window only), `quick_terminal_status` and
`quick_terminal_set_chord` (Settings). New emitted events: `pane://focus-request` (B) and
`browser://attach-request` (D). New `ctl` read verbs: `browser-list`, `browser-screenshot`,
`browser-snapshot`, `browser-console`; the last three block on the person's answer.

## Round 2, and what unit A became (2026-11-14)

Codex round 2: **B GO, C GO, D NO-GO, A NO-GO** on one P2.

Unit A as built. It is spec 029 US7 (T056 to T058, FR-006) plus the ring and the jump: plain OSC 9
and kitty's OSC 99 (`Osc99Accumulator`, owned by `ChunkAssembler`) become `Notification`; a
notification marks its pane as a bell does; `paneWantsYou` draws `[data-pane][data-wants-you]`;
`pane.focus.waiting` is ⌥⌘U. Three things differ from the unit above, each because a test said so:
the chord is not ⇧⌘U, which is the code editor's redo-selection (`editor.dom.test.tsx`); with
nothing waiting the chord is consumed and says "No other pane is waiting on you", because every
`window` action consumes its chord (`app.keybindings.dom.test.tsx`); and the tab marker's sentence
is now "rang the bell or sent a notification", since a notification lights it too.

Open on A, recorded and not fixed:
- Codex P2: the tab marker reads `pane.bell` only, so a Thread waiting in another tab is reachable
  by ⌥⌘U and has no marker on its tab. Using `paneWantsYou` there needs a third sentence for the
  marker ("a Thread in this tab is waiting on you"), which is a copy decision.
- In a split, the waiting ring and the focus ring differ by colour alone. A label in the pane bar
  would fix it and would also resize the terminal on every notification, which sends the program a
  `SIGWINCH`. Unresolved.
- T059 stays open: it extends a bell test that spec 015 has not written.

Open on D, from round 2, before any browser code:
- P1: Tauri's `plugin:__TAURI_CHANNEL__|fetch` bypasses the ACL and reads an application-wide queue
  by a predictable integer, with no check of the calling webview. A page in a `browser-*` window can
  race the main window's Channel replies, which is how terminal output crosses IPC. The invoke
  wrapper does not cover plugin dispatch. A browser inside Tervin's process is not safe until this
  transport is closed to it, or the browser runs in a process of its own.
- P2: content rules must be installed on an inert document before the first navigation.
- P2: an attach answer must be single-use and bound to the captured result, the requesting
  connection, the read kind and the document generation; a stale answer is refused. `browser-list`
  also discloses a page-controlled title and needs the same consent.
