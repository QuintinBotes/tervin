# Spec 39 — Handoff, the Plan surface, and words that assume the reader wrote the code

Owner findings #6, #9b, #13, #14, #15 and #16, 2026-08-22.

## Slices

### 39.1 — A handoff is a plan, not a transcript
Pressing *Hand off* drops a wall of text into the composer beginning "You are picking up
work in progress…". The notice first says "2 file(s), 12 command(s), 0 problem(s)" — which
reads as though a summary was made — and then hands over machine-shaped text in a
human-shaped box. The owner expected a plan, in the Plan tab.

Decide deliberately: does a handoff render into the Plan surface as something readable the
user can edit and approve before it becomes a prompt, or does it stay a composer prefill
written as prose a person can skim? Today it is neither. Whichever is chosen, the honesty
line holds — nothing is sent until the user sends it. *Exit:* a handoff produces something
a person can read without decoding it, and a test asserts nothing is transmitted before Send.

### 39.2 — An empty Plan surface looks empty
One narrow paragraph at the top-left of an otherwise blank full-screen surface, laid out in
a column the width of a plan, as though it *were* one. The text itself is good and honest —
it says exactly why no plan is shown. It is the layout that is wrong. (Screenshot 24 also
shows the inspector overlapping it with a stuck "Close the inspector" tooltip; fix that
too.) *Exit:* the empty state reads as an empty state; the tooltip does not persist.

### 39.3 — "Fill the pane" says what it does
An internal invariant — *a picker fills the pane and does not run* — became a user-facing
label. The rule is right and stays; the wording assumes the reader knows it. Say what
happens: the text is typed into the pane and not run. The same sentence appears in the
explorer's footer. *Exit:* no user-facing control says "fill the pane"; the safety property
is still stated where it matters.

### 39.4 — Tasks says what it is, and who brought it
"Where the hell does the tasks feed from? It seems to be prepopulated with some random
shit." It is not random: it lists `.tervin/workflows/*.yaml` that arrived **with the
repository the owner opened**, every row marked "Never run from Tervin", none runnable until
consented. The content is right and the trust boundary is handled — but the surface leads
with the *list* and buries the *consent*, so it reads as "Tervin found these for you"
rather than "this repository brought these, and none of them can run".

Also: the surface is called Tasks and holds three different things — runnable sequences,
triggers, and background work (which appears in the Agents Deck instead). Decide what the
word means and say it in one line at the top. *Exit:* a reader who has never seen `.tervin/`
can say where the rows came from and whether anything can run.

### 39.5 — Auto-enabling a discovered profile, weighed against the honesty rule
The Agent profiles panel offers "Auto enable newly discovered agent profiles". **Read the
panel first** — the sentence may already be a control, in which case the finding is that it
does not work or is not obvious.

Then weigh it: discovery finding a profile is not evidence it works, and auto-enabling
presents an agent as available on the strength of a directory existing — the exact pattern
the honesty rule forbids for capabilities. The defensible middle is auto-*discover* and
list, auto-*enable* only what has been probed successfully. *Exit:* the setting does what it
says, and what it says does not overclaim.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
