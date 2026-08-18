# Spec 28 — The Thread panel tells the truth: plans, handoff, reasoning

Three defects found by the owner actually using the app on 2026-08-18, all one family:
the Thread UI promises something the event stream never delivers, or delivers something
the UI then loses. Root causes are already established with evidence — read the task
descriptions in this spec rather than re-deriving them. **The app store at
`~/Library/Application Support/tervin/workspace.sqlite3` holds the owner's real
sessions, including thread `thr_567bc0b55d274da990b473d891100b0b` — read it for
evidence, never write to it.**

## Slices

### 28.1 — A plan written in plan mode reaches the Plan surface

`normalize.rs:743` emits `plan.proposed` only from an `ExitPlanMode` tool_use, and
non-interactive Claude Code never offers that tool — the owner's agent said so in its own
timeline, then wrote its plan to `~/.claude/plans/plan-a-bunch-of-sorted-starfish.md`
with ordinary Edits. `SELECT COUNT(*) FROM events WHERE kind LIKE 'plan%'` over the
owner's store is **zero across all history**. The Plan surface is empty by construction
and the "Plan" capability chip claims what cannot occur — fake parity, forbidden here.

Recognise the plan-file path: a Write/Edit whose resolved target is under the session's
plans directory is a plan being proposed. Emit `plan.proposed` carrying the file's
content **as the agent's own markdown** — do not parse it into steps the agent never
stated; the Plan surface presents it as text. If recognition cannot be made reliable,
the honest fallback is the capability saying why it is absent for this runtime, and the
Plan surface saying the same where it would have drawn.

*Exit:* a test drives the normalizer with a real non-interactive Claude Code stream shape
(tool_use Edit against a plans-dir path, as recorded in the owner's store — not a fixture
invented for the fix) and asserts a `plan.proposed` lands. The capability chip agrees
with reality either way.

### 28.2 — A prepared handoff survives looking away

Backend proven working (owner's notice: "Handoff ready (4 file(s), 12 command(s)…").
The loss: ThreadPanel mounts only while `s.surface === "agents"` (App.tsx:823); the
effect at ThreadPanel.tsx:181 copies `pendingHandoff` into component `useState` and
clears the store. Switching surface to look for the result unmounts the panel and
destroys the briefing silently. The owner did exactly that.

The draft must survive unmount: keep the composer draft in the store per Thread (or do
not clear `pendingHandoff` until sent). The notice should also say **where** the
briefing landed.

*Exit:* a DOM test performs the owner's sequence — hand off, switch surface, switch back
— and asserts the briefing is still in the composer, plus the notice names the composer.

### 28.3 — Show reasoning shows the reasoning that is already arriving

The owner's thread recorded 203 `runtime.unclassified` events summarised
"Runtime: thinking_tokens" — the reasoning stream arriving and going to the discard
bucket, so "Show reasoning" has nothing to show while a turn runs. Model the thinking
stream as a reasoning event the panel can render live. While there: `task_started`,
`task_notification`, `task_updated`, `background_tasks_changed` are also arriving
unmodelled (6/4/4/3 in that one thread) — classify them or leave them visibly
unclassified, but do not let another control depend on them silently.

*Exit:* a test feeds the recorded `thinking_tokens` payload shape through the normalizer
and asserts a reasoning event; a DOM test asserts "Show reasoning" during a live turn
renders it rather than nothing.

### 28.4 — The chrome swatches read as what they are

Owner screenshot: under Paper, the Graphite swatch is a solid dark square, the Paper
swatch a black/white diagonal, and the pair reads as broken. `.theme-swatch` owns the
geometry (SettingsPanel.tsx:396, spec 20.9 pins it; design-doc.test.ts reads base.css).
Diagnose what each half is meant to encode before moving anything, then make both
swatches carry the same treatment. *Exit:* both swatches draw well+chrome halves under
both chromes; the design-doc test still passes or is updated with its reasoning.

## Verification

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run
```

Manual: the owner's three repros, in the running app.
