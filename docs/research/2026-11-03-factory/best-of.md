# The best of each tool, as a Tervin experience, against its spec

Read-only; nothing in any repository was changed, no build, test, agent or model was run. Paths
are absolute. Design lines are `D:<line>` in
`~/Projects/tervin/docs/superpowers/specs/assets/claude-design/Tervin.dc.html`.
Stint was read only at the shallow clone under `scratchpad/stint-ro`.

Two things hold for every section below:

- **The designed slot that already exists for most of this is the "Open question" panel**
  (D:1321-1322: title `Open question on <spec>`, one row = question + sub, action `Resolve`), the
  Board's `Clarifying` tag (D:489, D:571) and the launch menu's refusal *"Resolve open questions in
  this spec first"* (D:824). There is no "grill", "inquisition" or "sharpen" anywhere in the design
  (`grep -i 'grill|inquisit|sharpen'` over the file → only `clarifying`). Orbit's questions, spec-kit's
  `[NEEDS CLARIFICATION]` markers (spec 001 US1) and Utopia's "a fact changed since" all have to land
  in that one row shape, or they are three panels for one idea.
- **The sub on that designed row is a false claim**: *"Answer it here and the spec moves to
  approved"* (D:1322). `specApprove` can refuse (`ui/src/surfaces/specs/useSpecs.ts:392`
  `answer.refused_because`), so the honest sub in the slot is *"Answer it here; approval is a
  separate step"*. `docs/research/2026-11-03-factory/design-panels-a.md` §4.2 already lists this conflict.

---

## 1. review-voice

**The idea a wrapper would lose.** Not the findings; the *owner's voice* learned from the owner's
own review history and feedback, compiled into short YAML rules the owner approves, every rule
carrying the events that produced it and rolling back by version
(`~/Projects/review-voice/README.md:89-94`;
`docs/POLICY-FORMAT.md:62-70` provenance block, `:83-88` activation needs three corroborating
signals including one from the owner; `docs/ARCHITECTURE.md:737-746` a proposed rule is stored
inactive). The second half of it: severity is derived from computed reach, not asked for
(`ARCHITECTURE.md:356-383`), and `explain` says why each finding was emitted or suppressed
(`src/help.ts:557-566`). The feedback verbs are `feedback <rv_NN> <action>` with
`--reason`/`--replacement` (`src/help.ts:529-543`).

**The native experience: the owner's review voice in the merge queue.** The merge queue (design
D:1380-1385, spec 013 US5) re-runs review-voice on each queued Task's diff with the owner's active
policy. Each finding is pinned to its diff line in Review with its tier and the reach that set the
tier (`local` / `component` / `repository`, from the CLI, never the model). Under every finding sit
four controls that are the owner's voice being taught: **Keep**, **Dismiss**, **Rewrite** (with the
replacement wording), **Never flag** — each runs `review-voice feedback <id> <action>` and the row
says *"recorded in review-voice's store"*, never "learned". A **Why** on the row reads
`explain --json` and shows the precedent events and policy layer that scored it, including findings
that were *suppressed* and why, so silence is visible. Settings → Review voice shows *"N inferred
rules awaiting your approval"* with each rule's provenance (`evidence_event_ids`,
`owner_signal_count`, `contradicting_signal_count`, `confidence`) and Approve / Roll back, which run
`policy` (`src/help.ts:338`). A queued merge with a `blocking` finding stops the queue with the
finding named; `held` and `unverified` findings are drawn as such and never block.

*Observed vs reported*: the finding text, tier, reach and verifier confidence are **review-voice's**
(reported, labelled with the run id and `runDir`); Tervin **observed** only the process, its exit
code (0/2/3/4/6/7/8) and that the diff hash it reviewed equals the queued branch's. "No actionable
findings." is drawn verbatim as the contract's silence, not as "clean".

**What spec 020 is missing** (`~/Projects/tervin/specs/020-review-voice/spec.md`):
- No feedback loop at all. The four verbs, `explain`, policy proposals, approval and rollback are
  absent; the spec stops at "findings on the diff". Write a US "Teach the voice from the finding row"
  (P1) with the four controls and an independent test: `feedback rv_01 dismiss` against
  `REVIEW_VOICE_DATA_DIR` fixture store; `status` shows the record.
- No merge-queue binding. Spec 013 US5 says "re-runs the configured gates" and 020 never names the
  queue. Write: a queued merge runs `review --mode auto --json` on the queued head; `blocking` stops
  the queue, with the head guard (exit 3) drawn as "the branch moved".
- Settings → Review voice (policy versions, pending proposals, corpus coverage from `status`) is
  missing; FR-003 only shows the installed version.
- FR-001's "findings drawn as review-voice's" is right; add that the tier's *reach* is drawn beside
  it, since that is the part the owner can refute (`score --severity` only lowers,
  `ARCHITECTURE.md:365-368`).

---

## 2. stint (read-only, unmodified)

**The idea a wrapper would lose.** The packet, not the daemon: a sub-600-token
`stint.handoff/1` derived by the daemon from the event log and the diff, never from the transcript
(`stint-ro/docs/packet.md:5`), with `leftOut` **required, may be empty, never absent** (`:17`),
`refusals` carried across hops with who refused (`:18`), `verification.runBy: "daemon"` so green is
never the agent's claim (`:21`), one `askOfNext` (`:22`), a size rule that trims and then *names what
it cut* (`:28`), a killed run still getting a packet whose unknown in-flight step is named first
(`:30`), and a hash over the canonical packet (`:24`).

**The native experience: the shape of Tervin's Context Bundle.** Tervin already has the bundle
(`~/Projects/tervin/crates/agent-runtime/src/handoff.rs`) and it opens with the
*same sentence* as Stint's packet — `"You are picking up work in progress."` (`handoff.rs:87`,
`packet.md:58`) — and already carries refusals across hops with `carried_from` (`:160-174`), an
`omissions` list (`:242`) and headings read back by exact text (`:94-96`). What Stint has that it
lacks, and a user handing work from Claude to Codex would feel: (1) a **size ceiling with named
trimming** — today the bounds are `MAX_ITEMS 12`, `OUTPUT_EXCERPT 600` chars and `CARRIED_BRIEFING
4000` chars (`:73-113`), no whole-packet budget, so the composer shows "carries 12 files, 12
commands" (`:751-771`) and no token estimate; (2) **"Ask of next"**, one instruction the composer
asks the user to write or confirm; (3) **"Left out"** as what the *agent* did not do, distinct from
`omissions`, which is what *Tervin* did not include; (4) **verification attributed to who ran it** —
the bundle's `tests` lines come from `TestCompleted` events, which the Claude adapter parses out
of the agent's transcript (`crates/agent-runtime/src/claude/normalize.rs:1195,1963`), so they are the
agent's report, while a test the user ran in a pane is a Block with an exit code Tervin observed;
the bundle should say which; (5) a hash of the bundle text, written into the Ledger row of the
handoff so a second hop can prove it carried the first unedited.

The user sees the bundle in the composer before send (existing), with a line *"about N tokens,
ceiling M; trimmed: 3 earlier commands"*, a required **Ask of next** field, and *"Verification:
`cargo test` exit 0, observed by Tervin in Block b12"* or *"tests: as reported by Claude Code"*.
"Continue from a Stint packet" (spec 025 US2) reads `handoff.schema.json`
(`stint-ro/packages/core/schemas/handoff.schema.json`) and maps fields one to one, shown in full.

**What the specs are missing:**
- **No spec owns the bundle's format.** 025 is a read-only neighbour, 012 FR-004 only says "shows
  the bundle before sending", 016 item 8 is a Settings Context panel. Write the five additions above
  into spec 012 (handoff is the coordinator's) or split a `027-context-bundle` and say which tests
  bind it (`handoff.rs` round-trip tests `:1102-1119`).
- **Spec 025 US2's mapping is lossy on refusals.** Stint's `refusals[].by` is `stint-rules |
  runtime | unattributed` (`packet.md:18`); Tervin's `RefusedBy` is `TervinRules | Runtime |
  Unattributed` (`handoff.rs:123-144`). Mapping `stint-rules` → `TervinRules` would write *"stopped
  by Tervin Rules"* over Stint's gate (`:153`), a false claim. Write: `stint-rules` →
  `Unattributed` with the reason prefixed *"refused by Stint rules:"*, or add an arm; and say so in
  the bundle's `## Refused actions` sentences (`:684-704`).
- 025's status mapping is right to be lossy; add that the packet's `verification.runBy: "daemon"`
  is drawn *"verified by Stint's daemon"* and never joins Tervin's `TestSummary`.

---

## 3. unknot

**The idea a wrapper would lose.** A graph where **every fact carries provenance** —
`source_type`, `source_ref` as `path:line`, `extractor@version`, `commit`, `observed_at`,
`confidence` (`~/Projects/unknot/docs/concepts.md:17-27`) — with five evidence
labels, contradictions kept (`:30-38`), staleness relative to `HEAD` (`:40`), findings that answer
ten questions or say they cannot (`:46-57`), and a priority whose denominator is blast radius
(`:67-71`). Proof obligations pass only on an evidence record from a command the runtime ran
(`:143-153`). CLI: `unknot graph stats|nodes|node|edges|cycles|hubs|neighbourhood`, `node` includes
provenance (`docs/commands.md:173-180`); MCP `graph_hubs`, `graph_neighbourhood`
(`runtime/mcp/tools.mjs:161,181`), edge attrs `via`, `confidence`, `count` (`:61`).

**The native experience: the architecture view behind blast radius.** Tervin's blast radius is
lexical and says so: it places the paths a command *names* and lists the widenings
(`~/Projects/tervin/crates/rules-engine/src/blast.rs:11-24`). It cannot say who
*depends* on those paths. Unknot's map can. In the approval sheet, under the existing "paths named"
rows, a section **"Reaches, per Unknot's map"**: for each named path inside the worktree, the fan-in
from `graph_neighbourhood <path> --depth 1 --type IMPORTS,CALLS` — *"imported by 14 modules; hub
rank 3 of 212"* — each row expandable to the facts with `path:line`, extractor, confidence, and the
label (observed / inferred / contradicted). The section header carries the map's commit and
*"stale: map at 4f2c1a0, tree at 9b1e…"* when `unknot status` says so; absent map → one sentence
*"no Unknot map for this project; `unknot map` builds one"*. The same section sits on Review ›
Changes for the diff's files and on the Overlap row (D:1379). Insights › Architecture (no designed
panel: Insights is `UnbuiltSurface`, design rows at D:1356-1368 are cost, approval wait, verdicts;
`design-panels-b.md:27-60`) draws hubs, cycles and ranked findings as `Rows` with the ten questions
behind an **Explain** action, every number labelled *"per unknot <version> at <commit>"*.

*Observed vs reported*: the facts are **Unknot's** (reported, with their own provenance); Tervin
**observed** the CLI exit code, the map commit and the tree's HEAD; the staleness comparison is
Tervin's own. Nothing here gates: a hub count never changes a risk level (blast.rs's labels are
places, not verdicts, `:630-650`).

**What spec 021 is missing** (`specs/021-unknot/spec.md`):
- US1 puts the view in Insights and never joins it to `blast.rs` or the approval sheet, which is the
  goal's sentence. Write a US "Blast radius gains Unknot's fan-in" with the section above and the
  test: fixture map with `a.ts` importing `b.ts`; a sheet for `rm -rf ./b.ts` shows *"imported by
  a.ts"* with its `path:line`.
- The provenance fields and the five labels are not named; "citing its source" is one phrase.
  Write the six fields and that `inference`-sourced facts draw their confidence.
- Staleness (`unknot status`, map commit vs HEAD) is absent; a stale map drawn as current is a
  claim the tree cannot support.
- **Two graphs answer one question.** Spec 026 US3 says "blast radius from Graphify" and FR-001
  reads Graphify's freshness file; 021 says Unknot. Pick Unknot for the blast-radius section (per-fact
  provenance, confidence, commit; Graphify's `graph.json` carries none of those as far as the stack's
  own README says, `claude-stack/plugins/stack/README.md:19-24`) and let 026 keep Graphify only as a
  freshness line in Settings. Say it in both specs.
- US3's `TERVIN_AGENT` marker is right and belongs in shell-integration (plan + adversarial review,
  as FR-003 says).

---

## 4. orbit

**The idea a wrapper would lose.** Inquisition: the *minimum* high-leverage questions over a goal,
each with evidence, lettered options with consequences, a recommendation, whether a safe default
exists, what it changes (`implementation | proof | authority | scope`), the work it affects and the
work that stays unblocked (`~/Projects/orbit/src/contract/model-outputs.ts:199-210`;
procedure `plugin/skills/inquisition/SKILL.md:17-25`); triggers like `green_without_proof` and
`hidden_decision` (`src/inquisition/types.ts:13-24`); a ledger of assumptions with
`consequence_if_wrong` and `reversibility` (`model-outputs.ts:218-226`). Answers are recorded only
when a person gave them, never a model (`SKILL.md:50-52`).

**The native experience: "grill this task" on the Board before launch.** On a Task card and in the
launch modal, a **Grill** action. It launches a Thread on the routed host (spec 002) with the
inquisition procedure and Orbit's `inquisitor-output` schema as the required output, in the Task's
worktree, read-only. The result lands in the designed Open-question panel (D:1321-1322), one row per
material question: main = the question; sub = *"changes scope · evidence: src/auth/session.ts:84,
AC-2 · safe default: none"*; expanding shows options **A/B/C** with consequences and the recommended
one marked; **Resolve** records the person's answer. Non-material questions with a safe default are
listed under *"Assumed"* with the reason and one tap to overturn. While a material question is open
the card carries `Clarifying` (D:489) and Launch is refused with the designed sentence *"Resolve open
questions in this spec first"* (D:824). An answered question becomes a Criterion on the Task when it
changes proof, or a decision line in the launch prompt otherwise, and the Ledger row names the
person. The Agents inbox keeps spec 018 US2: a BLOCKED Orbit run's `questions --pending` are the
same rows, answered through `orbit decide`.

*Observed vs reported*: the questions, evidence strings and recommendation are a **model's**
(reported, labelled with the runtime and the schema version); the answer is a **person's**
(`MoveActor::Person`, `crates/tervin-work/src/model.rs:210-212`); Tervin **observed** the Thread
and its exit. Orbit's own numbers: `docs/gaps.md` G39 live demo partial — Tervin repeats it where
it offers Orbit.

**What spec 018 is missing** (`specs/018-orbit/spec.md`):
- There is no grill step. The spec is "Run with Orbit", "questions as gate requests", "report into
  verdict": the orchestrator wrapped, the inquisition dropped. Write US "Grill this task" (P1) with
  the panel above.
- **The CLI contract for it does not exist in Orbit.** *"Orbit Inquisition has no separate command:
  `/orbit:inquisition` runs it inside Claude Code, and the controller runs it for unclear goals"*
  (`orbit/README.md:236-237`). The spec must choose and say: (a) Tervin runs the procedure as a
  Thread on any host with the output schema (host-neutral, no Orbit change, needs the schema file
  path `orbit/schemas/` named), or (b) a change in the orbit repo: `orbit inquisition --goal -
  --json`. (a) also makes it work on Codex and Muse, which 018 US4 wants.
- **One row shape for three sources.** Spec 001 US1 draws `[NEEDS CLARIFICATION]` as open
  questions; 018 draws Orbit's; 024 US3 draws Utopia's "what changed". Name the shared row
  (question, changes, evidence, options, recommendation, safe default, material) in 001 and have 018
  and 024 reuse it (Constitution VII).
- The record for an answer does not exist in `tervin-work`: `Criterion` has `text`, `test_name`,
  `met_at` (`model.rs:187-194`); `GateRequest` has `summary`, `deadline_kind`, `answer`
  (`:518-536`). A question with options needs either a `GateKind` arm or a `decisions` table (I did
  not read `GateKind`'s arms). Say which; it is a schema change (plan + adversarial review).

---

## 5. forge (ideas only; Apache-2.0, reimplemented)

**The idea a wrapper would lose.** A supervisor that is a **pure function with a published
precedence** — explicit hint → `MAKER_CHECKER` when review is required and both roles allowed →
`SEQUENTIAL_PIPELINE` for a feature with the full role set → `FAN_OUT_FAN_IN` when decomposable
and `max_parallel ≥ 2` → `ORCHESTRATOR_WORKER`
(`~/Projects/forge/packages/multi-agent-coordinator/forge_coordinator/selector.py:1-26`);
role tools are `ROLE_TOOLS ∩ task ∩ skill`, never widened (`:24-26`;
`packages/contracts/forge_contracts/coordinator.py:66-79`, the adversary may write a failing test but
never product code); the merge is all-or-nothing with conflicts handed to a person
(`merger.py:1-7`). Separately, R→A→T traceability where `satisfied` needs all three hops
(`packages/spec-engine/forge_spec/traceability.py:22-53`).

**The native experience: an explained, deterministic coordinator.** The plan gate (spec 012 US1)
shows a **pattern sentence** in the form spec 002 already uses for routing: *"Maker-checker, because
this Task requires review and the Coder and Reviewer roles are allowed. Change it here."* Each
worker row in the launch modal lists its **tool set as an intersection with the subtractions
named**: *"Reviewer on Codex: read, grep, glob. Removed: write (role), shell (task)."* The merge
queue (D:1380-1385) gets the Forge rule as rows the design lacks: pill `stopped` with git's message
when a conflict occurs, *"nothing merged; the conflict is open in Review › Conflicts"*
(`design-panels-a.md:423-425` names this design gap). The adversary step is a launch option
*"Red-team on a different provider: sends the diff to <host>"*, off by default (spec 023 FR-002).

*Observed vs reported*: the pattern and tool sets are **Tervin's own decision**, reproducible from
the rules (observed); whether a host *honoured* a tool restriction is per host — a Claude Code hook
denial is a gate, a Muse `denyUnmatched` is a gate, an ACP agent without a tool filter is
"observed" (Constitution I). The row says which.

**What spec 012 is missing** (`specs/012-coordinator/spec.md`):
- The selection is asserted deterministic (FR-001) but never **explained on screen**; write the
  sentence and the test (same inputs → same pattern and same sentence), mirroring 002 FR-001.
- FR-002 computes the intersection and tests it, but the user never sees a worker's tool set before
  launch. Consent (Constitution III) needs the set shown; write it into the launch modal, and say
  Tervin's Role (spec 005: instructions, handoff rules, subagent policy) gains a tool allowlist, or
  that the allowlist is a Rules policy per role.
- Which hosts can *enforce* a tool set, and how the row is labelled when one cannot, is absent.
- Spec 023's traceability (US1) is right and the design's `Satisfied` tag must become `Met` /
  `Open` / `Observed passing` (`design-panels-a.md:326-329`); the test hop is Warden's, below.

---

## 6. warden

**The idea a wrapper would lose.** Requirement coverage computed from observed results:
`Requirement → Test → Execution → Result`, `coverageStatus ∈ {PASSED, FAILED, NOT_TESTED, PARTIAL}`
(`~/Projects/warden/packages/core/src/schema.ts:4,34-58`), recomputed from each
requirement's linked tests' latest results (`packages/test-management/src/coverage.ts:4-59`); in
Tervin, `.warden/requirements.yaml` keys a test as `<filePath>::<name>` and an `unlinked:` line is
a failure of the file, *"a coverage number with nothing behind it"*
(`~/Projects/tervin/.warden/requirements.yaml:1-30`; `docs/TESTING.md:63-78`).

**The native experience: the Specs traceability panel's test hop.** The designed row
`R1 gradient encodes state -> C1 -> Task k1 -> chrome.test.ts` with a tag (D:1331-1333). The last
hop and its tag come from Warden's store: **Observed passing** *(EXEC-7f3a, 2026-11-03, 4,718 of
4,718)*, **Failed** *(names the failing test)*, **Not tested** *(no execution holds this key)*,
**Unlinked** *(no test with this key ran; `.warden/requirements.yaml` is the file to fix)*,
**Quarantined** *(flaky, per Warden's flake board)*. Clicking the test name opens the Runs row of
that execution with the exact command line and exit code. A Criterion's `test_name`
(`crates/tervin-work/src/model.rs:191-192`) is written in the same `<filePath>::<name>` form as the
requirements file, so one key resolves in both places. The Board gate card (spec 019 US2) draws
PASS/WARN/BLOCK from `evaluateGate`, and the Specs panel draws coverage; they read the same
store.

*Observed vs reported*: Tervin **observed** the run (a Block with an exit code; the CTRF file it
converted); Warden **reports** the link and the coverage status; the row names both
(*"linked by warden ingest EXEC-7f3a"*). A requirement with no key draws *"no test named"*, never
`NOT_TESTED`, which is Warden's word for a key that exists and never ran.

**What spec 019 is missing** (`specs/019-warden/spec.md`):
- Coverage is in Insights (US3) and never reaches the Specs traceability panel; write US "The test
  hop is Warden's" with the five tags and the Runs link, and bind it to spec 023 US1.
- **One key, two files.** `Criterion.test_name` and `requirements.yaml` keys must share one
  derivation (Constitution VII); the spec says nothing. Write the key form and a test that a
  Criterion's key resolves in the Warden store.
- **No read contract for coverage.** The CLI has no `coverage` command (`analyze`, `run`,
  `agent`, `report aggregate`, `convert`, `ingest`, `plan`, `init`, `visual approve`,
  `warden-circuitbreaker.md:22-29`); the store is SQLite with JSON blobs and **no schema version**
  (`:42`). Either add `warden coverage --db --json` to the "changes outside Tervin" list beside
  `warden gate`, or say Tervin reads the store and pins the blob shape by test.
- The pipeline depends on unpushed branches (`:12-17`); SC-001 covers it. Keep.

---

## 7. claude-plugins, publish-guard

**The idea a wrapper would lose.** A fail-closed scan of *everything a publish carries* — every
outgoing commit reachable from what is pushed, messages, author and trailer identities, `--body-file`,
heredocs, `$(cat FILE)`, `gh api` base64 — denying with a report that never contains the term
(`~/Projects/claude-plugins/plugins/publish-guard/README.md:43-49, 60-95`); a
body piped from a program is denied rather than guessed (`:69-71`); it never answers allow
(`:90-91`); the 90 s hook budget ends in a deny (`:92-95`).

**The native experience: inside Rules on every publish.** Tervin's classifier already names the
publishing shapes — `git` `push` (`crates/rules-engine/src/classify.rs:607-628`,
`GitHistory + Network`), `gem`/`docker` `push` and `Publishing` (`:832-844`). For any action in
those categories, whether a person typed it in a pane (shell-integration path) or an agent asked on
any host, the arbiter runs the scanner on the same inputs the plugin's hook would read and the
approval sheet gains a row: *"publish-guard: 1 finding — commit 3f1c2a9b message line 1, private
term #2 (terms.txt line 4): Merge ███ work"*. A finding is a **deny** with that redacted reason in
the sheet and the Ledger row; exit 2 (config unusable) is a deny that says so; a scan past the
budget is a deny that says *"push from a terminal, where the git hooks have no time limit"*. No
config → the sheet says *"nothing is protected: publish-guard has no config"* once, as the plugin
does (`:88-90`).

*Observed vs reported*: Tervin **observed** the scanner's exit code and the inputs it handed over;
the finding is **publish-guard's** (reported, redacted). Tervin never widens: a clean scan is not
an approval, the risk sheet still runs.

**What spec 026 US2 is missing** (`specs/026-stack/spec.md`):
- Inputs are unspecified. Write: for `push`, `scan --git-range <remote-tracking>..<head>` per
  target remote; for a commit, `--git-staged` and `--commit-msg-file`; for `gh` writes, the body
  files and the command text; or hand the synthesized hook JSON to `publish-guard hook claude`,
  which already parses all of this (`README.md:60-71`) — say which, because reimplementing the
  parser is the one way to disagree with it.
- The human-typed path. US2 lists "agent GitHub MCP writes" and agent commands; a person's
  `git push` in a pane goes through shell-integration and Rules too, and is where most publishes
  happen. Name it.
- Timeouts and exit 2 as denies, and the no-config sentence.
- The Muse validator rejects the plugin's hook `args` (spec 004 table); fine as a change in
  claude-plugins, but 026 FR-003 should name it or point at 004.
- One observation from this session: the plugin's hook denied a **read-only** `sed | grep` whose
  pattern contained the strings `git push` and `gh pr` as text (the deny names
  `QuintinBotes/tervin` as the target). Inside Tervin the scan must run only when the *classifier*
  says the action publishes, not on the presence of those words, or Rules will refuse greps.

---

## 8. circuit-breaker

**The idea a wrapper would lose.** The phase as an enforced fact: mutation is denied outside
`PATCH`, `VERIFY` cannot lead to `PATCH`
(`~/Projects/circuit-breaker/lib/controller.mjs:26-45`); eight gates, two
critical, never a score (`:48-57`; `README.md:188-205`); a verification is bound to a diff hash and
goes stale when the tree moves (`controller.mjs:1121-1132, 1167-1170`); `check-stop` distinguishes
*honestly unverified* (3) from *unsupported* (2) (`README.md:270-274`); `cb status --json` carries
`treeNow` beside the recorded `diffHash` (`controller.mjs:1396`).

**The native experience: a phase chip the arbiter consults.** Every Thread with a session open
carries a chip reading `OBSERVE`, `HYPOTHESIZE`, `EXPERIMENT`, `PATCH`, `VERIFY`, `SUSPENDED` or
`DONE`, from `cb status --json` on the Thread's worktree, in the Agents row's status, the Threads
column and the graph inspector's **State** row (`design-graph.md:139`, rows Runtime / State /
Doing). Before an approval sheet opens, the arbiter runs `cb check --tool <mapped> --command …`;
exit 2 denies with cb's reason and no sheet opens; exit 0 defers to Rules; anything else denies and
says the exit. The Board gate "verified against the current tree" draws `check-stop` as three words
— **supported**, **honestly unverified**, **unsupported** — never a percentage, and
`verification.diffHash ≠ treeNow` draws **stale** with both hashes. Review shows the hypotheses
(claim, blame, citation, verdict) and the eight-gate matrix with `unknown` kept as an answer. The
three person-only verbs are buttons that fire only on a click.

*Observed vs reported*: the phase is **cb's state file** (reported); the deny is **observed** by
Tervin (its own arbiter refused); a gate's `pass` is the **agent's** word (`README.md:285-290`)
unless Tervin finds a Block with the same command and exit code inside the session's window, in
which case the row says *"observed in Block b17"*. Tervin repeats cb's own eval figure (−0.147)
wherever it offers the tool (spec 022 already says so).

**What spec 022 is missing** (`specs/022-circuit-breaker/spec.md`) — the closest to complete:
- US3 says "Thread header chip" and the design has no such slot; name the designed rows (inspector
  State, Agents row status, Threads column) and the honest absence (*"no circuit-breaker session"*).
- FR-002's join between a cb gate and a Tervin observation is unnamed; write the key (Block command
  text, exit code, inside `[session.started, now]`) and that a miss keeps *"reported by the agent"*.
- Where state lives: `<repo>/.claude/circuit-breaker/state.json` (`warden-circuitbreaker.md:114`);
  a worktree launch has one per worktree. Say the chip reads the Thread's worktree.
- On Claude Threads both hooks run (`:130`); say the sheet is not opened for an action cb already
  denied and the Ledger records one deny, attributed to cb.

---

## 9. utopia

**The idea a wrapper would lose.** Two time axes kept apart: `at` is world time (when something
was true), `as_of` is record time (what the base held then, before corrections, retractions and
merges), and `changes` lists what moved on the record axis in a window
(`~/Projects/utopia/web/src/docs/mcp.md:43-51`); correcting a fact closes the old
version and links the new one (`README.md:76`); `remember` stores the sentence and its facts wait
for a person (`mcp.md:154-160`); structured results carry `document_id`, `filename`, `seq`,
`valid_from/to`, `recorded_at`, `invalidated_at`, `supersedes` (`mcp.md:116-129`).

**The native experience: "what held then" in spec authoring.** On the Specs surface, a spec's
detail gains a panel **"What held when this was written"** (rows in the Open-question row shape).
Tervin calls `entity_facts(name, as_of = spec.created_at)` for the entities the spec names and
`changes(since = spec.created_at)` on the project's base, and draws: *"R2 rests on `rate limit =
60/min` (valid from 2026-08-01, recorded 2026-08-03, source `limits.md`, section 3)"*, and for anything
revised since: *"Utopia revised `rate limit` on 2026-10-30: was 60/min, now 120/min
(corrected, `ops-memo.md`)"* with a **Resolve** that opens the requirement for edit. A header line
names the base and the moment: *"per Utopia base <kb_id> at 127.0.0.1:1516, read 10:42"*. A
"Remember this decision" action sends one sentence and the row reads *"recorded; its facts await
confirmation in Utopia's Review"*, never "added". Before the first query in a project a sheet says
what text leaves the window (the spec's entity names and the query), to which endpoint, and asks
once (Constitution III holds for a local endpoint too).

*Observed vs reported*: facts, validity ranges and citations are **Utopia's** (reported, with
`document_id`); Tervin **observed** the call, the endpoint, the time and the `as_of` it sent; no
score is drawn (Utopia returns none; `utopia.py`'s bge-m3 cosines are not Utopia's,
`utopia-stint.md:49`).

**Can it be built locally?** The owner already runs it locally from the published image
(`utopia-app-1` on `ghcr.io/deeplethe/utopia:0.1.0-rc9` with pgvector pg16,
`utopia-stint.md:12`). Building from source is a documented path in the clone:
`~/Projects/utopia/docker-compose.build.yml` and `docker/Dockerfile` exist, the
server is one Rust binary (`crates/utopia-server`, axum) on Postgres/pgvector (`utopia-stint.md:14`).
I did not build it. It needs Postgres; Tervin should talk to a running instance, not bundle one.

**What spec 024 is missing** (`specs/024-utopia/spec.md`):
- US3 is one line at P3 — *"offers `changes` and `entity_facts(as_of)` for what changed since"* —
  with no slot, no row, no distinction between `at` and `as_of`, no citation drawing, no "read at"
  line and no consent sheet for the query text. It is the goal's named "best" and should be P1 with
  the panel above and a test on a recorded `structuredContent` fixture: a fact with
  `invalidated_at` after `spec.created_at` draws the "revised since" row; one without draws the
  "rests on" row.
- Which base: the owner's wrapper lists bases through `docker exec … psql` because the REST API has
  no token-authenticated listing (`utopia-stint.md:29`). The spec must say the base id is configured
  per project, not discovered.
- The SSE events route and PAT were unverified (`:106`); keep polling out of scope, say so.

---

## 10. claude-stack

**The idea a wrapper would lose.** A fixed order and one rule: *"Verify every finding yourself …
A subagent finds candidates; it does not decide what is real"*
(`~/Projects/claude-stack/plugins/stack/skills/review/SKILL.md:46-48, 75-80`);
two lenses — is it right (Ponytail), is it built right (thermonuclear) — graph first and current
(`:8-11, 26-35`); nothing posted or pushed without the person (`:79`). The setup half is
reproducibility per config directory (`README.md:5-7, 53-54`).

**The native experience: Review lanes with a verification state.** Review (spec 026 US3) offers the
lanes in the stack's order; each lane's output is drawn as that tool's own rows, and every row
carries a state **candidate → verified → dropped**, where *verified* is set only by a person's click
or by a Tervin-observed reproduction (a Block whose command is the finding's failing case and whose
exit code says it failed). Only verified rows may be handed to review-voice (§1) or posted. The
Graphify freshness line is read from `graphify-out/.stack-graph-head` against `HEAD` and drawn
*"graph current at 4f2c1a0"* or *"graph stale; built at …"*, never spawned (026 FR-001). Settings →
Tools shows the stack per host from each host's own `plugin list --json` (026 US4; 004 US3).

*Observed vs reported*: Ponytail's and pstack's findings are those tools' (reported); the
*verified* state is the person's or Tervin's (observed). Ponytail, pstack, Graphify and RTK are
third-party (`README.md:31-38`): Tervin runs the chain the stack defines and integrates none of
them further.

**What spec 026 is missing** (`specs/026-stack/spec.md`):
- US3 has no verification state; the stack's one rule is dropped. Write the three states and the
  Block join.
- US1's RTK rewrite is correctly `[NEEDS CLARIFICATION]`; the measurement is: install a
  `PreToolUse` hook that returns `updatedInput`, launch a Claude Thread from Tervin, run `git
  status`, compare the Ledger command with the process's argv (`ps`). Write that as the test, and
  the fallback: if Claude orders the rewrite before Tervin's hook, Tervin records what it was shown
  and *labels the row "as shown to Tervin's hook; another hook may rewrite it"*.
- The SessionStart hook's writes to `.git/info/exclude` and the detached `graphify update` are
  "observed" (FR-002); add that Tervin's Thread launcher can pass `--setting-sources` or the
  equivalent to keep the stack's hooks out of a Tervin-launched Thread only with the user's
  consent, never silently.

---

## Cross-cutting findings for the controller

1. **One question row, four producers.** Spec-kit markers (001), Orbit inquisition (018), Utopia
   "revised since" (024) and, read-only, Stint's sharpen (025) all need the designed Open-question
   row (D:1321-1322). Define it once in 001 with Orbit's field set
   (`model-outputs.ts:199-210`) and bind the others to it.
2. **One decision record.** Orbit decisions, Stint `D<n>`, Unknot `decisions.jsonl`, Utopia's
   decision ledger: `tervin-work` has `VerdictRecord` and `GateRequest` and no decision. Whichever
   spec adds it (018 or 001) touches the board schema: plan + adversarial review.
3. **The Context Bundle has no owner spec** and already shares Stint's opening sentence byte for
   byte (`handoff.rs:87` / `packet.md:58`); the five additions in §2 and the `stint-rules` mapping
   defect belong in 012 or a split.
4. **Two graphs for blast radius** (021 Unknot, 026 Graphify): pick Unknot for the sheet; say so in
   both.
5. **The merge queue is the place four tools meet** (review-voice §1, Forge's all-or-nothing §5,
   Warden's gate §6, circuit-breaker's check-stop §8) and spec 013 US5 is one sentence at P3 with
   no conflict state (design gap, `design-panels-a.md:423-425`). It needs its own US list naming
   each gate's row and the `stopped` pill.
6. **Traceability's last hop is Warden's** (023 US1 ↔ 019): bind them and share the test key.
7. **The grill step needs a CLI contract Orbit does not have** (`orbit/README.md:236-237`); the
   spec has to choose host-neutral Thread + schema, or a change in orbit.

## What I could not verify

- `GateKind`'s arms (`crates/tervin-work/src/model.rs:520`): the grep returned nothing; I did not
  read the enum, so "add an arm or a table" is stated without knowing the existing arms.
- Whether `TestCompleted` is also emitted from Block parsing in `block-engine` (the grep hit only
  `claude/normalize.rs`); if it is, the bundle's test lines may already be observed in some cases.
- Orbit's `schemas/inquisitor-output` file name and whether it validates the shape in
  `model-outputs.ts:199-210`; I read the TypeScript, not the schema.
- Graphify's `graph.json` provenance fields: I did not open the file; the comparison in §3 rests on
  the stack's README and Unknot's docs.
- review-voice origin (1.21.1): `queue`, `review`, `watch` exist only there; the local checkout is
  1.14.0 and I read the local `help.ts`, so flags on origin may differ.
- Warden's dashboard coverage view (`apps/dashboard`) and the store's blob shape for requirements:
  not read beyond `coverage.ts` and the `CREATE TABLE` line.
- Utopia's build: `docker-compose.build.yml` and `docker/Dockerfile` exist; I did not run them, and
  the running instance's model endpoints are unverified (`utopia-stint.md:48`).
- circuit-breaker on Codex/Muse hooks, and whether `cb check` sees subagent tool calls: unverified
  (`warden-circuitbreaker.md:166-170`).
