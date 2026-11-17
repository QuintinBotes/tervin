# Tervin v2 — the Run, the inbox, the fleet

> **Superseded on 2026-09-02.** This document planned Tervin v2 and describes nothing that
> is being built. The specification that replaces it is
> `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`, and the live list of the
> work is `docs/superpowers/TODO.md`. The text below is kept as a record of what was
> planned and is not corrected.

Working spec for the plan in `TERVIN.md`, corrected against the tree at `62d1050`
(v1.0.2, 1894 Rust tests green, 3355/3359 vitest green). `TERVIN.md` is not in the
repository; it was the strategy document this was written against.

This document is a plan, not a claim. Nothing here describes behaviour Tervin has
until the item's tests are named and passing.

**The anchor is a hundred commits back, and only the Status table below has been kept up
with it.** Everything under it is the survey as it read at `62d1050` and has not been
re-run since — so a section here saying work remains is evidence about that afternoon and
not about the tree today. Two of them are already known to have been overtaken: the accent
migration under W13 counts `BRAND.teal` and `tealBright` as needing a rename and neither
constant exists any more, and the npm item under W9 describes a hand publish as something
that has not happened — that channel was retired entirely on 2026-08-29, so every npm and
`npx` mention below is a record of a route the tree no longer has. `CHANGELOG.md`'s open
section is the current record of what landed.

## Status

| | Workstream | State |
| --- | --- | --- |
| W1 | macOS window lifecycle | **done** — close hides, three routes back, session flushed on hide |
| W2 | Notification preference | **done** — three switches, honoured at every post site, system refusal surfaced |
| W3 | `ArbiterDecision::Unanswered` and a real hold | **done** — agents block on a person; a timeout is recorded as unanswered, never as a refusal |
| W4 | Run identity and the ledger | **done** — `runs` table, Ledger surface on ⌘8, refusals recorded |
| W5 | Integrity | **mostly done** — chain sealed and verifiable, append-only enforced by the database; **export deliberately not built** |
| W6 | Human loop | **blast radius + the inbox's honesty done**; the fleet surface waits on W13 |
| W7 | MCP server | **done** — `tervin mcp`, read-only, off by default, every answer in the Ledger |
| W8 | Rendering | **measured, and the premise moved** — the latency floor is in the Rust pump, not the renderer |
| W9 | Release, cut 1.0.2 | **done, and twice overtaken**. v1.1.2 is the released version. The npm channel this row tracked was retired on 2026-08-29 and its packages unpublished, so `npx tervin` answers `E404`. `CHANGELOG.md`'s open section is what `main` carries beyond the tag; a count written here rots, and the one that was here said a hundred while the tree was at fourteen |
| W10 | Distribution, macOS story | **done**. Ad-hoc signing verified and wired, and a stale "this route fails" corrected. The cask expiry stated here was wrong and is corrected below: Homebrew disables unsigned casks in its own repository, not in a third-party tap |
| W11 | Platform seam + Linux | **seam done and honest**, and `packaging/linux/` now builds a `.deb`, an `.rpm` and an AppImage; none is published and Linux itself still cannot be claimed from this machine |
| W12 | Windows native | not started |
| W13 | Redesign | **palette, type, the new surfaces, the `#625CFF` accent, the second well, the chevron-and-caret mark and Settings' five-page nav are in**; the caution colours were not re-surveyed after the anchor |

Verification at the last checkpoint: `cargo test --workspace --no-fail-fast` green,
`pnpm exec vitest run` green apart from W9's four, `pnpm typecheck` green for both
projects, `cargo clippy --workspace --all-targets` clean. Where the strategy document assumed
something was missing and it is not, this says so — that is the most valuable
output of the survey and it removes roughly half the proposed work.

---

## 0. What the strategy document got wrong

Eight parallel subsystem surveys read the tree. Five of the document's proposals
are already shipped, and one of its "adopt these protocols" items is solved by a
different mechanism than the one it names.

| TERVIN.md proposal | Reality | Evidence |
| --- | --- | --- |
| "Adopt OSC 133 semantic marks" | **Ships.** A/B/C/D with exit code, all four shells emit all four marks | `terminal-core/src/signals.rs:398`, `shell-integration/assets/tervin.zsh:41` |
| "Adopt OSC 7 (cwd)" | **Ships**, with remote-host detection and a clipboard grant keyed to it | `signals.rs:229`, `block-engine/src/builder.rs:561` |
| "Adopt OSC 8 (hyperlinks)" | **Ships**; deliberately a no-op in the Block engine | `signals.rs:313`, `builder.rs:619` |
| "Adopt OSC 9;4 (progress)" | **Ships**, and refuses an out-of-range number rather than clamping | `signals.rs:333`, `commands.rs:515` |
| "Adopt synchronized output (DEC 2026)" | **Ships**, with a documented 120 ms ceiling | `terminal-core/src/osc.rs:84`, `pty.rs:114` |
| "Kitty keyboard protocol fixes Shift+Enter" | **Shift+Enter already works** via `ESC CR` — the same thing Claude Code's own `/terminal-setup` configures. The protocol buys progressive disambiguation, not this feature | `TerminalPane.tsx:1093`, `terminalpane.shiftenter.dom.test.tsx:34` |
| "Build a Run ledger" | **~80% exists.** `blocks` carries 27 columns including `exit_code`, `git_repo`, `git_branch`, `parsed`; `events` + `raw_payloads` carry the agent half; `audit` carries actor/action/phase/decision/authority/scope/risk | `store.rs:85`, `:179`, `:222`, `:240` |
| "Build a fleet view" | **Largely exists.** the Agents surface's table renders every Thread, grouped "Waiting on you" first, with a second fleet view in the menu bar | `surfaces/agents/useAgents.ts`, `threadstate.ts:204`, `macos.rs:860` |
| "`enforceable` is modelled but unused" | It is a typed field on every assessment and already drives "observed" vs "approved" in the UI | `tervin-core/src/risk.rs:108` |

**What is genuinely absent:** the hash chain, provenance export, a run identity
spanning an agent turn and the commands it spawned, a real *hold* on an agent
awaiting a human, blast-radius computation, an approval queue, an MCP server,
Kitty graphics, the macOS window lifecycle, and a notification preference.

---

## 1. The hazard that governs the whole plan

> `Decision::RequireApproval` is flattened into `ArbiterDecision::Deny` at
> `crates/tervin-app/src/state.rs:2190-2219`, because `ArbiterDecision` has exactly
> two variants (`agent-runtime/src/runtime.rs:403`).

Every request currently sitting in `RulesEngine.pending` belongs to an agent that
has **already been refused and moved on**. The denial text even says so: *"Held for
review… ask the agent to retry."*

An approval inbox built on that set would be a queue of rows that look answerable
and are not. That is the honesty rule violated at the exact point the product makes
its central claim, so **W3 blocks the entire human-loop workstream** and nothing in
W4 or W5 may ship before it.

The fix is a third variant, `ArbiterDecision::Hold`, and it cannot be uniform
across adapters:

- **ACP** can wait indefinitely — `session/prompt` has no timeout by design
  (`acp/mod.rs:67`).
- **Claude Code's `PreToolUse` hook** has a 5-second `HOOK_TIMEOUT_SECS`
  (`claude/hooks.rs:55`) after which it **fails open and the tool runs anyway**.

So an inbox row sourced from Claude Code is a five-second window and an ACP row is
unbounded. **That asymmetry must be rendered per row, never averaged.** A single
"waiting for you" treatment across both would tell the user a five-second decision
can wait.

**Runner-up hazard:** a hash chain cannot survive deletion from the middle.
`prune_events` deletes by age (`store.rs:1086`); Blocks are deliberately never
pruned (`store.rs:1082`). Therefore **chain `audit`, which nothing prunes — never
`events`.** And note that `audit`'s append-only property is *prose only*
(`store.rs:1475`): a future `UPDATE audit` breaks verification with no compile
error and no failing test. The constraint gets a test before the chain gets a line.

---

## 2. Workstreams

### W1 — macOS window lifecycle — **done**

Today there is no `CloseRequested`, no `on_window_event`, no `prevent_close`, and
no `set_activation_policy` anywhere in the tree. The only `RunEvent` arms handled
are `Opened` (`lib.rs:519`) and `Exit` (`lib.rs:1169`). Clicking the red button
destroys the only window and the process exits.

Three things must land in the same change, because shipping the first alone
produces a window the user cannot get back:

1. **Close hides.** `.on_window_event` on `main`, matching
   `WindowEvent::CloseRequested { api, .. }` → `api.prevent_close()` + `window.hide()`.
   Decision expressed as a pure function next to `hotkey::toggle_for`, so
   `cargo test` holds the rule where it cannot hold the delivery.
2. **Re-show routes.** `hotkey::summon` (`hotkey.rs:230`) already does
   unminimize → show → set_focus and works unchanged once the window is hidden
   rather than destroyed. But the hotkey is unset by default, so add: a
   **"Open Tervin"** item at the top of the menu bar extra (`macos.rs:379`), and
   `RunEvent::Reopen { has_visible_windows: false }` → `summon` for the Dock icon.
   `RunEvent::Reopen` is confirmed present in tauri 2.11.5 (`app.rs:279`).
3. **Two things this must not break.** `RunEvent::Exit` is where
   `connection_profiles::forwards_stop_all()` reaps `ssh -N` children
   (`lib.rs:1160`) — a real quit must still reach it, and the application menu's
   Quit does, because it goes through `NSApplication.terminate:` rather than
   through `CloseRequested`. And the UI's `pagehide` session flush no longer fires
   when the window only hides, so **session save must move onto the hide path**
   or the user loses their layout on every close.

Also: `macos.rs`'s `window_behaviour` row (`macos.rs:518`) currently describes a
product that will no longer behave that way, and `tests/macos_capabilities.rs`
walks these rows. It gets updated in the same change.

E2E is safe: the harness stops the app with `SIGTERM` (`tests/e2e/app.ts:311`),
never the close button.

### W2 — Notifications and the preference that turns them off — **done**

`should_notify_long_command(duration_ms, window_focused)` (`macos.rs:1374`) is the
whole policy: over 30 s, and only while Tervin was not in front of you. It is a
good rule and it is well tested (`tests/notification_policy.rs`).

**There is no user preference anywhere.** Three post sites — `commands.rs:1070`,
`commands.rs:1108`, and the approval banner at `state.rs:2218` — none consults a
setting. The store has `visualBell` and `audibleBell` (`store.ts:942`, `:950`) and
nothing for system notifications.

Work:

- Extend the pure policy to take the preference, so *the refusal is testable*:
  `should_notify_long_command(duration_ms, window_focused, prefs)`. Never branch at
  the call site — one derivation, the way the Dock badge and the top-bar chip share
  `threadsNeedingUser`.
- Three independent switches, because they interrupt for different reasons and a
  single "notifications off" would silence the approval banner, which is the one
  notification that is load-bearing: **finished commands**, **approvals**,
  **agent turn ended**.
- Respect the OS as well as the app: if the user has denied Tervin notification
  permission at the system level, Settings must say *"macOS is not delivering
  these"* rather than showing a switch that does nothing — `docs/DESIGN.md`'s
  "silent disabled controls" is an instant reject.
- `Delivery`/`NO_BUNDLE` (`macos.rs`) already models "we did not post and here is
  why"; the preference becomes a fourth reason, not a silent return.

### W3 — the real hold — **done**

The third variant on `agent-runtime/src/runtime.rs:403`, threaded through
`TervinArbiter::decide` (`state.rs:2146`) so that a held request stays held and the
agent stays blocked, with the answer delivered through the one existing
`resolve_request` path (`commands.rs:2655`) — never a second one.

Per-adapter behaviour is the deliverable, not an afterthought:

- ACP: hold on `session/request_permission` until answered.
- Claude Code: hold up to `HOOK_TIMEOUT_SECS`, then **fail open and say so** —
  the request's row must change to "not gated: the hook timed out and the tool ran",
  because the alternative is an inbox row claiming a decision that the runtime had
  already stopped waiting for.
- Observe-only runtimes: unchanged; they never held anything.

The claim its test has to make: a held request blocks the agent until a human answers, and a Claude Code hold that runs out of time is recorded as ungated rather than denied. No test name is given here on purpose — a document naming a test that does not exist yet is a claim with nothing behind it, which `docs.evidence.test.ts` fails on and is right to.

### W4 — Run identity and the ledger — **done**

**Phase 0 — context plumbing.** `repo_root`, `worktree_root`, `branch` onto
`ActionContext` (`policy.rs:174`, four constructors) and `ArbiterRequest`
(`runtime.rs:383`). Resolved once per Thread/pane and cached — never per
`evaluate`, which sits in the agent's blocking path.

**Phase 1 — identity.** `RunId` via the existing `define_id!` macro
(`tervin-core/src/ids.rs:20`, one line). `turn.started` / `turn.ended` on
`EventPayload`, `run_id` on the `TervinEvent` envelope. `kind()` makes every
adapter a compile error, which is the point — Codex first, ACP second, Claude last.
This moves `ARCHITECTURE.md:31` from 32 event names to 34, which
`docs.cratemap.test.ts:429` checks.

**Phase 2 — the table.** A deliberately *thin, pointer-shaped* `runs` table. It
must not duplicate the 27 columns `blocks` already has; it links them:

```
runs(id, parent_id, actor, intent, cwd, repo_root, worktree, branch,
     started_at, ended_at, exit_code, gate, cost_json, block_id, thread_id, event_id)
```

`gate` is **derived** from `RiskAssessment.enforceable`, never a second opinion on
it (`ARCHITECTURE.md:103`). `files_touched` stays a **query**, not a column —
`Store::file_attributions` (`store.rs:1176`) already derives per-file claims from
`patch.applied` and `file.changed`, and its doc comment is an explicit honesty
decision: a change made another way is *absent from the list rather than assigned
to whichever Thread happened to be running*. A column populated by inference would
contradict that.

New table goes in the same `execute_batch` in `migrate()` (`store.rs:82`) — there
is deliberately no version counter; `CREATE TABLE IF NOT EXISTS` is the whole
upgrade path. New columns on *existing* tables go in `ADDED` (`store.rs:344`) as
string literals, because SQLite binds values and never identifiers.

`runs` needs a retention rule in `prune_events`' shape (dependents before parent,
one transaction) — or an argued exemption like the one Blocks have.

### W5 — Integrity — **chain done, export withheld**

1. **Hash-chain `audit`.** `sha2` is already a dependency of `block-engine`
   (`Cargo.toml:38`, used for `Workspace::digest`) — no new crate.
   `append_audit` (`store.rs:1482`) gains `prev_hash`/`digest`, which changes its
   signature and every caller.
   **Before a line of it:** a test that fails on any `UPDATE audit` or
   `DELETE FROM audit` reaching the store, so the append-only contract stops being
   prose.
2. **The export is not built, and that is the finding.** The design's palette command
   says *"Exported 412 runs as a signed file. Anyone can check the seal without
   trusting Tervin."* Neither half of that sentence is true of anything Tervin can
   produce today: there is nowhere honest to keep a signing key in an application that
   is deliberately unsigned, and without a signature an exported file proves nothing to
   somebody who does not already trust the machine it came from. Shipping the button
   with the copy softened would still leave a feature whose only real use is to be shown
   to somebody else.

   So the surface ships the check and not the export, and says plainly what the check is
   worth. `ledger.dom.test.tsx` holds it there: `never_calls_a_verified_ledger_signed_or_proof`
   fails if the words "signed", "proof" or "guarantee" ever reach that result line.
   Building the export is a decision about key storage first and a feature second.

### W6 — The human loop — **done**

Depends on W3 and W4-Phase-0. All three parts have landed.

- **Blast radius** is `crates/rules-engine/src/blast.rs`: `Reach`, `NamedPath`,
  `Widening`, and `blast_radius()` as a pure function over the assessment plus the
  command line. It reuses `classify::inspect` rather than parsing again.
- **Approval inbox** is the band at the top of `ui/src/surfaces/agents/`, oldest first and
  never re-sorted by risk, each row carrying its reach and whether an answer still reaches
  the agent. `pendingDecisions` is the one derivation the inbox, the top bar's pill and the
  agents table's badge all read.
- **Fleet view gaps** closed last, and they were a counting bug rather than a display
  one. The Deck's heading still counts Threads, because that is what its rows are; a
  `deck-decisions` chip beside it counts *requests*, including the ones with
  `thread_id: null` that no count in the product reached. Per-row age is measured from
  the Thread's last event — a `ThreadView` has no start time — and is drawn only while
  the row is working or waiting. One clock for the whole Deck: `BackgroundGroup` had its
  own interval, and two tickers a second apart draw two rows that disagree about what
  "3m 04s" means. No bar anywhere, for the reason `TaskProgress` has no denominator.

Five claims in `agentdeck.groups.dom.test.tsx`, including the two that name the hole:
`counts_three_decisions_on_one_waiting_thread_without_claiming_three_agents` and
`counts_a_decision_that_belongs_to_no_thread_which_nothing_used_to_count`.

- **Blast radius** as a pure function over the assessment plus the new context:
  files inside the worktree, files outside it, repo-root destructive forms.
  Reuses `classify::inspect`, which already identifies the programs.
- **Approval inbox**: a queue over held requests, prioritised, each row carrying
  its own deadline (five seconds or unbounded — see §1) and its blast radius.
  Built before the fleet-view gaps so there is **one derivation of "waiting"**
  rather than two.
- **Fleet view gaps** (the view itself ships): nothing counts pending *requests* —
  every count reads `threadsNeedingUser` (`store.ts:7654`), which filters Threads,
  so a request with `thread_id: null` is counted nowhere and a Thread with three
  pending requests counts as one. Add a request-count badge *beside* the Thread
  count, never replacing it. Add per-row age using the existing 1000 ms ticker
  (`surfaces/agents/useAgents.ts`), never a second clock, and never a bar
  (`TaskProgress` has no total, by design).
- Read state via `announces_state()`, **never `turn_active()`** — it is not
  answerable for Claude Code and defaults false (`claude/mod.rs:898`).

If this becomes an eighth surface: `SURFACES` (`App.tsx:245`) is the one list, but
three hand-written literal surface lists that TypeScript cannot catch also need
updating (`accessibility.dom.test.tsx:41`, `topbar.dom.test.tsx:140`,
`app.density.dom.test.tsx:285`), plus the hard-coded `toBe(7)` at
`design/columns.test.ts:1317`, plus `CLAUDE.md:213` and `README.md:176`.

### W7 — MCP server — **done**

`tervin mcp` serves the Ledger over stdio. Two tools, both read-only: what has actually
run — the command **or the refusal**, who asked, how it ended, and whether anything was
really stopping it — and a check that the seals still agree.

**It was written against `docs/EXTENSIBILITY.md` rather than around it**, and that page now
records the argument. All four conditions are met, and the first is met better than the
page imagined: the stable surface is a published protocol Tervin does not own, so the
stability promise is somebody else's. The third is met literally — every answer is a row in
the Ledger attributed to `external tool "mcp"`, because a process on the far end of a pipe
cannot prove who it is.

**Read-only is the design, not the first slice.** It keeps the whole surface on one side of
the gate: nothing to classify, nothing to approve, no route from a misbehaving client to a
shell. A gated *action* over MCP has not cleared that bar and is a separate argument.

**Off by default and by its own switch.** Turning on external control — a socket that can
type at your prompt — and turning on the handing of your history to an agent are two
different decisions.

The egress rule is enforced in code rather than in review: rows are built field by field
instead of derived, so the next field added to a ledger row cannot leave the machine
without somebody choosing it. `what_it_hands_over_carries_no_output_no_files_and_no_environment`
asserts it on the wire.

Thirteen tests drive the real JSON-RPC over real pipes, including the notification that
must be answered with nothing, a malformed line that must not drop the session, and an
unimplemented method refused by name.

**Found while wiring the CLI word:** the sentence I first wrote contained an apostrophe,
and fish descriptions are single-quoted with no escape sequences available inside them — so
the generated completion script would not source, and the parse error surfaced on a *later*
line. Two existing tests caught it, one of them by running a real `fish`. The tree's own
rule is that table sentences carry no apostrophe; the sentence was reworded rather than the
generator patched, because escaping in one of three generators would make the three
disagree.

### W7 — MCP server, as originally planned *(last)*

Not a new architecture: a `tervin mcp` stdio server wrapping the verbs
`ctl.rs` already implements, which is the working template for a non-webview actor
and already writes the same two audit rows.

Four hard constraints:

1. It is a **fifth actor** and needs its own `ActionContext` constructor that
   frames its self-reported name (`policy.rs:1110`).
2. Any gated action returns through the one `resolve_request` path — never a second.
3. The store has no reader shaped for it: `recent_audit(limit)` (`store.rs:1516`)
   has no filter, no cursor, no query by thread/actor/time.
4. `docs/EXTENSIBILITY.md:96-121` is a standing refusal with a four-condition bar.
   An MCP server lands inside that decision and **must argue with the page**, not
   route around it. The page names the sanctioned growth path: *"more verbs on the
   socket — each added one at a time, because each is a permanent promise."*
   And CLAUDE.md's egress rule applies in full: *"this holds for local endpoints
   too."* A Tervin MCP server the user did not enable is the same mistake
   `mcp.rs:10` already argues against, pointed the other way.

### W8 — Rendering — **measured, the plan changed, and step 1 is done**

The strategy document's premise is that xterm.js is the latency liability and a GPU
renderer is the answer. **The first measurement says otherwise, and it was cheap to
take.**

`crates/terminal-core/tests/input_latency.rs` times a keystroke from `PtySession::write`
to its echo arriving at the event sink — the write syscall, the kernel line discipline,
the reading thread, the coalescing pump. Over 40 samples against a real `cat` on a real
PTY:

    median 8.3ms   best 6.3ms   worst 9.1ms

**That is before anything is drawn.** The window server delivering the keystroke and
xterm.js painting the glyph are both outside it, so it is a floor on Tervin's input
latency and never the whole of it.

The shape of the distribution names the cause: `FLUSH_INTERVAL` in `pty.rs` is **6ms**,
and its comment says it was chosen to sit under one frame at 60Hz *so interactive echo
still feels immediate*. That reasoning is defensible for throughput — the coalescing is
what gets 90 MiB/s — and the measurement is what it costs: the best sample is 6.3ms, which
is the interval, and no sample can be faster than it.

**So the single biggest lever on Tervin's input latency is its own flush interval, and a
renderer swap does not touch it.** A libghostty embed would replace the half that has not
been measured while leaving 6ms of the half that has. That does not make the rendering
work wrong — font quality is real, and the memory gap looked real too, 462 MiB
against Terminal.app's 198 — but it means the workstream cannot start with the renderer.

What the numbers do not cover, stated because it is the larger half: keypress to glyph
needs a camera or a screen-capture loop against a running application, and nothing in
`cargo test` can stand in for it. Nothing in the product may quote 8.3ms as though it were
end-to-end latency.

Next in this workstream, in order:

1. ~~Decide the flush interval against a measurement rather than against a frame
   budget.~~ **Done.** `ECHO_INTERVAL` (1ms) and `ECHO_BYTES` (512) in `pty.rs`: the
   flush deadline follows the batch, so a keystroke's echo leaves within a millisecond
   and a build log still coalesces for the full frame. There is no interactive mode to
   read at this layer — `vim` and `cargo build` are the same pipe — so the switch is on
   how much came back, which is the only thing that tells them apart.

   Re-measured on the same machine with the same test:

       before: median 8.3ms   best 6.3ms   worst 9.1ms
       after:  median 1.53ms  best 1.19ms  worst 1.61ms

   That is 6.8ms removed from Tervin's own input pipeline, and it confirms the diagnosis
   rather than merely acting on it: the cost was the timer, not the drawing. It is still
   a floor and not end-to-end latency, and nothing in the product may quote it as one.
2. Measure keypress-to-glyph properly, which needs the harness the comparison script
   already has half of.
3. Fix the comparison harness's silent absence: an uninstalled competitor is skipped by
   `[[ -d "$app" ]] || continue` and leaves **no row at all** in `competitors.json`, so
   the artefact cannot be read to tell "not installed" from "measured". kitty and
   Alacritty are absent on this machine today; the committed file records them as having
   opened no surface, which was true when it was written and is not the same claim.
4. Only then evaluate a GPU canvas, against a gap that has been sized.

### What the memory number turned out to be

**The 462 MiB is substantially an artefact of the instrument, and the like-for-like gap
is much smaller than the artefact says.** This is the same shape as the latency finding
one section up: a number that everyone had been reasoning from, taken with the wrong
tool.

`scripts/renderer-comparison.sh` and `tests/e2e/renderer-comparison.ts` both sampled
`ps -o rss=` and summed it across a window's processes. RSS counts *resident pages of
every mapped shared library*, so the dyld shared cache and the WebKit frameworks are
charged to each process that maps them. **Tervin is four processes — the host and three
WebKit XPC services — and Terminal.app is one.** The comparison therefore charged Tervin
up to four times for pages Terminal.app was charged for once.

Measured on the machine that produced the artefacts, an idle Tervin host:

    ps -o rss=                 92.3 MiB
    vmmap Physical footprint   29.5 MiB
    vmmap dirty (private)      11.4 MiB
    vmmap __TEXT resident     548.4 MiB   ← shared framework code, every Cocoa process

A separate decomposition, by malloc zone, puts **10.5 MiB of live heap across all seven
zones**, of which the typed zone names 5.36 MiB as CFString / NSDictionary / ObjC class
metadata / ICU — leaving **5.15 MiB as an upper bound on everything Rust holds**, and
libsqlite3 and libicu are inside that bound too. There is no 122 MiB of Rust retention to
find, and the per-subsystem audit agrees: every buffer in `terminal-core`, `block-engine`
and `file-index` is per-pane or per-thread and is zero with no panes.

**`phys_footprint` is not the true number either, and the fix does not pretend it is.**
It is not "RSS minus shared pages": it counts compressed and IOKit memory RSS does not,
and on this machine a WebContent process reads *higher* by footprint than by RSS while
the Rust host reads three times lower. So the harness publishes **both columns and the
process count**, and the reader sees the disagreement instead of inheriting whichever one
somebody picked. Correcting the instrument narrows the gap by an amount that cannot be
named until both terminals are re-measured with it.

**Two more caveats on the old row, both of which make it less comparable still.**
Terminal.app's 198 MiB is a single sample (n=1) from 2026-08-17; Tervin's 462 is a
five-launch median from 08-19. And the "idle" sample is not an idle app — it is taken
after a scratch pane is open and a shell has drawn a prompt, with the React tree mounted
and xterm's canvases live, so it was never the "empty webview" figure it was read as.

**What is actually addressable is a few MiB, not seventy-seven.** A bare
Swift + WKWebView harness decomposes the webview: 27.6 MiB is a blank WebContent process
before any page, 21.8 MiB is the 1.4 MB JS bundle (16x its own size), and 42.5 MiB is the
mounted React tree with one xterm and its two 2272x1100 canvases — of which one 2D
cursor-layer backing store is 9.53 MiB, and that canvas belongs to xterm.js rather than to
anything in `ui/src`. Deferring the 35 conditionally-rendered surface and overlay modules
projects 3.6 MiB, which is **below this instrument's own 8.1 MiB idle noise floor** and is
therefore not worth the first-open latency it costs.

The remaining honest question is problem A, the +177 MiB the webview gains on load. The
retained scrollback accounts for only 21-23 MiB of it — `(rows + 10,000) x cols x 12
bytes` for one pane — so dividing the delta by the cells that survive gives 227 bytes per
retained cell against xterm's actual 12. Most of that delta is transient: xterm's
`WriteBuffer` carries a 50,000,000-byte discard watermark and keeps up to 50 already-parsed
chunks alive, and the PTY reader feeds an unbounded channel in 64 KiB units. **Sizing it
needs a sample taken after the terminal settles, and RSS cannot make that distinction** —
a second sample that comes back equal is as consistent with "drained, pages still
resident" as with "still retained". That is the next measurement, and it is not taken here.

### W8 — Rendering, as originally planned

Measured position today (`artifacts/renderer-comparison/aggregate.json`): Tervin
sustains **90.8 MiB/s** against Terminal.app's **42.0**. Throughput is not the gap.
Two real ones:

- **Memory**: 462 MiB loaded vs Terminal.app's 198 MiB — **and that comparison does not
  hold, which is the second thing this workstream measured rather than assumed.** See
  "What the memory number turned out to be" below. Of the 462, of which
  `WebKit.WebContent` is 279 MiB.
- **Input latency**: *unmeasured*. This is the number reviewers actually ding,
  and Ghostty/kitty/Alacritty are all recorded as `"status": "unmeasured"` in
  `competitors.json` — the harness launched them and they never opened a surface.

So the honest staged path is:

1. **Measure what is unmeasured.** Fix the competitor harness; add a
   keypress→glyph latency measurement. You cannot close a gap you have not sized.
2. **Spend on the xterm.js side where it is cheap**: glyph atlas and
   `rescaleOverlappingGlyphs`, custom box-drawing/powerline glyphs, ligature
   handling, scrollback memory.
3. **Build the seam, not the renderer.** Define the pane's renderer boundary so a
   native canvas can be swapped behind it. The existing crash-fallback ladder
   (`renderer.ts:53`, `webgl → canvas → dom`, durable across a GPU process abort)
   is already the right shape for a fourth rung.

A libghostty embed is a project, not a task, and this document does not claim it.

**Kitty graphics** belongs here rather than in protocol adoption. APC is currently
routed to `StringPassthrough` and discarded (`osc.rs:292`), and
`@xterm/addon-image@0.9.0` implements sixel and iTerm2 IIP only. Recognition is
cheap; rendering means writing a placement model (z-index, unicode placeholders,
image ids, deletion, shared-memory transmission) and teaching the daemon's replay
backlog (`daemon/server.rs:925`) about persistent placements. Under the honesty
rule this stays **absent** rather than half-claimed.

### W9 — Release — **done**

The four red tests were not a code defect and not an unreleased tag. **v1.0.2 published on
2026-08-25 with all four assets**, and `release.yml` had already regenerated the cask and
the formula from that build's own checksums. What had not happened was the follow-up
commit, and nothing goes red until the doc tests run:

- six status notices still said *"v1.0.1 is released"*;
- the README's route table still promised v1.0.1 on all four installable routes, and still
  carried the "one release behind" paragraph that says it is deleted by the release that
  carries them;
- `CHANGELOG.md` still filed the shipped `$HOME` fix under `## Unreleased`;
- `packaging/npm/` still pointed at the v1.0.1 tarball and its digest — which is a
  404-shaped `npx tervin` the moment the package is first published by hand.

Each digest was recorded the way CONTRIBUTING.md requires rather than copied: the asset
downloaded, `shasum -a 256` run over it, and the result compared against the release's own
`SHA256SUMS.txt`, against the digest the GitHub API reports, and against what the cask and
formula already pinned. Four readings, three from a source other than the file, all
agreeing. The suite refuses a digest in the npm manifest with no row against that exact
artefact name in the table, because *a number nobody wrote down observing is
configuration*.

Still true and unfixed: `tag-on-version-change.yml` pushes the tag with the default
`GITHUB_TOKEN`, which cannot start `release.yml`. v1.0.2 was dispatched on the tag ref by
hand. A PAT or deploy key in the tag job is the real fix.

### W9 — Release, as originally planned

Four vitest failures on a clean tree, all in `design/docs-consistency.test.ts`,
all saying the same thing: **the tree is at 1.0.2 and no 1.0.2 was ever released.**
The tag is cut and nothing builds it. These are not code failures and must not be
"fixed" by editing the assertions — the fix is to dispatch `release.yml` on the tag
ref. Until then this is the project's only red, and it is red for an honest reason.

### W10 — Distribution: the macOS story — **done**

Three things landed, and the first was bigger than the plan thought.

**Ad-hoc signing was not cosmetic.** `tauri build` leaves the arm64 binary carrying the
*linker's* automatic signature — the thing that lets an arm64 Mach-O execute at all — and
that is a signed binary, not a signed bundle. On the v1.0.2 build `codesign -dv` reported
`Identifier=tervin-6ad3da24e4eb771b` (a linker hash, not `dev.tervin.app`),
`Info.plist=not bound`, and `Sealed Resources=none`. TCC keys what it remembers on the
code's identity, so the notification authorisation Tervin asks for on its first post was
being remembered against something that changes when the binary does. Signing the bundle
ad-hoc binds the Info.plist, seals the resources, and sets the identifier — verified on
2026-08-26 against the real bundle: `codesign --verify --strict` reports *valid on disk*
and *satisfies its Designated Requirement*.

It does **nothing** for Gatekeeper, and the workflow says so. It also does not reach the
`.dmg`: `tauri build` emits the app and the disk image in one invocation, so the image
already contains the linker-signed bundle by the time the step runs. What it covers is the
tarball — the `curl` and `npx` routes, which are the two the README recommends.

**The cask's expiry was stated, and the expiry is not real.** Homebrew disables
Gatekeeper-failing casks in its own repository on 1 September 2026, and this repository is
its own tap: Homebrew's maintainers say they do not check signing status on third-party
taps. The README said the route was expected to stop working and now says what is
actually true, which is that it survives the date and still meets the dialog.

**A stale claim was corrected, and it was understating.** The README told readers the
public formula route's first build line "is still the one that fails" on `npm ci`. That
repair landed: `Formula/tervin.rb` on `main` and in the v1.0.2 tag runs `pnpm install
--frozen-lockfile`. Telling somebody a working route is broken is the same defect as the
reverse, pointed the other way.

### W10 — Distribution, as originally planned *(days)*

From `tervin release.md`. **Two of its Stage 0 items are already done** and should not be
re-done: `SHA256SUMS.txt` is generated and verified by `release.yml:208,277`, and the
`npm ci` failure that broke the formula route through v0.1.0 is fixed in the Formula this
tag carries (`Formula/tervin.rb:32`, `README.md:822`).

What is left:

- **Make `brew install --formula tervin` the single headline command**, and demote the
  Cask to a fallback. The reasoning is the whole macOS
  strategy and it is worth restating: `com.apple.quarantine` is applied by the
  *downloading application*, not the kernel — `curl` and `brew` do not set it, browsers
  do. A formula-compiled binary and a `curl`-installed bundle both launch with no
  Gatekeeper dialog, unsigned. A browser-downloaded `.dmg` is the only ugly route.
- **Ad-hoc sign the `.app` in CI.** `release.yml:185` already *checks* for a Developer ID
  and correctly reports its absence; ad-hoc signing is the step that is missing.
- Homebrew disables unsigned casks in **its own repository** on 1 September 2026. That
  was read here as a deadline for this tap and it is not one, so the ordering is tidy
  rather than urgent. What still argues for it is the dialog, which the cask route cannot
  avoid now that `--no-quarantine` is gone.

Threshold that changes it: a website "Download for Mac" button aimed at non-technical
users. At that point the $99 Developer ID and notarization in CI stop being avoidable,
because the browser route is the one the loophole does not cover.

### W11 — The platform seam — **done**; Linux itself — **cannot be done here**

`tervin-core/src/platform/mod.rs` is the seam, and the interesting part of it is not the
enum.

**It removed a second `Platform`.** `macos.rs` had one with two arms — macOS, and a string
for everywhere else — which is the right shape for "am I on a Mac" and the wrong shape for
a socket choosing between a Unix socket and a named pipe. Two enums for one question is how
a build ends up believing it is on Linux for one decision and merely not-macOS for another.

**`exercised` is the honest half, and it is a fact about people rather than about code.**
On a platform nobody has run, nothing reaches `Supported` — however plainly portable the
implementation is, because plainly portable is a prediction and `Supported` means observed.
`nothing_reaches_supported_on_a_platform_nobody_has_run` enforces it. Flipping a platform
is a claim somebody makes in a commit with their name on it.

The table states, per platform, what is missing and what stands in for it: ConPTY for the
pseudo-terminal, a named pipe with a security descriptor for the socket, Windows Hello for
Touch ID, WSL for tmux and zellij. And it names the consequence a reader would not work out
alone — the Claude Code hook rides on the same socket, so the gate goes with it.

**Linux support itself is not something this session can honestly deliver**, and that is a
finding rather than an excuse. The README already says it: *"Should work on Linux is not a
claim, it is a guess."* Shipping a platform nobody has executed would be the exact failure
the honesty rule exists to prevent, at the largest scale available. What the seam buys is
that the work can now be done honestly by somebody with the machine: implement, run, and
move the row.

### W11 — Platform traits, then Linux, as originally planned *(2–4 weeks)*

The minimum viable cross-platform release, and cheap because the tree is already
Unix-first. Order matters: the traits come first and Windows and Linux are independent
once they exist.

- `Pty`, `ControlSocket` and `Biometrics` as traits, plus a `PlatformCapabilities` value.
  This is the seam both W11 and W12 need, and it is the same shape `Located` and
  `CapabilityLevel` already use — an absence carries a reason.
- AppImage (built on Ubuntu 22.04), `.deb`, `.rpm`, an AUR `-bin` PKGBUILD.
- Auto-detect NVIDIA and set `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
- `touch_id_gate` unavailable on Linux **with a reason** — the honesty rule, and
  `capability_surface.rs:688` enforces it.
- Skip Flatpak and Snap: both fight a terminal's need to spawn host processes and read
  the filesystem. Revisit on real demand, not on principle.
- Skip Homebrew-on-Linux entirely; it is not a viable GUI channel.

### W12 — Windows native *(2–4 months)*

Months, not weeks, and the document is right to say so. Strict order within the stage:

1. ConPTY via `portable-pty`, behind the `Pty` trait.
2. Named-pipe `ControlSocket` via `interprocess` — **both** the `tervin ctl` socket and
   the Claude Code hook socket, and the hook's ability to connect to a pipe path has to
   be *verified* rather than assumed. That one is load-bearing: the gate is the product.
3. Daemon as a detached process plus a Job Object.
4. Windows Hello via `UserConsentVerifier` interop.
5. `tervin://` via the deep-link plugin.
6. OSC 133 for pwsh and Git Bash.
7. Honest degradation of tmux and zellij, with WSL documented as the full-fidelity path.

Apply to **SignPath Foundation early** — approval takes days to weeks — so the installer
is signed before winget. Ship Scoop and GitHub Releases first (unsigned-friendly), winget
after signing. If SignPath stalls, Azure Trusted Signing is $9.99/month.

Do not let Windows block Linux. Once the traits exist they are independent.

### W13 — surfaces and palette done; the caution colours are the one deviation

**The palette migrated.** Both chromes now carry the redesign's values — the near-black
neutral ramp and the indigo accent under Graphite, white-on-cool-grey under Paper — and
every pinned measurement moved with them. Two things came out of it that were not in the
plan:

**The contrast got better across the board.** Darker wells raise every terminal palette's
weakest slot: `tervin-dark` from 3.94 to 4.18 under Graphite, and eight palette entries
that used to fall below AA-large no longer do. Paper's green stopped failing AA entirely.
A block in `contrast.test.ts` that existed to record a *near miss* — Paper's muted clearing
AA by 0.08, "about two 8-bit steps" — now records the opposite, and the prose says so
rather than keeping a number that had stopped being the interesting fact.

**Two mappings were wrong and the suite caught both.** The redesign's `--raised` is a
lifted surface; Paper Chrome's `panel2` is the opposite — it sits *between* the page and a
panel, and the status rail is painted from it. Mapped to `--raised` it made the floor the
brightest surface in the room, which the zones test's floor claim refused (that claim went
with the status bar in spec 048). It belongs on
the redesign's `--sunk`. And the scrim was Paper's old well, which under an `#08080A`
application background would have *lightened* what it covered — a scrim that brightens the
terminal it is pushing back is not a scrim.

**The one deviation, and it is deliberately visible.** `amber` and `red` are still Paper
Chrome's, because the redesign defines neither — see below. They are warm values chosen
against warm graphite and they will read as slightly foreign against a cool near-black.
That is the correct state for a deviation: noticeable, cheap to correct, and impossible to
forget. Inventing two colours would have made the gap invisible and permanent.

**The type migrated too.** Geist and Geist Mono are vendored through `@fontsource` at the
same pinned 5.3.0 the Plex packages were, and both Plex packages are gone — the CSP reaches
no external host, so this is a dependency rather than the stylesheet link the redesign's own
document uses. The weights bundled are still the ones `ui/src` renders (400, 600, 700 sans;
400 mono) rather than the three the redesign asks Google Fonts for: *a weight nothing reads
is bytes shipped for a claim that is not true* was already the rule and it still holds.

Two things fell out of it that a find-and-replace would have shipped broken:

**Geist runs about 4% wider than Plex at the same size**, and `columns.test.ts` decodes the
real `hmtx` tables rather than trusting anything, so it named seven fixed columns that
overflowed — `permission.requested` at 116.56px in a 116px column, a 24-hour clock at 53.11
in 52, `text-generation-webui` truncating in the Deck, a git change marker at 10.10 in 10.
All seven widened. None of that is visible in a diff of colours and font names.

**A test forbade naming Geist at all**, because the document had claimed it for the whole
time the repository shipped none of it — *"a face named in a specification and shipped by
nobody renders as the fallback, and reads as correct until someone compares the two by
eye."* That rule is right and it is why the test existed; Geist has now come off the list
because it is bundled, which is the standard the test states: **the claim follows the thing
working, not the other way round.** Inter and JetBrains Mono are still forbidden.

**The nav restructured, and my earlier reading of it was wrong.** I had said the redesign
renames `agents` to `fleet` and drops debug, tasks and history — inferred from the set of
`surface:` strings rather than from the nav itself. The actual `dockDef()` is seven items
and keeps both Debug and Tasks: `terminal ⌘1 · fleet ⌘2 · ledger ⌘3 · review ⌘4 · plan ⌘5 ·
tasks ⌘6 · debug ⌘7`. The internal id is `fleet` and **the label is still "Agents"**, so
there is no user-facing rename at all.

What actually changed, and why each is worth having:

- **Agents moves to ⌘2 and the Ledger to ⌘3.** The two surfaces whose questions have a
  clock on them come first: an ACP agent waits as long as you take and a Claude Code hook
  waits about three and a half seconds, while a plan does not go stale while you read it.
- **The Agents badge counts decisions, not running Threads.** This is the same argument the
  Debug badge already makes about warnings: a count of what is *running* is lit for most of
  a working session, and a badge that is usually lit is one people stop reading. It is also
  the number a person can act on — a Thread holding three requests is one agent and three
  questions.
- **History stays, at ⌘8.** The redesign's dock omits it, and an omission from a mockup is
  not a decision to delete a surface: History holds prompt history and its search, which
  the Ledger does not — the Ledger is what *ran* and History is what was *asked*. Removing
  it would re-create by hand the exact defect CLAUDE.md records, History being the one
  surface a search could not find.

### W13 — the earlier reading, kept because the shape of the work changed

**Built, because it does not depend on the palette:** the Ledger surface (⌘8) and the
approval inbox — the design's *"Answer what is waiting"* — sitting above the Deck on the
Agents surface. The Deck lists agents and groups them by state; the inbox lists
**decisions**, which is a different question, and the two counts come apart in both
directions. Each row says where the command is pointed, whether an answer still reaches
the agent, and whether Tervin could have stopped it at all — and every button goes through
the one `resolveApproval` path, which `disclosure.safety.dom.test.tsx` enforces by refusing
any new component that reaches a decision path without being named.

**Not built, and it needs an answer rather than more work:** the chrome. `Tervin.dc.html`
replaces the palette (near-black with an indigo `#6e7bff` accent, against Paper Chrome's
teal) and the type (Geist and Geist Mono, against IBM Plex). That is not an increment —
`docs/DESIGN.md` is the authority `design-doc.test.ts` reads every hex, rung and chrome
height out of, so the document and the tokens move in one edit or the suite is red the
whole way. A half-migrated palette matches neither design.

So the question is one somebody has to answer rather than one more thing to implement:
**is Paper Chrome being replaced wholesale?** It is a documented, machine-checked design
system with a stated argument — the well is always the darkest surface, chrome is
furniture, a component never branches on which chrome is on. The redesign keeps that
structure and changes every value in it. That is a legitimate thing to do and it is not a
decision to take from inside a refactor.

Geist also has to be vendored: the app loads fonts through `@fontsource` because the CSP
reaches no external host, so the swap adds dependencies rather than a stylesheet link.

#### The chrome migration, sized

Verified rather than estimated, so the next pass is mechanical rather than exploratory.

**The design's palette clears the contrast rules, with two exceptions and one of them is
already solved by the design itself.** Computed against the design's own surfaces:

| token | dark on `#0d0d10` | Paper on `#ffffff` |
| --- | --- | --- |
| `ink` | 17.67 | 18.63 |
| `ink2` | 11.43 | 11.02 |
| `muted` | 5.92 | 5.93 |
| `dim` | **3.04** | **3.04** |
| `acc` | 5.49 | 5.81 |
| `accHi` | 7.25 | 7.72 |
| `sage` | 11.14 | **3.63** |
| `sageDeep` | — | 5.40 |

`dim` is below 4.5 in both — and the tree already floors it at 2.76 and 2.63, because it
is timestamps and placeholders rather than text anybody reads, so 3.04 is an improvement
rather than a regression. Paper's `sage` at 3.63 is the one real gap, and the design ships
`--sageDeep` at 5.40 for exactly that; the repo's `accHi` pattern is the same idea, so it
lands where a deep variant already belongs.

**What the migration actually touches**, counted:

- `BRAND` in `themes.ts` — about fifteen values, plus the Paper chrome's set.
- `BRAND.teal` and `tealBright` need renaming. The *public* token is already
  `--tervin-accent`, so nothing outside `themes.ts` is colour-named — but a constant
  called `teal` holding an indigo is a lie in a name, and there are seven references.
- The pinned worst-case ratio table in `contrast.test.ts`: **thirteen entries, two columns
  each**, all recomputed from the new values. Not derivable from the table above — those
  are against `panel`, and the pins are against the worst surface each chrome has, which
  is `panel` under Graphite and `raised` under Paper.
- **Roughly 130 pinned hex values** across `docs/DESIGN.md` (28), `themes.custom.test.ts`
  (37), `theme-file.test.ts` (21), `contrast.test.ts` (22) and six other design tests.
  Each one is a deliberate guard rather than noise.

#### The one thing that is not mechanical: the design has no caution colour

**`Tervin.dc.html` defines no red and no amber.** Its whole palette is a near-black
neutral ramp, an indigo accent (`--acc`, `--accHi`, `--accDeep`, `--accSoft`, `--accLine`)
and a green (`--sage`, and the same four variants). There is exactly **one** warm hex in
the entire 164 KB file — `#e08b4f` — used inline, with no token, no pair and none of the
background/line/ink/dot set a callout needs.

The product uses amber and red in **145 places across twenty components**, and the ones
that matter are not decoration. They are the sentences the honesty rule exists for:

- *"Tervin cannot block this action."*
- *"Tervin could not have stopped this. Answering records what you decided."*
- *"The agent has stopped waiting for this one."*
- *"This reaches outside the worktree this Thread was given."*
- a path in a system directory, a Thread that failed, a Touch ID setting stranded on a Mac
  that can no longer ask.

The chrome carries `amBg`, `amLine`, `amInk`, `amDot` and `red` as a set precisely so
those can be drawn as one recognisable thing. A migration to this palette has two
options and both are decisions rather than translations: **derive a caution set that is
not in the design**, or **lose the distinction** — and losing it means the sentence
saying Tervin could not enforce something looks exactly like the sentence saying it did.

There is a hint at the intended answer, and it is worth taking seriously rather than
overriding: the design renders *"refused · and it stays on the record"* in `--accDeep`,
the indigo. That reads as a deliberate position — a refusal is a normal recorded outcome
rather than an error, and colouring it red would overstate it. If that is the intent it
is a *better* answer than the current amber for the refusal case specifically. It still
does not cover "Tervin could not have stopped this", which is not an outcome at all but a
statement about the gate.

**So the chrome migration is blocked on one design decision rather than on effort:** what
colour does a Tervin that cannot enforce something use to say so? Everything else — the
fifteen brand values, the two chrome sets, the thirteen contrast pins, the colour table —
is mechanical once that is answered, and the contrast analysis above says the rest of the
palette clears the rules.

### W13 — the redesign as first read

Source: the Claude Design project *Tervin Terminal Redesign*
(`c4a96eaf-a6b2-4389-a765-4b7fead6e96c`), file `Tervin.dc.html`. The project also holds
`Tervin Site.dc.html`, which is a different artefact — a marketing site — and is not this.

**It is not a reskin.** The design defines **six surfaces**: `terminal`, `plan`, `fleet`,
`ledger`, `review`, `settings`. The tree ships seven: terminal, plan, agents, review,
debug, tasks, history. So the redesign:

- renames **agents → fleet**, and binds it to ⌘2 with the label *"Answer what is
  waiting"* — which is W6b's approval inbox, drawn;
- adds **ledger** as a first-class surface, with two commands: *"Check the seal"* and
  *"Export proof"* — which are W5's hash chain and provenance export, drawn;
- takes debug, tasks and history out of the nav;
- promotes settings from an overlay to a surface.

**So the redesign is the strategy document made visual, and it depends on W4, W5 and
W6b.** Two of its six surfaces cannot be honestly drawn before the things behind them
exist, and drawing them anyway is the fake feature parity `docs/DESIGN.md` rejects by
name. The chrome can land first; those two surfaces cannot.

**One thing in it overclaims, and it is the one this product cares most about.** The
palette command reads *"Exported 412 runs as a **signed** file. Anyone can check the seal
without trusting Tervin."* W5's honest position is **tamper-evident, not signed**: signing
needs somewhere to keep a key, and the Keychain does not fit an unsigned application. The
copy has to say what the export actually is, or the export has to earn the word. It must
not ship saying "signed" over an unsigned file.

**One thing in it is exactly right and should be protected.** `bypassPermissions` appears
in the Agents settings group as a stated absence — *"Deliberately absent. A one-click way
to disable every check cannot be reconciled with telling you your actions are
reviewable."* That is the honesty rule done properly, and it is the row to point at if a
later revision tries to make it a mode.

What the chrome changes, mechanically:

- **Palette.** Near-black canvas (`--bg:#08080a`) with a rationed indigo accent
  (`--acc:#6e7bff`), and a `[data-chrome="paper"]` light set. The two-chrome model
  survives; every value in it moves.
- **Typography.** Geist and Geist Mono, against the tree's IBM Plex Sans and Mono. Both
  are already `@fontsource` dependencies' shape, so this is a swap rather than a new
  loading mechanism — but `ui/src/design/fonts.test.ts` and the glyph-advance checks pin
  the current pair.
- **Geometry.** A 52px header against the tree's own chrome heights, 8px radii, 32px
  control height.

The tax is known and large: `ui/src/design/design-doc.test.ts` reads the scales, the
rungs, the chrome heights, the fixed surface dimensions, the materials and **every hex in
the colour table** back out of `base.css`, `themes.ts`, `keymap.ts` and `App.tsx`, and
fails when either side moves. `docs/DESIGN.md` is the authority those tests read, so the
document moves first and the code follows it — not the other way round. Adding or
removing a surface additionally touches `SURFACES`, the `Surface` union, `keymap.ts`'s
bindings and `ACTION_STATUS`, three hand-written literal surface lists TypeScript cannot
catch (`accessibility.dom.test.tsx:41`, `topbar.dom.test.tsx:140`,
`app.density.dom.test.tsx:285`), the hard-coded `toBe(7)` at `design/columns.test.ts:1317`,
`CLAUDE.md:213` and `README.md:176`.

Order within the workstream:

1. `docs/DESIGN.md` rewritten to the new palette, type and geometry — it is the authority
   the tests read, so nothing else can land first.
2. Tokens in `base.css` and `themes.ts`; fonts; contrast report regenerated.
3. Chrome: header, nav, control heights.
4. Surfaces that already exist, restyled: terminal, plan, review, settings.
5. **fleet** — after W6b.
6. **ledger** — after W4 and W5.

---

## 3. Order of execution

```
W1  macOS window lifecycle ──┐
W2  notification preference ─┤  independent, ship first, small
                             │
W3  ArbiterDecision::Hold ───┴──┬── W6  blast radius → inbox → fleet gaps
                                │
W4  Phase 0 context ────────────┘
    Phase 1 RunId + turn events
    Phase 2 runs table ─────────┬── W5  hash chain → export
                                │
                                └── W7  MCP server (needs W4, W5)

W13 redesign  — chrome first; its fleet and ledger surfaces wait on W6b, W4 and W5
W8  rendering  — parallel throughout, starts with measurement
W9  release    — parallel, unblocks the four red tests

W9  cut 1.0.2 ──> W10 macOS story ──> W11 traits ──┬── Linux
                                                    └── W12 Windows
```

The distribution track is independent of everything above it and gated only on itself.
`tervin release.md` is right that this is the most immediate existential risk: a
single-platform, undistributed product does not get adopted however good the ledger is.

Rules that fall out of the dependency graph:

- **W1 and W2 first** because they are small, independent, and W1 is a bug a user
  hits on their first day.
- **W3 before anything in W6.** An inbox over the current pending set is a lie.
- **W4 Phase 0 before blast radius**, which needs `repo_root` and `worktree_root`.
- **W6's inbox before W6's fleet gaps**, so "waiting" has one derivation.
- **W5's append-only test before W5's chain.**
- **W7 last** — it exposes W4 and W5 and introduces a fifth actor.
- **W8 starts now** but only with measurement; every later step is sized by it.

## 4. What every item owes before it is done

From `CLAUDE.md` and the machine-checked doc tests, per change type:

| Change | Obligations |
| --- | --- |
| New SQLite table | DDL in `migrate()`'s batch with a comment saying why a table; a retention rule or an argued exemption; the `sqlite_master` snapshot tests are relative, so they will not veto |
| New column | `ADDED` in `store.rs:344` as string literals |
| New event | `EventPayload` variant + `kind()` arm at eight-space indent; `ARCHITECTURE.md:31` count; `is_notable`/`announces_state` decided; `docs.cratemap.test.ts:429` |
| New IPC command | `generate_handler!` (`lib.rs:992`) **and** invoked as a string literal from `ui/src`, or listed in `UNWIRED` with a reason (`ipc.registered.test.ts`) |
| New surface | `SURFACES` + `Surface` union + `keymap.ts:248` binding + `ACTION_STATUS:418` + three literal lists + `columns.test.ts:1317` + `CLAUDE.md:213` + `README.md:176` |
| New capability | field on `Capabilities` **and** `entries()` in the same edit; every adapter answers with a non-blank reason/note |
| New outbound call | `OUTBOUND` in `nothing_leaves_this_machine.rs:494` keyed on file and construct, **and** `SECURITY.md` in lockstep |
| Any absent capability | a reason. `CapabilityLevel::unsupported("")` compiles; `capability_surface.rs:688` is what fails it |
| Any of it | a test named as a claim about behaviour, or a written statement that it was not verified |
