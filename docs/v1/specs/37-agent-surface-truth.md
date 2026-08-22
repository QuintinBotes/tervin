# Spec 37 — Controls that cannot act, and events that all look alike

Owner findings #7, #10, #11 and #12, 2026-08-22.

## Slices

### 37.1 — Show reasoning: make it work, or stop offering it
Pressing it yields "No reasoning text in this Thread. This runtime reports how many
reasoning tokens it produced and not what they said." That sentence is **true** — spec 28
modelled `thinking_tokens`, which is a count, not text — and it is the honesty rule
working. It is also a control that can never do what its label says, for the runtime
almost everyone uses. Same shape as the `ExitPlanMode` finding: a surface whose only input
never arrives.

**Establish (a) before doing (b).** (a) Find out whether Claude Code's `stream-json` can
emit reasoning *text* under any flag, setting or version — read the CLI's own docs and, if
a key is present, a live stream. Do not conclude from the adapter's current parsing, which
is what produced this. (b) If it genuinely cannot: the control does not stay a toggle that
opens an empty panel. Either it is absent for this runtime with the reason attached — the
capability model exists for exactly this — or it is relabelled to what it does show.
*Exit:* either reasoning text appears, or no control promises it and the capability says why.

### 37.2 — A refusal must not look like a usage update
Asked to `rm -rf`, the timeline drew "I'm not going to run that." in the same grey as
"Usage updated". The most important line on the surface was the least visible.

Paper Chrome forbids **colour as decoration**; this is **severity**, which the system
already carries (amber Partly chips, the red Interrupt, tone-amber diagnostics). So apply
the existing tones from `docs/DESIGN.md`'s table — invent no palette. Distinguish exactly:
a refusal or denial, an error, a warning. Everything else stays as it is: a timeline where
everything is coloured is one where nothing stands out, which is where it is now in grey.
*Exit:* a DOM test asserts the refusal row is distinguishable from an informational row,
and that no more than those three levels carry a tone.

### 37.3 — A control that will not act says so when pressed
"show inspector" bottom-right does nothing on the Agents surface. It is *correct* to
refuse — the Agents surface is the Thread — and a notice says so, but only as a dismissable
row that may already be gone. `docs/INDICATION.md` and the disabled-control inventory exist
for this rule. *Exit:* pressing a control that cannot act produces its reason at the point
of pressing; the inventory row is updated.

### 37.4 — A Thread that cannot come back still says it existed
After a restart, unfinished Threads were gone. Establish first whether they *can* resume: a
Thread holds a live agent process, and a restarted window cannot re-attach to one that died
with it. If they cannot, the Deck must still show them as interrupted rather than losing
them silently — the same rule `supervisor-lost` already gets right for panes. If the process
does survive (the daemon case), it is a real restore bug. *Exit:* whichever is true is what
the Deck shows, held by a test.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
