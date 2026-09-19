# Where Tervin stands against its design

Taken 2026-09-19, 18:24–19:10 CEST, against `99199e5` with a dirty tree (24 modified files,
5 untracked) and three agents writing to it. Nothing was built and no test was run, deliberately:
a suite measured mid-flight would report somebody's half-finished work as fact. Every claim about
the product cites a file and a line; every claim about the design cites a line in
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` (the repository's copy) or is marked
as coming from the **live** file, whose line numbers are its own and move under you.

Companion to `2026-09-19-design-screen-inventory.md`, which inventories the design and makes no
claim about the product. This is the comparison it points at.

**What I could not do, stated first.** I could read the live design's source in the browser and
could not bring it into the repository. There **is** a Download route — §1a, Route 1, four clicks
— and a download is an action I need your own approval for, which a subagent has no way to ask for;
pulling the bytes through the browser tool instead was refused by the harness's exfiltration
classifier, correctly, and I did not work around it. So there is **no line-level diff** below.
What there is instead is a structural diff computed inside the page — panel-title set difference,
string-occurrence counts, per-section byte deltas, a content hash — and two renderings put side by
side. That is weaker than a diff and stronger than a description. Where a number below is a count
rather than a quotation, it says so.

**§1a is the part to read if you read one section.** The owner is still editing the design, so
"is the copy in the tree current?" is a recurring question; §1a gives the download route, a
one-call signature with today's values recorded, and the fallback.

---

# 1. The repository's design copy is five edit rounds stale, and two of them landed during this survey

**Answer: no, it is not current, and the gap is large.**

`Tervin.dc.html` in this repository was committed in `8e3f446` on 2026-09-02 at 00:05 and has not
moved since. The live file at
`claude.ai/design/p/4aa42ccf-fb56-4533-b046-ca8f05b483e0` carries **five** completed edits to it
since — three already landed when I opened the project at 18:24, and two more between 18:45 and
19:00 while this note was being written. `Components.dc.html` has moved twice.

Measured, with the platform's injected `<head>` preamble (20,758 bytes, identical in every served
file) subtracted from both sides. §1a records the exact signature and how to recompute it:

| | repo copy | live, 18:24 | live, 19:05 | delta |
|---|---|---|---|---|
| `Tervin.dc.html` content bytes | 127,310 | 163,591 | **168,307** | **+32%** |
| `Tervin.dc.html` content lines | 1,093 | 1,501 | **1,567** | **+474** |
| `Tervin.dc.html` panel titles | 54 | 60 | **60** | **+6, none removed** |
| `Components.dc.html` content bytes | 52,324 | 53,412 | **53,881** | +1,557 |
| `Tervin-print.dc.html` | **absent** | 892 | 893 | see below |

**`Components.dc.html` did not change as a specification, as of the copy I read at 18:24.** Its
fifteen `<h2>` component sections were byte-identical to the repository's except the last
(`DiffView row, Kebab, Empty state`, +577 bytes), and the set of component names was unchanged — I
diffed all fifty-two of its heading strings and both the added and removed sets were empty. What it
gained is a **2x inspection mode** ("Viewing at 2x" / "Every state at twice size, for checking
hairlines and 10.5px labels"), absent from the repo copy. The project history's *"Edited
Components.dc.html"* is that. **Caveat: it changed again at about 18:57** (53,412 → 53,881 bytes)
and I did not re-run the heading diff after that, so treat "no component changed" as true to 18:24
and unverified after it.

**`Tervin-print.dc.html` is a stub, not a third design.** 21,313 bytes total, of which 20,758 are
the injected preamble; 892 bytes of content in 32 lines. Do not chase it.

## What the five rounds actually did

The design agent wrote its own account of each round, and I verified each claim against the live
source by string count. The rounds, oldest first. Rounds 1–3 are reconstructed from the project transcript and verified by
string count against the source I read at 18:24; 4 and 5 are transcript plus a title-set diff:

**Round 1 — Threads and Roles views got data.** The graph dock's non-Trace views became real:
per-node runtime tag, role, elapsed, and a rate line beneath (`1,716 tok/s` while tokens are
reported, accrued cost when idle, `no tokens reported` in muted grey for Codex and LM Studio,
which report none). A near-zero rate draws an amber dashed stall halo. A view note under the
toolbar changes per view.

**Round 2 — "make the full app clickable" plus a web-research pass, and this is the big one.**
Six panels that do not exist in the repo copy were added. I obtained the full set by diffing the
`title: "…"` literal sets of both files: **six added, none removed.**

| new panel | surface | what it draws (quoted from the live file) |
|---|---|---|
| `Checkpoints on run_T1` | runs | rows tagged `cp_4f2c1a0` / `cp_9a71e3b` / `live`, e.g. *"after apply patch classify.rs — 3 insertions, 1 deletion. The last point before the gate refused."* |
| `Replay` | runs | *"Tervin re-runs the recorded events in order. It calls no model and writes no file, so a replay proves what happened, not what would happen now."* |
| `Merge queue` | review | *"Queued behind AUTH-104 because both touch chain.rs. The queue rebases each branch on the one before it and reruns its tests."* |
| `Spend and tool limits` | settings | Cap per run `$5.00`, cap per day `$40.00`, wall clock `45 min`, *"Tools an agent may call without asking — 4 of 11"* |
| `Unattended runs` | settings | nightly schedule, a failing-check trigger, a review-comment trigger (drawn `Off. Needs the GitHub App's review scope, which is not granted`), and a loop guard at *"at most 10 actions per rule per minute"* |
| `Context` | settings | `AGENTS.md`, `.tervin/skills/`, and *"What an agent is told — the spec, AGENTS.md, the skills you promoted, and the files it opened. Nothing from another Task's Thread."* |

Also in this round: every Block header gained a **checkpoint id chip and a `Rewind here` button**
(*"Set every later Block aside and put the composer back here. The worktree is not touched."*), and
a **shared selection** — clicking a Thread on a graph node, an Agents row, an Overview row or a
Board card selects it everywhere and fires a toast with a `Graph` action. String counts confirm:
`Rewind here` 0→1, `cp_` 0→5, `checkpoint` 0→1, `AGENTS.md` 0→2, `skills` 0→4, `Merge queue` 0→1,
`Loop guard` 0→1, `Checkpoints` 0→1.

**Round 3 — the graph was rebuilt because the owner said it was incomprehensible.** Every trace
node now names its Thread on a third line (`CC Claude Code` / `CDX Codex CLI`). Cluster boxes
changed from `SPEC glow-chrome` to `AUTH-101 glow-chrome`, the same key the Board card shows. The
inspector leads with `Thread: CDX Codex CLI, Tester` and offers *Open Codex CLI*, *Show in Threads
view*, *Full trail*. Alerts collapse to one expandable line (`2 nodes need a look`). The legend
moved out of the canvas into its own bar. The canvas got a `min-height: 300px` floor. The timeline
label changed from **`12m 48s of 12m 48s`** to **`live, 12m 48s so far`**, showing a position
against total only once you scrub.

**Round 4 — the Trace view became derived rather than a fixed worked example.** Asked for as *"Ok
fix trace view as well"*, interrupted once, resumed, and landed at about 18:45. +62 lines, no new
panels. Per the design agent's own account: nodes are generated from Thread state, cluster boxes
size to their nodes, two Threads on one Task get a handoff edge *"because they share a column, not
because I drew one"*, the playhead genuinely removes later events when scrubbed, and the flags are
derived — a running Thread whose rate falls near zero becomes `stalled`, a gate with no verdict
becomes the deadline flag, and the alert count follows the data rather than a literal.

**Round 5 — landed ~19:00, during this survey.** Tool nodes regained their exit code
(`cargo test | exit 0, 12.4s`, `pnpm wdio | lost stdout`, `… | timed out`); cluster captions
stopped truncating (`AUTH-101` alone rather than `AUTH-101 Gl…`). The round's own verification
line: *"10 label blocks, zero overlapping pairs, zero clipped, and zero tag-over-shape spill."*
**No panel was added or removed in rounds 4 or 5** — I diffed the title sets across both and the
added and removed sets were empty — so §§3–5 below are unaffected by them.

## What this costs, and it is not small

The graph dock the design now draws is a **different component from the one the repository's copy
draws and the one the product built**. Product: `ui/src/surfaces/terminal/Dock.tsx`, two views
offered at `useFleet.ts:240-241` (`Threads`, `Roles`), plus `Auto-follow` and `Reset view`. Repo
design copy: `Tervin.dc.html:739`, `V.graphViews = ["Threads", "Roles"]`. Live design: three views
(`Trace`, `Threads`, `Roles`, each with a tooltip), a per-view note, a `Flagged only` /
`Waiting only` filter, a collapsible alert row, and a legend bar. **The product matched the
artboard it was given and the artboard moved.**

More consequentially: `.superpowers/sdd/2026-09-19-design-fidelity/` contains 25 files, three
change lists covering 32 differences, rulings R1–R10, and fourteen task reports — **every one of
them decided against the 2026-09-02 file.** The directory already records that reading that file
in its *empty* state was enough to produce two rulings that had to be overturned the same day
(`rulings.md:204-253`). Reading a five-rounds-stale file is the same error one level up. Nothing
in R1–R10 is refuted by what I found — none of the five rounds touched the Block card's geometry,
the pill's height, the pane head, the role rule or the glow census — but **R8 is now
under-specified**: it rules on what the graph may plot, and the graph it ruled on has since grown
two views, a filter, a derived flag set and a stall halo.

**Recommendation, and it is finding #1 below: pull the live file into the repository before any
further 2e work.** The 2e round's whole premise is fidelity to an artboard, and the artboard in
the tree is not the artboard. §1a is how, and how to keep answering the question — the owner has
said they are still editing, so this needs a procedure and not a one-off.

---

# 1a. How to answer "has it changed?" next time

The owner has said they are *"actively updating the designs as well"*, so this is not a one-off
question. Three routes, best first. **The first one works and yields the bytes.**

## Route 1 — Download. This is the answer; use it.

The project's file browser has a per-file **Download**. It is reached in four clicks:

1. Open `https://claude.ai/design/p/4aa42ccf-fb56-4533-b046-ca8f05b483e0?via=share`.
2. Click the file name in the top bar (it reads **`Tervin` / 3 pages`**) to open the Pages menu.
3. Click **All project files →** at the bottom of that menu.
4. **Right-click `Tervin.dc.html`** in the PAGES group. The context menu has exactly two items:
   **Download** and **Delete**. (Be careful: they are adjacent.)

Then the check is exact:

```sh
# after downloading to ~/Downloads
cd ~/Projects/tervin/docs/superpowers/specs/assets/claude-design
diff -u Tervin.dc.html ~/Downloads/Tervin.dc.html | head -200
```

**I did not click Download.** Downloading a file is an action I need the user's own approval for,
and I am a subagent with no route to ask; the coordinator's instruction is not that approval. The
route is verified to exist — I opened the menu and read it — and the click is one you or a session
with you present has to make.

Two things to know before you diff. The **served** copy of a file carries a ~20,758-byte injected
`<head>` preamble (`<style data-omelette-injected>` plus a theme script) that the repository's copy
does not; if the downloaded file has it, strip everything before `<x-dc` on both sides first. And
the project holds **more files than the repository does** — see the end of this section.

## Route 2 — A signature, in one browser call, no download

If you only want to know *whether* it moved, this is one `javascript_tool` call in a tab open on
the project. It returns about 150 characters, which is small enough not to trip the harness's
content filter (a bulk slice of the file's source does trip it — inline CSS reads as query-string
data, so `window.__T.slice(0, 30000)` comes back `[BLOCKED]`).

```js
const pid = "4aa42ccf-fb56-4533-b046-ca8f05b483e0";
const g = async p => {
  const r = await fetch("https://claude.ai/design/anthropic.omelette.api.v1alpha.OmeletteService/GetFile",
    { method: "POST", headers: { "content-type": "application/json" },
      credentials: "include", body: JSON.stringify({ projectId: pid, path: p }) });
  if (!r.ok) return null;
  return new TextDecoder().decode(Uint8Array.from(atob((await r.json()).content), c => c.charCodeAt(0)));
};
const h = s => { let x = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    x ^= s.charCodeAt(i) & 255; x = Math.imul(x, 16777619) >>> 0;
    x ^= (s.charCodeAt(i) >> 8) & 255; x = Math.imul(x, 16777619) >>> 0;
  } return x >>> 0; };
const sig = async p => { const s = await g(p); if (!s) return p + ": absent";
  const c = s.slice(s.indexOf("<x-dc"));
  const t = [...new Set((c.match(/title: "[^"]*"/g) || []).map(x => x.slice(8, -1)))].sort();
  return `${p} bytes=${c.length} lines=${c.split("\n").length} titles=${t.length} titleHash=${h(t.join("|"))} bodyHash=${h(c)}`; };
(await Promise.all(["Tervin.dc.html", "Components.dc.html", "Tervin-print.dc.html"].map(sig))).join("\n")
```

The same signature over the repository's copy, so the two are comparable:

```sh
cd ~/Projects/tervin/docs/superpowers/specs/assets/claude-design && python3 - <<'PY'
import re
def h(s):
    x = 2166136261
    for ch in s:
        o = ord(ch)
        x ^= o & 255;        x = (x * 16777619) & 0xffffffff
        x ^= (o >> 8) & 255; x = (x * 16777619) & 0xffffffff
    return x
for p in ("Tervin.dc.html", "Components.dc.html"):
    s = open(p, encoding="utf-8").read()
    c = s[s.index("<x-dc"):]
    t = sorted(set(re.findall(r'title: "([^"]*)"', c)))
    print(f'{p} bytes={len(c)} lines={c.count(chr(10))+1} titles={len(t)} '
          f'titleHash={h("|".join(t))} bodyHash={h(c)}')
PY
```

**Recorded values, 2026-09-19 19:05 CEST.** `bodyHash` answers "did anything at all move";
`titleHash` and `titles` answer "did a panel appear or disappear", which is the change that costs
real work.

| file | side | bytes | lines | titles | titleHash | bodyHash |
|---|---|---|---|---|---|---|
| `Tervin.dc.html` | **repo** | 127,310 | 1,093 | 54 | 2159068951 | 4010167819 |
| `Tervin.dc.html` | live | 168,307 | 1,567 | 60 | 121419478 | 4113865522 |
| `Components.dc.html` | **repo** | 52,324 | 441 | 0 | — | 71511509 |
| `Components.dc.html` | live | 53,881 | 466 | 0 | — | 3089777692 |
| `Tervin-print.dc.html` | repo | *absent* | | | | |
| `Tervin-print.dc.html` | live | 893 | 21 | 0 | — | 1329843298 |

`titles=0` for `Components.dc.html` is correct, not a broken scan — the component sheet has no
`panels` map. For that file, use `bodyHash` and the `<h2>` heading set instead.

## Route 3 — the eyeball fallback, if neither of the above is available

Two windows at 1535×784. Local copy served at `http://127.0.0.1:8731/Tervin.dc.html`; live at the
project URL. **⌘1 = Overview (the panel-surface artboard), ⌘2 = Board, ⌘3 = Terminal.** On the
live side you must click once inside the canvas before the chord reaches the artboard. Compare, in
this order, because this is where the last five rounds landed: (1) the graph dock's view switcher —
two buttons or three; (2) the timeline's label, `12m 48s of 12m 48s` versus `live, 12m 48s so far`;
(3) the Block header, for a checkpoint chip and a `Rewind here`; (4) the Board's stat strip, 4+1
versus 3+2; (5) ⌘1, scrolled to the bottom, for panels that were not there.

## The cheapest signal of all, and it is free

The Pages menu (step 2 above) prints an **"Edited N ago"** under every file. At 19:05 today it read
*Tervin — Edited 25m ago*, *Tervin-print — Edited 8 days ago*, *Components — Edited over a week
ago*; the All-files view is finer, and read *Tervin.dc.html just now*, *Components.dc.html 8m ago*,
*Tervin-print.dc.html 6 days ago*. Glancing at that is a second's work and tells you whether to run
Route 2 at all.

## Two things this turned up that the repository does not know about

**The project has folders the repository has never seen.** `docs/superpowers/specs/assets/
claude-design/` holds four files: `Tervin.dc.html`, `Components.dc.html`, `support.js`,
`tervin-logo.png`. The project holds, additionally:

- a **`Design system files`** folder containing one folder,
  `nocturne-6f08c2bd-58dc-4b44-8b88-04edb0817328` — the design *system* the project composes with,
  and the thing this repository's notes have flagged as a decoy. The composer's style selector in
  the project reads **Nocturne**.
- a **`context`** folder: `gallery.pdf`, `image_3.png`, `image_4.png`, `image_5.png` and
  **`spec-notes.md`**, all "over a week ago". These are inputs the design was written *from* and
  the repository has none of them.
- `assets/` and `uploads/` folders, and a second script, **`doc-page.js`**, beside `support.js`.

**The design moved twice more while this note was being written.** `Components.dc.html` changed at
about 18:57 (53,412 → 53,881 bytes). A **sixth** round of `Tervin.dc.html` landed at about 19:00 —
per the project transcript, tool nodes regained their exit code (`cargo test | exit 0, 12.4s`,
`pnpm wdio | lost stdout`, `… | timed out`) and cluster captions stopped truncating (`AUTH-101`
alone rather than `AUTH-101 Gl…`), with a verification line: *"10 label blocks, zero overlapping
pairs, zero clipped, and zero tag-over-shape spill."* The signature table above is from **after**
that round.

**Land the refresh as its own commit.** Nothing in §§2–7 below was folded in silently: §1 says what
moved, this section says how to prove it, and the parity findings are written against the
2026-09-02 file with the live additions called out as *live only* wherever they appear.

---

# 2. What Tervin can do today

Not what it intends to. Read from the tree, sceptically.

**Twelve surfaces, ten built.** `SURFACES` at `ui/src/App.tsx:327-357`; five carry `tab: true`
(`TAB_SURFACES`, `:366`). Overview and Insights are `UnbuiltSurface`
(`ui/src/components/UnbuiltSurface.tsx:54-57`), each drawing one sentence — *"The Overview surface
is not built in this tree yet"* — with a `path` route to the spec and `because: "phase 5 of the v3
build adds it"`. That is the absence rule working. Terminal is static and a *sibling* of the
`Suspense` boundary; Board is static and inside it; the other eight are `React.lazy`.

**167 IPC commands**, `generate_handler!` at `crates/tervin-app/src/lib.rs:1077-1261`: 145 from
`commands.rs`, 22 from `work.rs`. Every `#[tauri::command]` in both files is registered — nothing
is written-but-unregistered. Every `invoke()` in shipping UI code lives in one file,
`ui/src/lib/api.ts`.

**Five commands are registered and reach no caller**, and they are exactly the list
`ipc.registered.test.ts:139-160` pins: `alias_expand`, `block_set_tags`, **`rules_add`**,
**`rules_remove`**, `threads_list`. Note what the middle two mean. `rules_list`, `rules_pending`,
`rules_evaluate` and `rules_resolve` are wired; `rules_add` and `rules_remove` are not.
**Tervin Rules is read-only from the window.**

**Fourteen adapters over four families** (`crates/agent-runtime/src/registry.rs:133-160`): Claude
Code, Codex, three ACP ids plus a custom command, and nine local endpoints. Four more programs —
`gemini`, `aider`, `opencode`, `cursor-agent` — are discovered and run as a managed pane with
`Capabilities::generic_terminal()` and no adapter (`registry.rs:88-120`). ACP is the only family
with `native_permission_bridge: Supported`; Claude Code's is `Partial` and upgrades on evidence
(`claude/mod.rs:902-916`); Codex's is `Unsupported` — *"`codex exec` is non-interactive: it has no
approval request to answer, so Tervin Rules cannot gate it."* That sentence is load-bearing for
§5 below. `every_capability_a_runtime_declares_absent_says_why`
(`crates/tervin-app/tests/capability_surface.rs:689`) walks every field of every set and fails on
a blank reason; it does not check `Unknown`, and it asserts no reason is *true*.

**Eleven crates, one stub in the whole workspace**, and it is a string literal in a test fixture
(`crates/tervin-app/src/commands.rs:12727`). `tervin-work/src/lib.rs:31-40` denies `clippy::todo`
and `clippy::unimplemented` outside tests, so a stub cannot compile. The real stubs are
**implemented code with no caller**, which is what §3 leads with.

**Phase state** (`docs/superpowers/TODO.md`): 1, 2a–2d done. **2e (design fidelity) and 3 (work
model) in flight**, 3 open items each. Phase 4 has had three items cherry-picked out of order and
is otherwise open. Phase 5 has two of seven. **Phases 6, 7 and 8 are untouched** — which is
exactly where the design's Review tabs, the coordinator, Knowledge, Team and Integrations live.

---

# 3. The ten findings that matter

Ranked. Everything else is in §4.

### 1. The design in the tree is not the design. *(§1)*

Five rounds, +32% of content, six new panels, a rebuilt graph dock, and a sixth round running.
The fidelity pass is measuring against a file that no longer exists. **Cost: a day to re-baseline,
against an unbounded amount of work done to the wrong target.**

### 2. Roles: a complete model, a complete store, a complete set of UI affordances, and no way to create one.

`crates/tervin-work/src/store.rs` implements `save_role` (`:2142`), `role` (`:2197`),
`tasks_using_role` (`:2247`), `delete_role` (`:2268`). **All four have zero callers in
`tervin-app`.** There is no `role_*` command in `generate_handler!` and no `invoke` for one in
`ui/src`. `roles` (`:2224`) has exactly one caller, read-only, to populate `LaunchPreview.roles`
(`work.rs:3226`) — which is therefore always empty, and `task.role_id` is therefore always null.

Downstream, everything role-shaped in the product is plumbed to a value that cannot be non-null:
`ui/src/surfaces/terminal/useFleet.ts:223` hardcodes `role: "custom"` for every graph node, with a
comment saying why; `ui/src/surfaces/agents/useAgents.ts:533` pins `ROLE_UNTIL_PHASE_3` and draws
the *profile* name in the role's place; `crates/tervin-app/src/work.rs:801` writes *"Role
attribution is absent from Run records"* into the exported trace. The design labels a Block
`TESTER` (`Tervin.dc.html`, terminal artboard), colours every Agents row by `ROLES[t.role]`, folds
the graph's Roles view by role, and labels every Runs row with one.

**None of that can appear in the product.** `TODO.md:171` names it — phase 3's spec-8.5 IPC is
"in progress" with roles the remaining gap. This is the largest reachable-but-unusable area in the
tree and it is exactly the class of gap the brief warned about. **Cost: one `role_list`/`role_save`
/`role_delete` command trio and a Settings section. Small. It unblocks six drawn things.**

### 3. Tervin Rules cannot be edited from the window.

`rules_add` and `rules_remove` are registered and unwired (`ipc.registered.test.ts:139-160`). The
product's thesis is risk classification and permission gating; the rule set behind it is
read-only from the UI. The design draws a Policy panel for it (`Tervin.dc.html:996-997`) — and
draws it wrong, naming a `.tervin/policy.yaml` that does not exist anywhere in the tree (`grep -rn
"policy.yaml" crates ui/src` returns nothing; the real store is `PolicyRule[]` via `rulesList()`,
`ui/src/surfaces/settings/rules.tsx:94`). **Cost: an afternoon for the wiring; the design's panel
needs rewriting either way.**

### 4. The new design's checkpoints and rewind land on the one thing the architecture cannot bend, and the design contradicts itself about what they restore.

`Rewind here` says *"Set every later Block aside and put the composer back here. The worktree is
not touched."* The Checkpoints panel beside it says *"74 passed. Worktree clean at this point"*
and *"3 insertions, 1 deletion."* Both cannot be true. If the worktree is untouched, a checkpoint's
file state is decoration and the panel's rows are a claim about a state nothing can return to; if
it is touched, the button's sentence is false.

Nothing in the tree records a checkpoint. There is a foothold — `ReplayBoundary` and `ptyAttach`'s
replay (`ui/src/lib/api.ts:1205`, `:1242`) — and the load-bearing invariant *"replayed bytes never
reach a `BlockBuilder`"* is precisely the constraint a Block-keyed rewind has to respect.

This is also the one place where §6's research says Tervin has a real opening: Claude Code's
`/rewind` checkpoints **explicitly do not cover anything a bash command touched**
(code.claude.com/docs/en/checkpointing, limitation confirmed 2026), and Tervin is a terminal that
already records every command as a Block. **Cost: this is a phase of its own, not an item. Do not
start it until the design answers what a checkpoint restores.**

### 5. The Board's stat strip can never be drawn as designed, and that is the honesty rule working.

The design draws five chips: `2 Agents active`, `4 Specs approved`, `2 Blocked`, `$18.40 Cost this
week, where reported`, `3.4h Average cycle time`. The product draws **three** and names the other
two as absences: `ui/src/surfaces/board/useBoard.ts:266` and `:272`, asserted by
`useboard.test.ts:229-230`. The file's own header (`:17`) says why — nothing joins a Task to a
cost and nothing reads transitions.

The second half is *nearly* fixable: `Store::transitions` exists (`store.rs:2106`) and has zero
callers, so average cycle time is one query and one command away. Cost is not: every writer of
`SealedRun.cost_json` passes `None` (`crates/tervin-app/src/ledger.rs:239,298`, `work.rs:3431`,
`mcp_server.rs:303,499`), and `work.rs:809-810` writes *"No cost was recorded on this Run; pricing
belongs to phase 4"* into the trace export.

**Classification: one is not-built-and-stated (correct), one is a conflict the design has to
absorb.** The design's strip should hedge cycle time the way it already hedges cost, or lose it.

### 6. Three of the new design's settings panels are conflicts, not drift.

**Spend and tool limits.** A cap per run of `$5.00` and per day of `$40.00`, over a figure the same
panel admits is incomplete: *"Counted only over runtimes that report cost. Codex and LM Studio
report none, so their spend is not in this figure."* ACP reports none either
(`crates/agent-runtime/src/acp/mod.rs`, `cost_reporting: Unsupported` — *"ACP does not carry token
or cost accounting"*). **A cap that cannot see the spend cannot cap it.** Under the honesty rule
this is either drawn as observed-and-advisory or not drawn. The same panel's *"Tools an agent may
call without asking — 4 of 11"* has an `11` with no source, and is unenforceable on Codex, whose
permission bridge is `Unsupported` by its own reason string.

**Unattended runs** is better and shows the design can do this right: the review-comment trigger is
drawn `Off. Needs the GitHub App's review scope, which is not granted.` That is the pattern the
spend panel should copy.

**Integrations** (`Tervin.dc.html:998-1002`) draws **"GitHub App — Connected — Installed on
QuintinBotes/tervin"**. That is capability-upgrade-on-configuration, which CLAUDE.md's honesty rule
forbids by name. Of its four rows, only MCP connectors is sourceable (`McpConfigFile` /
`McpAdoption`, `api.ts:784-810`).

### 7. Insights: four charted panels, and only one of them has an honest denominator today.

The product's Insights is `UnbuiltSurface` (phase 5) and says so. The design's four panels, graded
against data that actually exists:

- **Verdict outcomes** — sourceable now. `verdicts` table (`store.rs:911-919`), `Verdict` is
  exactly the design's three words (`api.ts:4568`), `Store::verdicts` (`:2539`) already reads them.
  Needs one project-wide query and one command. **The only one of the four whose percentages are
  honest without a stated denominator, because the three outcomes are exhaustive. Build it first.**
- **Approval wait by deadline kind** — sourceable now. `gate_requests` (`store.rs:926-940`) holds
  `deadline_kind`, `requested_at`, `answered_at`, and that column's own comment is the design's
  argument. Two corrections: `DeadlineKind` has **three** members (`model.rs:418`) and the design
  draws two; and the population is board gates only, because the rules engine's command approvals
  live in a map lost on restart (`store.rs:924-926`, ruling R12).
- **Tokens per day** — the figure is the best-measured of the four (`CostSnapshot`'s four disjoint
  counts, `crates/tervin-core/src/events.rs:217-229`; `ui/src/shell/TokenSparkline.tsx` already
  draws a live series) and the *aggregation* does not exist. The design draws it empty with a
  correct sentence, which is the only one of the four that follows the absence rule.
- **Cost per day** — partly. The money exists on persisted `cost.updated` events
  (`crates/block-engine/src/store.rs:352`), but a snapshot is a cumulative per-Thread total, not a
  delta, and coverage is genuinely partial. A day whose only runtime was local must have **no bar,
  not a `$0.00` bar** — `useAgents.ts:147` already states that rule.

Three of the four draw a percentage bar whose denominator is named nowhere, which is on CLAUDE.md's
instant-reject list verbatim.

### 8. The graph dock is built on client-side event replay, and phase 5's graph IPC does not exist.

`grep -rn "fleet_graph|fleet_events_since|insights_series"` over the whole tree returns **zero
hits**. The dock is real and well-tested (`ui/src/surfaces/terminal/dock.dom.test.tsx` holds
thirteen claims, including that the absence of edges is a sentence and not blank space) but it
derives from stored Thread events in the window. The live design's Trace view now derives its
nodes from Thread state, sizes clusters to their contents, and derives its flags — which is a
larger surface than `useFleet.ts` currently computes, and it needs roles (finding 2) to draw the
Roles view as anything but one bucket.

### 9. Three files in the tree disagree about how many surfaces are unbuilt.

`ui/src/components/UnbuiltSurface.tsx:4` says *"three of them are built by later phases"* and
`:47` says *"The three, in `SURFACES` order"* — and the `UNBUILT` table at `:54-57` holds **two**.
`docs/superpowers/TODO.md:8` and `:77` say **four**. `ui/src/App.tsx:320` says **two** and is
correct. This is a defect in the file whose entire job is to prevent this class of defect, and
`empty.dom.test.tsx` asserts set equality on the table and not on the prose above it. **Cost:
five minutes.**

### 10. The per-line timestamp gutter is on the opposite side from the design, deliberately — and it is the only knowing departure in the build.

`ui/src/design/base.css:4092` writes `right: 0`; the design draws `10:42:11` down the *left* of
every Block body. This is **already argued and recorded**:
`.superpowers/sdd/2026-09-19-design-fidelity/task-gutter-report.md:73-127` — *"By not being on the
left. This is the one place the build departs from the design and it was…"* — from a live
measurement (the pane's left padding is 8px, three of which the accent bar already has). I raise
it not as a new finding but because it is the one place the product knowingly diverges and the
owner should ratify or overturn it explicitly. Note that R6, which originally refused the gutter
entirely, was overturned on 2026-09-19 (`rulings.md:212-234`) and the honest form shipped: the
stamp is the time *this window received the bytes*, and replayed scrollback draws none.

---

# 4. Surface by surface

Terminal and Board are covered exhaustively by the three change lists in
`.superpowers/sdd/2026-09-19-design-fidelity/` (32 differences, 14 drift / 5 not built / 4 conflict
on the Threads column alone) and are **not re-litigated here**. What follows is the nine surfaces
that record does not cover, at most the worst few each.

| surface | class | finding | product | design |
|---|---|---|---|---|
| **Overview** | not built, stated | phase 5; one sentence + spec route | `UnbuiltSurface.tsx:55, 88-93` | — |
| Overview | conflict | "Knowledge" is four rows, three of which measure nothing — `knowledge_chunks`/`knowledge_vectors` are two of the six phase-8 tables `TODO.md:170` deliberately did not build. Only "Files indexed" is sourceable (`api.ts:3991`) | — | `:862-867` |
| Overview | conflict | "Recent verdicts" attributes a role and a test count to a verdict; the `verdicts` table holds neither | `store.rs:911-919` | `:857-861` |
| **Agents** | conflict | the inbox row offers Approve/Refuse with no deadline; on a fails-open request neither can be honest. The product refuses to draw it that way — `ApprovalRequest.holds_until` drives `approval-inbox-too-late` | `api.ts:467-486`; `AgentsSurface.tsx:124,169` | `:875-877` |
| Agents | drift | the design's row carries two facts; the product's carries six (gate, deadline, reach, reach-unknown, observed) and has no room in the design's geometry | `AgentsSurface.tsx:111-164` | `:875-877` |
| Agents | drift | a background deck (`deck-group-background`, state/progress/elapsed) the design does not draw at all | `AgentsSurface.tsx:418-464` | — |
| **Specs** | conflict | "Traceability" draws a four-hop chain `R1 → C1 → Task → test`; the product measures **one** hop. `TODO.md:174`: *"Traceability is what a criterion's `(test: name)` parenthetical carries and no further"* | `api.ts:4406` | `:896-900` |
| Specs | drift | the design's Resolve button toasts *"Question resolved, spec is now approved"*. The product requires a written resolution and approval is a separate act against a digest of the bytes on disk | `SpecFiles.tsx:495-512`; `useSpecs.ts:361,383` | `:887-888` |
| Specs | drift | the design's plan gate has a fixed destination; the product's is conditional on whether the Spec is approved | `SpecFiles.tsx:469-474` | `:889-895` |
| **Runs** | conflict | "Trace of run_T1" interleaves read/ran/refused/observed as one causal timeline. `RunTrace.tsx:51` says the opposite in so many words: *"not a causal timeline of this Run"*, and `work.rs:801` adds that no parent relationships are recorded | `RunTrace.tsx:51` | `:904-912` |
| Runs | conflict | every Runs row is labelled with a role; `SealedRun` carries an `actor`, not a role | `api.ts:1535-1568` | `:903` |
| Runs | drift | the product's Runs is a six-column table with a Gate column, two filters and an Older page; the design draws none of them | `RunsSurface.tsx:19-69` | `:902` |
| Runs | **not built** | `Checkpoints on run_T1` and `Replay` — brand new, no phase owns them, nothing in the tree. See finding 4 | — | live only |
| **Insights** | not built, stated | phase 5; see finding 7 for all four panels | `UnbuiltSurface.tsx:56` | `:913-925` |
| **Review** | conflict | the Verdict sub-line claims *"tests observed: 23 passed, 1 failed"*; `GateReview` carries no test summary, and `TestSummary` is a Block's parsed output with no Task join | `api.ts:4571-4589`, `:38` | `:929` |
| Review | drift | the design's three verdict buttons fire unconditionally; the product gates all three with a `disabledReason` and requires a note for Send back and Reject. A bare Reject with no note box becomes a silent disabled control the day it is built | `useVerdict.ts:82-88` | `:930` |
| Review | drift | "Other tabs" is a panel listing seven names; the product makes them real tabs, each stating its own phase-7 absence. **The product is strictly better; delete the panel from the design** | `useChanges.ts:15-24, 322-324` | `:938` |
| Review | **not built** | `Merge queue` — brand new; phase 7 (Review in full) is unstarted, 0 of 8 | — | live only |
| **Ledger** | conflict | the design's `Unattended` tag has no counterpart and the nearest one means the opposite: `LedgerGate::ungated`'s own doc is *"the absence of a question, not a decision to allow"*, drawn as **"not asked"** | `api.ts:1524-1530`; `useLedger.ts:80-85` | `:947` |
| Ledger | drift | the design's chain check has two outcomes; the product has three — `intact` / `broken` / **`unsealable`** | `api.ts:1614+`; `useLedger.ts:265-267` | `:942` |
| Ledger | drift | the design puts the seal hash on every row; the product's table has no seal column, though `SealedRun.hash` is right there | `useLedger.ts:294`; `api.ts:1566` | `:944-947` |
| **History** | **not built, and SILENT** | the design's fourth row is a Commit (`c07af13 fix chain order`). History reads Blocks and Prompts only. **This is the one surface of the nine where a drawn thing has no sentence naming its absence** | `useHistory.ts:310-313` | `:955` |
| History | drift | the design draws one interleaved list; the product draws two behind a segmented switch, so a Block and a Prompt cannot be on screen together | `HistorySurface.tsx:25` | `:951` |
| **Debug** | drift | "Diagnostics" means two different things. The design's is a health panel (Daemon / Renderer / PTY host / docker); the product's dock is a **compiler**-diagnostics table built from `ParsedDiagnostic` | `DebugSurface.tsx:78-145`; `api.ts:113` | `:959` |
| Debug | conflict | *"Renderer: WebGL, 60fps, 0 dropped"* and *"PTY host: 3 panes, 0 orphaned"*. There is no frame counter and no orphan count anywhere in the tree; the renderer name and pane count are real | — | `:961-962` |
| **Settings** | drift | the design stacks seven panels on one page; the product uses a nine-row nav rail, and argues it — half these sections ask the host a question on mount | `SettingsSurface.tsx:12-33, 220-266` | `:976-1002` |
| Settings | conflict | the Policy panel names `.tervin/policy.yaml`, which does not exist. See finding 3 | `rules.tsx:94` | `:996-997` |
| Settings | drift | Model providers and Isolation defaults are drawn populated; both are stated phase-4 absences in the product | `useSettings.ts:116, 122` | `:978-989` |
| Settings | drift | Notifications draws a 3×3 events-by-channel matrix; two of three channels do not exist. **The product's form — real controls plus a named absence — is the pattern the whole design should adopt** | `SettingsSurface.tsx:172-189` | `:991-995` |
| Settings | conflict | the Team empty text asserts *"nothing observed"* — a claim about the world from a probe that never ran. The product's says *"not built in this tree yet"*, which is a claim about the tree | `useSettings.ts:131-136` | `:990` |
| Settings | **not built** | `Spend and tool limits`, `Unattended runs`, `Context` — brand new. `Context` has a foothold (`ContextInspector.tsx`, `ContextBundle` at `api.ts:2193`); the other two have nothing | — | live only |

**One systematic edit the design needs.** Of every panel in the `panels` map, only four carry
`empty`/`emptyText`: Overview's *Waiting on you* and *Running now*, Insights' *Tokens per day*, and
Settings' *Team*. Every panel on Specs, Runs, Review, Ledger, History and Debug has none, so a
fresh project draws a titled panel containing a blank rectangle. The product states an absence on
**every one** of those surfaces. Tervin's rule — an absence is a sentence naming the phase, never a
dead control — is being met by the product and not by the design.

---

# 5. What the design itself gets wrong

Two were already recorded: `activeIso` falls back to the literal `"Worktree"` for a Thread that
does not exist (`Tervin.dc.html:638`), and the mention list draws `@claude-code` twice with no
disambiguation (`:618`). **I verified both survive in the live file** (the `Worktree` literal is
still present; the mention list still renders four rows with two `@claude-code`). Both are already
handled correctly in the product: `ui/src/shell/StatusBar.tsx:194-224` requires three things to
hold before it says "Worktree" and draws nothing otherwise, and
`ui/src/surfaces/terminal/useComposer.ts:274` — landed today — says *"Two Threads can slugify to
one handle, and the design does it in its own sample data"*, with
`numbers_the_second_of_two_threads_whose_names_slugify_to_one_handle` asserting the fix.

The three that matter most of what I found:

### A. The Rewind/Checkpoint pair contradicts itself, and there is no third reading.

*"The worktree is not touched"* on the button; *"Worktree clean at this point"* and *"3 insertions,
1 deletion"* on the rows it lists. A checkpoint that records file state and an action that refuses
to restore it are two different features wearing one name. Until the design says which, nothing can
be built. **This is the single most expensive ambiguity in the new material.** (Finding 4.)

### B. The merge queue has no state for the only interesting thing that can happen.

*"The queue rebases each branch on the one before it and reruns its tests."* The string `conflict`
occurs **once** in the entire live file, and it is in the Review surface's blurb. A rebase queue
whose whole premise is that two agents touched the same file draws no conflicted item, no
resolution route, and no way for the queue to stop. It is a flow with a dead end at the point
where it earns its keep.

### C. A spend cap drawn over a figure the same panel says is incomplete.

*"Cap per day, whole workspace — $40.00"* directly above *"Counted only over runtimes that report
cost. Codex and LM Studio report none, so their spend is not in this figure."* The hedge is
honest and it invalidates the control above it. Same panel: *"Tools an agent may call without
asking — 4 of 11"*, where the `11` has no source and four are named. (Finding 6.)

### Also, in the table rather than the lead

- **The Board strip hedges one incomplete figure and not the other.** `$18.40 Cost this week,
  where reported` carries its caveat; `3.4h Average cycle time` carries none, and is the figure
  with *less* support in the product.
- **The design's Team absence reports an observation nothing performed** (*"nothing observed"*).
- **"GitHub App — Connected"** is a capability claimed from configuration.
- **Two figures in Debug that nothing in the tree measures**: `60fps, 0 dropped` and `0 orphaned`.
- **Three of four Insights panels draw a percentage bar with no named denominator.**
- **Every panel on six surfaces has no empty text**, so the design has no drawn answer for a fresh
  project on Specs, Runs, Review, Ledger, History or Debug.
- **The design's own author names one more**, in the project transcript: *"the Trace view is a
  fixed worked example… scrubbing the timeline doesn't rebuild it."* Round 5 addressed it; whether
  it is fully addressed I could not verify, because round 6 was still running.

---

# 6. The field, September 2026

Researched against vendor pages where one existed; secondary sources marked as such. Dates matter
here — this field moves monthly and a 2025 claim is usually stale.

## Where Tervin and its design are both behind

1. **OS-level sandboxing underneath the gate.** The field converged on **two independent axes** —
   what a process *can* touch (kernel-enforced) and when it *stops to ask* (policy). Claude Code
   enforces with macOS Seatbelt and Linux bubblewrap + seccomp, and labels a fallback *"Bash command
   (unsandboxed)"* in the prompt (code.claude.com/docs/en/sandboxing). Codex splits `sandbox_mode`
   from `approval_policy` (developers.openai.com/codex/agent-approvals-security). OpenHands ships
   sandbox-on-demand as a named SDK principle (arXiv 2511.03690, MLSys 2026).
   **And CVE-2026-22708 shows an allowlist making an attack *easier*** — a poisoned environment
   turned auto-approved commands like `git branch` into arbitrary execution
   (labs.cloudsecurityalliance.org, 2026). **By Tervin's own honesty rule, a gate without
   confinement should say "observed" for anything that spawns a child process.**
2. **Checkpoint/rewind** — Claude Code and Cursor ship it; the new design asks for it; the product
   has worktrees, which are coarser. (Finding 4.)
3. **Interactive review of agent diffs** — Warp's docs, updated **2026-09-16**, describe inline
   comments anchored to file+line, batched, sent back in one pass, against **eleven** third-party
   CLI agents as well as its own. Tervin has `git-service` with hunk-level diffs and apply, which
   is the hard half. **The most directly copyable capability on this list.**
4. **Concurrent agents with live per-agent steering** — Warp's agent-management UI, Cursor's Agents
   Window and Cloud Agents (2026-05-20), Zed's parallel threads with per-thread worktree isolation,
   Claude Code's `CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS` (added 2026-09-11) and VS Code agent
   map, GitHub Agent HQ's pause/refine/restart mid-run.
5. **ACP v2 — draft since 2026-07-20, and it moves the goalposts under Tervin's bet.** Work is no
   longer owned by the prompt request/response; agents report idle while still streaming; diffs
   become structured add/delete/modify/move/copy; and **permission requests gain a required `title`,
   an optional `description` and an extensible `subject` explicitly intended to cover terminal
   commands rather than only tool calls** (agentclientprotocol.com/announcements/acp-v2-draft).
   That is the rules engine's hook, specified, while it is still a draft.
6. **MCP spec 2026-07-28** removed protocol-level sessions and `Mcp-Session-Id`. If
   `crates/agent-runtime/src/mcp.rs` assumes them, that assumption expired.
7. Lower: cost accounting surfaced in-product (Warp shows per-category **dollar** breakdown,
   2026-08-27); AGENTS.md, which Claude Code added **2026-09-19, today**; scrollback search and
   OSC 133 click-to-move-cursor (Ghostty 1.3.0, 2026-03-09, with Fish 4.1+ and Nushell 0.111+
   already emitting the extension).

## Where Tervin is ahead, and this is the more important half

I searched for a shipping competitor doing each and did not find one. Absence of a source is
weaker than a source, and I say which is which.

1. **A tamper-evident audit ledger of permission decisions, in the product.** Every hash-chained
   agent-action ledger I could find is a third-party add-on or an arXiv paper. Warp has allowlist
   patterns with no audit surface I could locate; Codex has a static mode matrix; Claude Code emits
   OTel log events that become an audit trail only if you stand up a backend. **I could find no
   shipping developer terminal or agentic IDE with a sealed in-product ledger. This ground is
   unoccupied.**
2. **Local, explainable risk classification.** Anthropic made auto mode the default on 2026-08-14
   and, as of **2026-09-19**, defaults the classifier to **server-side** for API/Enterprise users.
   The published miss rate is **116 of 1,053 planted dangerous commands** got through. So the
   industry validated the primitive and simultaneously moved it off the user's machine behind a
   model that cannot explain itself. Tervin's Guided sentence — a fixed clause keyed on a program
   the classifier already identified, `None` a legitimate answer, `git push` / `git restore` /
   `git branch` / `commit --amend` deliberately absent because each has an inverting form — has no
   competitor equivalent I could find.
3. **"Observed" versus "approved" as a type.** I found no product that publishes the distinction
   between an action it can see and an action it can stop. The closest is Claude Code labelling a
   prompt *"Bash command (unsandboxed)"* — the same instinct, one narrow instance.
4. **`runtime.unclassified`.** ACP v2's draft makes the schema tolerate unknown enum variants so
   older clients do not fail. That is about not crashing. Tervin's rule is about record
   completeness, and I found no other product that commits to preserving what it could not classify.
5. **The honesty rule itself, machine-checked.** No competitor has a stated policy against claiming
   unobserved capability, and the live counter-example is on Warp's own site: `warp.dev/blog/
   terminal-bench` still headlines *"#1 on Terminal-Bench (52%)"*, a figure from Terminal-Bench
   v0.1.1 in mid-2025, while TB 2.0's September 2026 leaderboard runs to 91.9%.
   `every_capability_a_runtime_declares_absent_says_why` has no analogue I could locate.

**Two things not on the ahead list, because the sources say otherwise.** Blocks are a well-executed
table stake (Warp years ago; Wave gave them badges on 2026-03-12). And the work model with specs,
tasks and verdicts is in good company rather than unusual — spec-driven development went mainstream
in 2026, and GitHub Spec Kit's `constitution/spec/plan/tasks` quartet includes a separate Verifier
agent. The narrow, real claim is a verdict with **three** endings and gates as first-class
vocabulary, versus a binary verifier.

## The two findings that should change the roadmap

**1. The permission layer commoditised around a *sandbox*, not around a *gate* — and that is both
the biggest gap and the strongest validation.** Tervin's thesis is the correct layer and the one
nobody else built well. But it has to sit on top of confinement, or Tervin's own honesty rule
forces `enforceable: false` for anything that spawns. **A macOS Seatbelt profile under the rules
engine is the highest-value single piece of work available, and it makes every existing claim
stronger rather than adding a new one.**

**2. In July–August 2026, Hashimoto took the session layer and nobody took the evidence layer.**
Superlogical (announced 2026-07-30) is a funded, libghostty-based, server-side durable session
multiplexer whose stated scope includes coding agents — Tervin's daemon and `pane://supervisor-lost`
architecture, by the renderer's author, aimed wider. Competing there is a bad trade. In the same
window Agent Plugins 1.0 (2026-08-06, OpenAI + Microsoft + Amazon + Cursor + Vercel + Google)
shipped a universal package format that states outright it has **no permission model, no sandboxing
requirements, and no trust or provenance verification**. The sealed ledger, `enforceable`,
`runtime.unclassified` and the capability test are not four features — they are one product claim
that nothing in the 2026 field competes with. **Build the differentiation there and treat the
daemon as infrastructure rather than as the story.**

---

# 7. The ordered plan to parity

Sequenced. Each item names its blocker and an honest cost. "Afternoon" means afternoon.

### Stage 0 — before anything else

| # | item | blocker | cost |
|---|---|---|---|
| 0.1 | **Pull the live `Tervin.dc.html` and `Components.dc.html` into the repository as their own commit, then re-read R1–R10 against them.** Route 1 in §1a; it needs one human click. Take `Tervin-print.dc.html`, `doc-page.js` and the `context/` folder in the same commit | The design is still being edited — five rounds landed since 2026-09-02, two of them during this survey | half a day, plus one click you have to make |
| 0.1b | Record §1a's signature in `TODO.md`'s 2e section, so "is it stale?" is one browser call and a table lookup rather than a survey | none | ten minutes |
| 0.2 | Ask the owner the one question the design cannot answer: **what does a checkpoint restore?** | none | one message |
| 0.3 | Fix the surface count in `UnbuiltSurface.tsx:4,47` and `TODO.md:8,77` | none | five minutes |

### Stage 1 — unblock what is already drawn (all small, all high-leverage)

| # | item | blocker | cost |
|---|---|---|---|
| 1.1 | **`role_list` / `role_save` / `role_delete` IPC + a Settings section.** Unblocks the Block role label, the Agents role column, the graph's Roles view, the filled role tile, `--tervin-role-ink` and the Task→Thread role link — six drawn things, all fixture-tested, none ever run against a real Role | none; store is complete (`store.rs:2142-2268`) | 1–2 days |
| 1.2 | Wire `rules_add` / `rules_remove` into Settings → Policy | none | an afternoon |
| 1.3 | Add a seal cell to the Ledger row and the third (`unsealable`) chain outcome | none; data present | an afternoon |
| 1.4 | Say on History that commits are in Review and universal search, not here — the one silent absence in the nine | none | ten minutes |
| 1.5 | `transitions()` → a command → the Board's "Average cycle time" chip | none (`store.rs:2106` has no caller) | a day |

### Stage 2 — the design's own corrections (a document edit, not code)

| # | item | cost |
|---|---|---|
| 2.1 | Give every panel in the `panels` map an `emptyText`. Six surfaces currently draw a blank rectangle | half a day of design |
| 2.2 | Resolve the checkpoint/rewind contradiction; draw a conflicted state in the merge queue; withdraw or hedge the spend cap; delete the two Debug figures nothing measures; fix the Policy panel's file that does not exist; make Team's absence a claim about the tree; make "GitHub App — Connected" an observation with a timestamp | a day of design |
| 2.3 | Adopt the product's Notifications pattern — real controls plus a named absence — across Model providers, Isolation, Team and Integrations | folded into 2.2 |
| 2.4 | Delete the "Other tabs" panel; the product's per-tab absences are better | trivial |

### Stage 3 — phase 5, in the order the data supports (finding 7)

Verdict outcomes (one query) → Approval wait, with three bars and a scope sentence → Tokens per day
(needs a day-bucket over `events`) → Cost per day (same bucket plus the coverage rule). Then
Overview's *Waiting on you* and *Running now*, which are re-derivable today from `agentsOverview`
and `threadsRecent`. **Roughly a week and a half, and it closes both unbuilt surfaces.**

### Stage 4 — the thing the research says to do

A macOS Seatbelt profile under the rules engine, with `enforceable` telling the truth on both
sides of it. **Blocker: none technical. This is a decision, not a dependency.** Two to three weeks.
Everything Tervin already claims gets stronger; nothing new is claimed.

### Stage 5 — what is not an afternoon, and one of them is not possible yet

| item | honest position |
|---|---|
| **Checkpoints and rewind** | A phase of its own. **Blocked on 0.2** — until the design says what a checkpoint restores, there is nothing to build. The opening is real (Claude Code's checkpoints do not cover bash-touched files and Tervin records every command as a Block) but it is not an item on a list |
| **Merge queue** | **Impossible without phase 7**, which is 0 of 8 and owns rebase, the merge editor and `overlap_report`. Do not start it from the Review surface |
| **Unattended runs, spend limits** | **Impossible as drawn.** Spend limits need per-runtime cost that three of four families do not report; unattended runs need the GitHub App, which is phase 8 and a twelfth crate that does not exist. The *loop guard* is buildable and worth taking alone |
| **Traceability's four-hop chain** | Needs a requirement record that does not exist and a criterion→Run join that phase 6 owns |
| **Runs' causal trace** | `work.rs:801` records no parent relationships. Phase 5. Split the panel in the design instead |
| **ACP v2** | A feature-flagged track now, plus an argument submitted upstream while `subject` is still a draft. Tervin has the only shipping opinion about what a terminal-command permission request should carry |

---

# 8. What I could not determine

- **A line-level diff of the design.** A Download route exists (§1a, Route 1) and I could not use
  it: downloading is an action I need the user's own approval for, and a subagent has no way to ask.
  Pulling the bytes through the browser tool instead was refused by the harness's exfiltration
  classifier, correctly, and I did not work around it. So the panel-set differences, string counts,
  byte deltas and signature hashes above are exact, and anything phrased as *what a round did* is
  the design agent's own account of its work — verified by string count, not by reading the diff.
- **Whether rounds 4 and 5 changed anything in §§3–5.** Round 4 landed at ~18:45 and round 5 at
  ~19:00. Neither added or removed a panel — I diffed the title sets across both and they were
  identical — so the surface-level findings hold. What changed inside the Trace view I checked by
  string count only.
- **Whether the live design's new panels are wanted.** They arrived from a web-research prompt, not
  from the owner naming a need. Six panels, four of which are impossible in this tree today, is a
  large thing to have arrived without a decision.
- **Whether R8 still holds.** It ruled on a graph that has since grown two views, a filter and a
  derived flag set. Nothing I found refutes it; nothing I found confirms it covers the new surface.
- **Anything about the running product's pixels that a photograph did not show.** I used the frames
  taken at 17:00–18:31 today and ran nothing.
- **Whether Ghostty 1.4 shipped** (planned September 2026 with a true tmux control mode, which would
  close one of Tervin's narrow leads), **a current Warp score on Terminal-Bench 2.0**, and **Warp's
  live permissions documentation page**, which 404'd — its allowlist/denylist detail above is from a
  search summary and should be re-verified before it is used in a comparison.
