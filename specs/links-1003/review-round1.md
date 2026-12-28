# Review of #1003

**I would block this change.** The new tab route can start an agent without consent, and the layout route can run a command somewhere other than the directory the person reviewed.

## P1 — Consent and execution

**1. A tab link can start the default profile's program without consent.**  
`ui/src/components/openedlink.ts:46–50`, `ui/src/App.tsx:3705–3715`, `ui/src/lib/store.ts:5290–5302` — **Introduced.**

Set the default terminal profile to `claude`, then open `tervin://tab/Users/me/code` for an existing directory. `makePane` supplies the profile's program and arguments directly to the new pane. `TerminalPane.tsx:5325–5334` passes them to `ptySpawn`.

The ordinary startup path deliberately calls `heldIfAgent` at `App.tsx:738`. The link skips that protection. A default profile can also contain a program with command arguments. The plan's default-profile requirement conflicts with the stronger requirement that an unsolicited link never runs anything.

**2. A linked layout can run its commands in a different folder from the one reviewed.**  
`ui/src/components/TabTemplates.tsx:194–203`, `ui/src/components/templatestart.ts:35–52`, `crates/tervin-app/src/commands.rs:610–621` — **Existing fallback, newly exposed to links.**

Save a layout with a pane in `/Users/me/repo/api`, with command `make serve`. Remove `api`, leave `/Users/me/repo` as the current project, and open the layout link.

The sheet shows `/Users/me/repo/api`. Pressing Open supplies the project root as `fallbackCwd`. The host starts the shell there, and `startIn` proceeds with the command. The directory-gone notice does not stop submission.

A reviewed launch must refuse a missing directory and verify the actual directory before submitting.

**3. The Review button becomes an execution button during the same press.**  
`ui/src/components/TabTemplates.tsx:184–190,288–290` — **Introduced for layouts without questions.**

Open a linked layout with `make serve` and no questions. Delay `templateFill`. While the button still says Review, focus it and hold Space. Let the fill finish, then release Space.

React retains the same enabled button and changes its handler to `open()`. The release can activate Open and run. The same issue applies to a pointer press spanning that transition.

I verified in jsdom that the node and focus survive the transition and its subsequent click calls `openAnswered(..., true, ...)`. The loading state should have no actionable Review or Open button.

**4. A tab link can redirect an already-reviewed workflow to another pane.**  
`ui/src/components/openedlink.ts:46–50`, `ui/src/components/Workflows.tsx:105–106,249–268` — **Introduced.**

Review a workflow in pane A. While its review is open, receive a tab link for directory B. Wait for B's shell to become ready, then press Run on the unchanged workflow review.

The workflow derives its destination from the current active tab on every render. Its reviewed steps remain on screen, but the submission now targets B. `SavedCommands.tsx:86–96` and `CommandHistory.tsx:84–92` have the corresponding typing problem.

The overlay guard needs to cover navigation that changes another sheet's destination.

## P2 — Correctness and design

**5. Explicit default ports are matched incorrectly and can erase another rule.**  
`crates/tervin-app/src/web_links.rs:58–63,80,174` — **Introduced.**

- Save `example.com` for Safari, then `example.com:443` for Firefox. The second rule replaces the first and also matches `http://example.com:8080/`.
- Save `example.com:80`. Neither `http://example.com/` nor `http://example.com:80/` matches it.

The synthetic HTTPS URL loses an explicit 443. The destination's `port()` loses its own scheme's default port. Preserve whether the rule specified a port and compare it with the destination's effective port.

**6. The overlay check misses real modal sheets.**  
`ui/src/components/openedlink.ts:57–64`, `ui/src/lib/store.ts:2215–2259`, `ui/src/surfaces/board/BoardSurface.tsx:73,279` — **Existing incomplete guard, newly relied upon by links.**

Open Board → New task, begin entering a task, then receive a valid layout link. New task is a modal controlled by local React state, absent from `overlayOpen`. The layout sheet can appear over it.

A Settings link can instead unmount Board entirely, losing the draft. The test only covers an existing `tabTemplate`. There needs to be a reliable modal-presence check covering locally owned dialogs too.

**7. A second project or tab link can change a layout's reviewed directories.**  
`ui/src/components/TabTemplates.tsx:158,194`, `ui/src/lib/templates.ts:129–148`, `ui/src/lib/store.ts:10242–10253` — **Existing template behavior, newly exposed to links.**

Open a linked layout saved under project A, with a pane in `A/api`. While reading the review, receive a project link for B, or a tab link that moves the focused project to B. The review recomputes `answered(...)` against B and the same Open button now authorizes `B/api`.

The reviewed configuration should be pinned. A project change should invalidate the review or require a fresh one.

**8. Opening Settings causes actions beyond navigation.**  
`ui/src/surfaces/settings/SettingsSurface.tsx:318–321,548–553,620–626,765`, `crates/tervin-app/src/project_rules.rs:250–278` — **Existing mount effects, newly reachable through links.**

With Settings closed, open `tervin://settings/keys`. Every section mounts, including agent discovery and host-plugin discovery, which start subprocesses. The project policy reader can also drop stale recorded approval and replace rules in force.

There is a direct settings-write case too. Edit a quiet-hours time without leaving the field, then receive `tervin://settings/keys`. The forced focus causes `notices.tsx:62–66` to save the edited value through `notificationSettingsSave`.

The claim that a Settings link changes nothing needs a stronger implementation than a navigation-only payload.

**9. Concurrent queue drains apply links out of order.**  
`ui/src/App.tsx:749,902–905`, `ui/src/components/openedlink.ts:16–20` — **Introduced.**

Deliver a Thread link and delay its event-store read. Deliver a Settings link while that read is pending. Settings opens, then the earlier Thread finishes and switches the window back to Agents.

I reproduced this ordering with the actual `showWaitingLinks` implementation and a deferred host answer. The queue's mutex protects removal, but each notification starts another independent consumer. Use one drain per window with a pending-wakeup mechanism.

**10. A closed window can retain an undeliverable link indefinitely.**  
`crates/tervin-app/src/lib.rs:823–827`, `crates/tervin-app/src/opened_links.rs:19–24,40–43` — **Introduced.**

The worker selects `main-2`. The user closes that window and `window_closed` clears its entries. The worker subsequently enqueues the link for `main-2`.

Its label is deliberately never reused. Nothing can consume that entry, and it occupies a slot in the process-wide queue of 20. Window closure and enqueueing need a shared decision about whether the destination is still live.

**11. A queued tab's directory can disappear before its shell starts.**  
`crates/tervin-app/src/commands.rs:15727–15729`, `ui/src/components/openedlink.ts:49–50` — **Introduced.**

Launch Tervin with a tab link to an existing temporary directory. Remove the directory while session restoration is pending. The host already accepted the link, and the window creates the tab without rechecking.

The installed `portable-pty` implementation substitutes the home directory for a missing working directory. Here no explicit fallback was supplied, so even the normal fallback notice is absent. The link needs a strict launch-time directory check.

**12. A failed rule lookup silently opens the default browser.**  
`ui/src/lib/api.ts:6742`, `crates/tervin-app/src/web_links.rs:116–125,266` — **Introduced.**

Let the stored `web_links` value be unreadable JSON, then press an address that would ordinarily have a rule. Rust reports an error. The API wrapper converts every error to `false`, and all three callers interpret that as permission to use the default browser.

An unreadable rules table is different from a successful lookup finding no match. The same catch also obscures errors from the confirmed fallback itself.

**13. Return accepts the default-browser offer.**  
`crates/tervin-app/src/web_links.rs:276–280` — **Introduced.**

Choose an application for a site, remove the application, press a matching address, then press Return intending to submit something in the terminal as the alert arrives.

The affirmative action is the first native button. The installed `rfd` implementation adds the buttons in that order, and AppKit's `NSAlert` assigns Return to the first button by default. This is inconsistent with the safe initial action required of the layout sheet.

**14. The host accepts an application path without establishing that it came from the picker.**  
`crates/tervin-app/src/web_links.rs:128–132,190–197` — **Introduced design gap.**

Call `web_link_rule_set` with a site and an existing application bundle path without first using the Settings picker. The host saves it. The check establishes that an absolute `.app` path has a plist, but establishes nothing about the choice that produced it.

The Settings UI follows the intended workflow, and the generic settings writer is correctly excluded. The stronger claim that only a person's picker choice can name the app is unenforced at the host boundary.

## P3 — Matching, documentation and tests

**15. The rule parser accepts malformed site input as a different site.**  
`crates/tervin-app/src/web_links.rs:58,155–160` — **Introduced.**

`HTTPS://github.com/acme` is not stripped and becomes a rule for host `https` with path `//github.com/acme`. `ftp://example.com` similarly becomes a rule for host `ftp`. Validate the optional scheme explicitly and case-insensitively.

**16. The macOS delivery path does not preserve the raw traversal syntax the parser tests.**  
`crates/tervin-app/src/lib.rs:693–700`, `crates/tervin-app/tests/url_scheme.rs:151–155` — **Pre-existing, extended to the new verbs.**

Tao parses the URL before Tervin receives it. Its URL parser removes dot segments, including `%2e%2e`. For example, `tervin://settings/missing/%2e%2e/keys` can arrive as `tervin://settings/keys`. Direct calls to `link_for` do not establish the documented refusal at the macOS boundary. The canonical containment check still matters independently.

**17. Documentation contradicts the linked layout's execution behavior.**  
`docs/USER-GUIDE.md:49–50,71`, `SECURITY.md:1198–1199` — **Introduced inconsistency.**

Both documents say a layout without questions only types its commands. The linked route passes `true` to `openAnswered` and submits eligible commands after confirmation. The guide should explicitly distinguish opening a saved layout normally from opening it through a link.

**18. Other capability claims are too broad.**  
`README.md:118`, `SECURITY.md:585–589`, `ui/src/lib/strings.ts:635,2613` — **Partly pre-existing, newly inaccurate for these routes.**

The scheme is registered by the built application without the claimed opt-in. An accepted Settings or Thread link does not necessarily change projects. The Rust source scan covers only selected Rust sections. Browser tooltips still promise a browser even when a rule names a different application.

**19. The new tests do not establish several of their named behaviors.**  
`ui/src/app.link.dom.test.tsx:205–239,263–314`, `crates/tervin-app/tests/url_scheme.rs:650–683` — **Introduced gaps and stale existing tests.**

- The startup test returns no saved session. It proves coexistence with a fresh pane, but never restores a real existing tab or split.
- The layout test clicks Cancel. It neither sends Return nor verifies the affirmative path, command submission, or the loading transition.
- The existing Thread tests still deliver `link://opened` directly. Production now uses `link://waiting` and `link_next`.
- The Settings test spies only on `settingsSet`. Dedicated writes and subprocess-producing reads are invisible to it.
- The Rust source scan cannot establish that the React consumer never starts a program. Finding 1 passes that scan.

## Verification

I reviewed all 33 changed files against `488afe6b`, traced the relevant unchanged callers and dependencies, checked URL normalization, and reproduced the queue ordering and button-reuse behavior with isolated, in-memory checks.

I made no repository changes. I did not run the full Rust or Vitest suites or exercise a packaged macOS application. Native delivery, physical key timing and LaunchServices behavior remain unverified in a live window.

The matched-address launch itself uses the parsed URL as a single argument to `/usr/bin/open`, without a shell. The shared query and fragment refusal also remains intact in the parser. Those parts look sound.

**NO-GO**