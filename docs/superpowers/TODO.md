# Tervin v3: the live list

**This list is updated in the same commit as the work it describes, every time, with no
exceptions.** A check that reads `git diff` is blind to the files a task creates, so stage before you check: that recipe was in every brief of 2026-09-13 and passed a new module carrying two em-dashes, which the implementer caught and the recipe did not. A session that ends without updating it has not finished. States: `open`,
`in progress`, `done <commit>`, `blocked <why>`. `[-]` means the line's remaining work is carried by a spec's tasks.md where it is marked BLOCKED or DEFERRED, and nothing in it is claimed done. Numbers refer to sections of
`specs/2026-09-01-tervin-v3-glow-design.md`.

Last updated: 2026-09-14, by the session that landed phase 3 task 6, the six spec commands and the Specs surface that reads them, and then its two fix rounds. Round 2 was one finding: the save's temporary path was minted inside the write, so the exclusive create that is the real guarantee could be deleted with every test still passing, because the planted-link test aims at a name the uuid means the save never touches. The path is a parameter now and the two defences have one test each. Round 1 was eight findings, five high, one the controller's and seven from an adversarial Codex read: eight findings, five high, one the controller's and seven from an adversarial Codex read. Four rulings came with it. **R16**: a board row's identity is the project root and the slug together and never the id in the frontmatter, because `paths::board_db()` is one file for the whole machine and two projects that each hold a `design.md` were one Spec. That is `tervin-work` schema 2 with the crate's first real `UPGRADES` entry, which is also the real second step its migration test could previously only simulate. **R17**: an approval binds to the digest of the text that was displayed, using `block_engine::run::spec_hash`, the same function `runs.spec_hash` is computed with. **R18**: a save takes the approval off durably before it replaces the file, so a replacement document can never sit under an approval nobody gave it. **R19**: every read path carries the same bound and the same regular-file check, and one snapshot feeds the parse, the editor and the digest. Three path defects went with them: a save followed a symlink planted at its own predictable temporary name, skipped its destination check entirely when the file did not exist, and followed `.tervin/specs` itself being a link out of the project. Before that, 2026-09-13, by the session that answered the five findings of an adversarial review of the 2d branch and the four things that review and its measurements uncovered; the 2d section below carries them. Before that, 2026-09-07, by the session that landed the four open items the 2d measurements left (the well-floor case, the burst bound, the cluster's elision order, the timings re-taken on an unlocked screen), the third card-less Block in both forms, the e2e-feature guard and the comparison narrative, all on `v3-phase-2d`; the 2d section below carries them. Before that, 2026-09-06, by the session that gave Warden a picture of this tree; the Warden section below is that work, and everything above it is unchanged from 2026-09-03, after phase 2b's five tasks and their fix rounds: the shell is the design's. A 56px command bar with the wordmark, the tab row over the five and the design's own right cluster; a rail of twelve down the left at 64 or 220; the surface area between them; the status bar under the Terminal well; and toasts where the notice rail was. The footer dock, the status rail, the notice rail, the workspace frame and the application menu are deleted, the window minimum is the design's 1280 by 760, and Board is the surface the app opens on. `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/COMPONENTS.md` and `docs/ACCESSIBILITY.md` say what shipped. Four of the twelve surfaces are still not written and each says so on its own face; 2c re-composes the eight that are out of the Glow components.

Ten decisions are recorded rather than open. Glow's `panel2` is `#0E0F16`, a recess between the page and the panel, and not the `#171922` the task brief named, because that value made the status rail the brightest surface Glow writes and `never_makes_the_floor_the_brightest_surface_any_chrome_paints` forbids it; the reasoning is in `themes.ts` beside the token. `--statusrail-h` is 42 rather than the brief's 40, because the arithmetic the brief carried assumed a 3px dock padding and `.dock` declares `--sp-1`, which is 4. `--text-title` stays at 16, a rung the Glow scale does not name, because its three readers have no rung the design chose to move to and phase 2c owns them. `--h-56` is the top bar's own height, `--topbar-h: var(--h-56)`, after the first form of that commit defined the rung with no reader at all. `design/live.ts`'s `GRADIENT_AT_REST_SELECTORS` gained `.glow-bar-fill`, so a criteria meter carries the gradient at rest: it is what the element is, a proportion, in the way a primary button's fill is what that button is, and the list buys paint and never movement because `motion.test.ts` deliberately does not read it. `docs/INDICATION.md` §8 narrowed from "no progress bar, anywhere" to "none over work in flight" and names two exemptions per attribute, the criteria meter and the run timeline's slider value. The Glow pill's fill is 7.8% and not the 14% the task brief read off `#22D3EE14`: the trailing byte of an eight-digit hex is alpha, `0x14` is 20 of 255, and the design file wins on pixels. The graph node's active ring stays flat while its bloom is drawn, because `stroke` takes a paint and a CSS gradient is not one, and a `box-shadow` on a circle is a glowing square, so the bloom is a `drop-shadow` at the design's own 10px and alpha rather than one of the three glow tokens. The toast reads `lib/dwell.ts`, the notice rail's own rule moved out of `App.tsx`, so the product has one answer to how long a sentence it raised by itself stays: derived from the words with a 5s floor, where the design's toast says a flat 4. And the em-dash sweep was scoped rather than run whole: the census under `ui/src`, `crates` and `tests` is 10,540 lines in 545 files, almost all of it comment prose in crates this phase never opened, so what task 6 removed is the set the reviews named and no line this phase added carries one.

Seven more decisions were recorded in 2b rather than left open. `deferralTarget`'s basis moved to the inspector's arm: its `inspectorForceClosed` gate was a proxy for `NARROW`, `NARROW` is gone, and the queue's arm now rests on the fact it always really had, that the queue is mounted on Agents and nowhere else. The toast host carries the notice rail's own growth bound, `max-height: 25vh` with `overflow-y: auto`, because a stack anchored to the bottom of the window grows upward and rows past the top of it are unreachable by anything at all. The waiting chip is retired rather than moved: its count is the bell's badge and its sentence is the top bar's live region, which never moved, and two amber counts in one bar would be two answers to one question. The wordmark ships with its near-black ground keyed out and no blend mode, and **under Paper it draws pale**, because the art is light-on-dark and a Paper export is a design asset this tree does not have. The mark's one call site is the identity menu's footer at 16, because the lockup is the wordmark image alone as the design's own header is, and that image already has the T in it. The twelve e2e visual baselines were deleted rather than re-recorded: every one pictured a band this shell no longer draws, six of them at a width the window no longer permits, and re-recording needs a built window under WebDriver, so **2d records them at 1280 and 1440** in the measured run that needs one anyway. And the top bar's control count in `tests/e2e/visual.e2e.ts` is **eleven derived from what `shell/TopBar.tsx` renders**, not eleven observed; the comment says so at the line and it fails legibly the first time the harness runs.

**Two defects the 2a preview showed are older than this phase, and 2b answered one of them.** The console error `undefined is not an object (evaluating 'this._renderer.value.dimensions')` is xterm's own, named and caught in `TerminalPane.tsx`'s `safeFit` since the first commit in this repository; it belongs to **2d**, which replaces the renderer ladder and takes xterm to 6.0. A `<button>` nested in a `<button>` was reported in the running window at `012d336` and was not reproducible from the suite. It belonged to **2b**, which replaced the furniture that drew it, and 2b's answer is now a test rather than a memory: `nests_no_control_inside_another_control_on_any_surface` in `accessibility.dom.test.tsx` walks the whole document on each of the twelve surfaces, finds none, and counts what it walked against a floor of 100 so an empty answer cannot come of a shell that failed to mount. 459 is what one run counted, not what the test asserts: a floor well under the count the twelve surfaces draw fails on a broken walk rather than on a surface losing a control. Neither defect was a Glow component.

**The pixel authority arrived on 2026-09-02** under `specs/assets/claude-design/`: `Components.dc.html` is the component sheet of design update 3 section 1, `Tervin.dc.html` is the five-surface redesign with the launch modal, palette, dock and toasts, `tervin-logo.png` is the wordmark it draws, and `support.js` is the canvas runtime the two files render through (generated, not a design). Per spec section 1 those two files now win on pixels; the specification wins on facts. The Nocturne bundle in the same project is a different design system and is not imported.

## 2026-11-03: the factory plan

Phases 4-8, the design parity remainder, Muse as a third host, routing between hosts, the
owner's tools and Tervin as the factory surface are now 33 spec-kit specs under `specs/`, each
verified against the tree and the design on 2026-11-04, with the waves, leads and owner decisions
in `plans/2026-11-03-v3-factory-plan.md`, the evidence in `../research/2026-11-03-factory/`, and
one GitHub issue each (#96-#121, #123-#129) under the umbrella #122. The phase sections below stay the record of what
landed; a spec's issue is where its work is tracked from here.

On 2026-11-05 specs 027 to 033 gained spec-kit `plan.md`, `research.md`, `data-model.md`,
`contracts/`, `quickstart.md` and `tasks.md`, and four slices landed, uncommitted, each marked in
its own `tasks.md`:

- [x] 033 US1: an ACP agent that answers any protocol version but 1, or none, is disconnected before
  a session, and no request it sends before the version is agreed is acted on; the session records
  the agreed version and Tervin's first answer. Reviewed adversarially by Codex; its five findings
  are fixed and recorded in `specs/033-protocol-currency/research.md`.
- [x] 033 US4, the dual-era half: `tervin mcp` answers MCP 2026-07-28 requests (`_meta` version,
  `server/discover`, `resultType`, a one-minute `ttlMs` and `cacheScope: private` on the tool list,
  `-32022` with both lists, no modern `ping`) and keeps 2025-06-18 for `initialize`, in one process;
  the last client's version is kept under `protocol.seen.tervin-mcp`. `tests/mcp_wire.rs` drives the
  real binary. No modern MCP client was run against it. MRTR landed later, below.
- [x] 033 US5, the parse: `agent-runtime/src/acp/registry.rs` reads the ACP registry index from a
  copy taken 2026-11-15, keeps unknown distribution kinds and entries missing fields, and fetches
  nothing. The fetch and the picker landed later, below.
- [x] 033 US5, the read and the picker (2026-12-22, #129): Settings, Agents reads the ACP registry on the press of
  the button that names the host, one bounded `GET` with no proxy, redirect or retry, and choosing an entry fills the Add
  form at most. Tested against a hand-written local server; the real registry was not read by Tervin, and no listed agent
  was run. US3.1's Unverified row waits with US3.
- [x] 033 US4, MRTR (2026-12-22, #129): before `tervin mcp` records a note's proposal, a 2026-07-28 client that
  declares form elicitation is sent the note's words to put to its user, and accept, decline or cancel comes back on a
  state sealed by that process, good for five minutes and one answer. A person still approves the note in Tervin, and
  the Ledger says the client confirmed, never a person. Driven over the real binary's stdio; no real MCP client was run.
- [x] 033 FR-007: Gemini is started with `--acp`, and the Claude bridge is looked for as
  `claude-agent-acp` and hinted as `@agentclientprotocol/claude-agent-acp`, both held against the
  registry copy. Neither agent was run.
- [x] 033 T068, an ACP 1 defect the ACP 2 reviews found: an approval or refusal now selects only the
  once-only option of exactly that kind. A missing kind was read as `allow_once`, and with no once-only
  option the adapter fell back to a standing one, so a person's one-time approval could be sent as
  `allow_always`. Now such a request is cancelled and recorded as a denial that says why. Fake agent
  over a real pipe; not seen against a real agent.
- [x] 033 T069, the second ACP 1 defect the ACP 2 reviews found: a request nobody answered was drawn
  on the timeline as `permission.denied`, a refusal nobody gave, while the arbiter's own audit and
  ledger rows called it unanswered. Now the permission request, the hosted write and the hosted
  command each record no decision and note that nobody answered and what Tervin sent or did not do;
  the agent is refused exactly as before. Since code review round 1, the permission request's note
  says "sent" only after the write succeeded, and says Tervin could not deliver its answer when the
  agent had stopped reading. Fake agent over a real pipe.
- [x] 033 T066: an ACP agent added in Settings and launched in the same app session ran with its
  arguments twice, because Add put them on both the adapter's spec and the profile. The spec now
  carries none; a real ACP agent over pipes records being started with each argument once, added
  through Add's own body and launched through the Thread's own assembly.
- [x] 033 T070 (#213, code review round 1's P1): startup rebuilt only the built-in agents, so an
  agent added in Settings could not launch after a restart, and one added under a built-in's id
  (round 1's "Gemini") launched as the built-in with `--acp` twice. Startup now rebuilds each added
  agent from its saved profile through Add's construction; a profile on a built-in ACP adapter's id
  that runs a program other than that adapter's own is refused before anything starts, whatever
  its name; one that runs the built-in's own program (`binary = "gemini"`) launches through it; and
  Add refuses a built-in's name. A profile's binary is read once, trimmed, when the profile is
  read or saved from Settings, and a blank one on a built-in ACP id is that built-in's own program,
  so the check, the Thread and the Task read one value (code review rounds 3 to 5). Real `AppState` over a saved
  `agents.toml` and a real ACP agent over pipes. A profile added to the file while Tervin runs
  still needs a restart.
- [x] 033 US2 and US3 (2026-12-30, #843): ACP 2 sessions, and a switch from version 1 to 2 that a person confirms for one
  profile. They were deferred on 2026-11-16 because ACP 2 was a draft and no agent spoke it; the owner asked for them
  anyway. Re-read at schema 2.0.0-beta.9 (`plan.md`, "Re-read and re-plan, 2026-12-30") and driven over a real pipe by an agent on the
  official SDK 2.16.1. Not observed: any vendor's agent on ACP 2, and the Settings rows in a running window.
- [x] 033's other tasks, in `specs/033-protocol-currency/tasks.md`. 033 keeps two ACP 1 defects the reviews found (T068, an option with no
  kind or a standing kind is never selected; T069, an unanswered request is not recorded as a denial), T066 (Add passed
  an agent's arguments twice), T070 (an added agent after a restart) and T063. T049 to T052 landed on 2026-12-22, above.
  Counts on 2026-11-16 (033 T063) on `8b22ee17`'s code, which holds T068, T069 and T066 (after it,
  one unused import dropped from T066's test, rechecked with clippy and the test, and documents):
  `cargo test --workspace --no-fail-fast` 2,871 passed, 0 failed in 97 test binaries; Vitest 5,501
  passed in 386 files, none timed out; `pnpm lint` and `pnpm typecheck` exit 0; clippy exit 0 with
  cargo 1.100.0's manifest warnings only. `cargo fmt --all --check` differs in
  `crates/tervin-core/src/ids.rs` and `work.rs`, untouched by 033: the installed rustfmt splits the
  `define_id!` arguments. The NUL sweep found only `ui/src/lib/markdown.test.ts`.
  Counts on 2026-11-17 on `1310cc8d`, after code review round 1's three fixes: `cargo test --workspace
  --no-fail-fast` ran 2,875 tests in 98 test binaries: 2,874 passed, 1 failed. The failure is issue #215, the Muse test
  `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide`, untouched by this
  round: it reads the bridge as Partial straight after launch, which an Allow arbiter can already
  have raised. Alone, its binary passed 40 of 40 and the test 5 of 5. Vitest 5,501 passed in 386
  files, none timed out; `pnpm lint`, `pnpm typecheck` and clippy with `-D warnings` exit 0.
  Counts on 2026-11-17 on `8368de0c`, after code review round 2's fixes: `cargo test --workspace
  --no-fail-fast` ran 2,877 tests in 98 test binaries: 2,877 passed, 0 failed (#215 passed this time).
  Vitest 5,501 passed in 386 files, none timed out; `pnpm lint` and `pnpm typecheck` exit 0; clippy
  with `-D warnings` and `cargo fmt --check` exit 0 on `tervin-app`, the one crate changed.
- [x] 029 US1, the fail-closed half: Tervin's Claude hook carries `"onFailure": "block"` when the
  binary being launched is 2.1.295 or later, observed live on 2.1.318. The 60 s hold is not landed.
- [x] 027 US1: a new Codex Thread is held open over `codex app-server`, declining every approval until
  the gate is wired, and falls back to `exec` only when `initialize` goes unanswered. The handshake
  was observed live against codex-cli 0.163.0. The gate's plan is `specs/027-codex-app-server/review-gate.md`.
- [x] A shipped defect in Tervin Rules, found while reviewing 027's gate: a command behind a wrapper
  (`bash -c`, `env`, `nohup`, `timeout`, `xargs`, `find -exec`, `eval`, a loop body) was rated by
  the wrapper, so `bash -c "rm -rf ~/Documents"` was Low for every agent. The classifier now reads
  through wrappers, rates what it cannot read High, and policy allow and program rules see the
  wrapped commands. Two adversarial Codex reviews; plan and findings in
  `plans/2026-11-05-wrapper-classification.md`.
- [x] 027 US2, the commands-only Codex gate: each command Codex asks to run outside its sandbox goes
  to a person on the sheet, once (`Answering::HumanOnce`, its own reviewed plan in
  `plans/2026-11-05-human-once.md`); file changes, network access and wider grants are declined.
  Four rounds of adversarial review; observed live on codex-cli 0.163.0 declining a real request.
- [x] 029 US1, the hold: a Claude tool call is held for a person for about a minute on 2.1.295 or later
  (a few seconds before), and the UI says the call is denied when the hold runs out, which it always
  was; it had said "proceeds".
- [x] 029 re-plan, 2026-11-16 (`wave-3-host-hooks`): the hosts here (claude 2.1.325, codex 0.169.0,
  muse 1.4.20; no Gemini, Cursor, Factory or Windsurf CLI) observed without a model turn and recorded
  verbatim in `specs/029-host-hooks/research.md` R13; the Codex and Muse `-c hooks` probes (T047,
  T053); US1's remaining tests and the comments that still described only the older runtime (T006,
  T009, T014). Obsolete: T008, T011.
- [x] 029 after review round 3's GO, 2026-11-16 (`wave-3-host-hooks`): T001b recorded live (research
  R14), including Tervin's own six-event file under claude 2.1.325, from which five events reached
  the server; the six-event registration from 2.1.325, dispatch before arbitration and typed replies
  the client checks, writing no stdout on any event (T003, T004, T015, T016, T020);
  `PermissionRequest` observed and never answered; one subagent record between the hook and the
  stream (T017, T022, T024 live); a hook that timed out under `onFailure: "block"` credited to
  Claude Code (T061, `UserPromptSubmit` only); `init.plugins` read (T042, T043); the hook list drawn
  from the fired set, with the count neutral (T019, T023).
- [ ] 029, what is left at 2026-12-22: T027 to T030 on owner questions Q1 and Q7, and Q5 (what to
  say about plugins), the owner's too. T021, T025, T026 and T059 are built. A `PermissionRequest`
  veto (T018) has nothing left to gain since #201 and is the coordinator's to close; US3, US5, US6,
  review-gate D7, the Ledger row (T044 to T046, owner question Q2) and T062 are the follow-up
  spec's, which is not numbered yet.
- [x] 001, wave 4 (`wave-4-001-factory`, 2026-11-19): the spec-kit reader,
  `block-engine/src/speckit.rs` (T004, T005, T008), handed text and scanned by
  `no_route_here_writes_or_runs_anything`, with a test that parses every `specs/NNN-*/` in this tree
  and hashes it unchanged; and `ledger.rs`'s header, which said "two moments" while four write a
  Run, corrected against every `append_run` call site. No production route reads the parser yet.
- [ ] 001, what is left. Three read-only review rounds on the board table, the dependency guard,
  the spec-kit listing and import, `task_file`, the launch's `SPECIFY_*` variables and the gate
  runner did not converge, and each was taken out rather than given more mechanism: every one is
  DEFERRED in `specs/001-factory-pipeline/tasks.md` with its finding, and `review-gate.md`'s
  revision 3 and its round 3 table are where a next attempt starts. Pre-existing defects the
  rounds found are #245 (`read_snapshot` checks a name, then reads a path), #246
  (`replace_beside` has no compare-and-replace) and #252 (`workspace_dir`'s walker opens its root
  by absolute path). Not observed: nothing was drawn, so nothing was looked at in the window.
- [-] 032 (open questions and the decision record), in progress 2026-12-18 (`feat-decisions-032`):
  US1 is built. A Resolve writes one `decisions` row (board schema 16) bound to the digest of the
  file shown, takes the Spec's approval off in the same transaction and refuses a second answer;
  a question written twice in one Spec is not answered until reworded (#250, the owner's). The
  Specs row, the Board card ("N open questions on <slug>", Clarifying, no agent run) and the
  blocking finding count by one rule, and a launch prompt lists the decisions on its Task and
  Spec. US3: an Orbit run's pending question is answered on its Agents card through `orbit decide`
  (answer on stdin, recorded once after exit 0). US2 (`feat-decisions-032c`, 2026-12-22): a spec-kit marker
  is answered in the Specs view, stays open on the row, the card and the launch until Save writes it
  into `spec.md`'s Clarifications, and a refused Save says why beside it. US4 (`clarify-849`, 2026-12-23):
  "Clarify this spec" asks a read-only Claude Code or Codex what a feature leaves open, claiming no
  Task, which is recommended and **not confirmed by the owner**; no real agent has been asked. US5 (`agent-questions-032`,
  2026-12-31): a question Muse asks is answered on its card and kept as one `agent` decision after Muse accepted it; no
  real Muse question was answered this way. Utopia and Stint are not wanted. The Decided section is built to decision 3's recommendation, which the
  owner has not confirmed. The rest is carried by
  `specs/032-decisions/tasks.md`. Not observed in the real window.
- [x] 028 T004: a handoff packet gave each command its predecessor's output, because every adapter
  emits output before completion. Output now stays with the command that produced it.
- [x] 028, three more shipped handoff defects found by its plan's review: a `## Refused actions` line in
  a task came back as a recorded refusal; a thirteenth, failing test was cut from the packet; a derived
  exit code read as observed. All fixed with tests; the MVP itself waits on the review's amendments.
- [x] 028 stage 1, Tervin owns a prepared packet (`plans/2026-11-07-028-stage1-snapshots.md`): a
  snapshot under 128 random bits, single use, at most eight, removed with its Thread under one lock;
  the packet cut to 2,000 tokens in a named order with every loss in `cut`; a carried history never
  cut and refused over 8,000 characters; `handoff.received` in the vocabulary. Two review rounds.
- [x] 028 stage 2, `thread_handoff_send` (`plans/2026-11-07-028-stage2-send.md`): the exact bytes over
  `send_input`, a receipt only for `handed_over: true`, the packet back only on `NotSent` and only if
  its Thread was not forgotten meanwhile; `thread_start` split so the handoff launches with no prompt.
  The Codex app-server's turn claim made atomic and cancellation-safe on the way.
- [x] 028 stage 3, read-back trusts only the receipt (`plans/2026-11-07-028-stage3-readback.md`): the
  next packet and the timeline say "a packet Tervin built" only of the prompt a `handoff.received`
  names; forged lines, hashes, pane prompts and identical repeats earn nothing.
- [x] 028 stage 4, the handoff window (`plans/2026-11-07-028-stage4-modal.md`): Hand off opens the whole
  packet beside its record, the estimate and the cuts, sends through `threadHandoffSend` and nothing
  else, keeps the text after a failure and says what each answer means. Spec 028's handoff send is
  built; US2's test lines and observers, US4's foreign packets and the Fleet edge remain.
- [x] 028 stage 5, every test line says who saw it (`plans/2026-11-08-028-stage5-observers.md`): a
  line says "observed by Tervin in Block <id>" only where Tervin spawned the process for an ACP agent,
  waited on it and read its exit and whole output; every other line says whose account it is. Codex
  now reports test results too. US4's foreign packets and the Fleet edge remain.
- [x] 028 stage 6, the `## Packet` line: a packet ends with "Format tervin.handoff/2. Built by
  Tervin from Thread … at …", never cut and counted in the estimate, at the time its receipt
  records; read back for the format only, and an unknown format is read as v1 and said.
- [x] 028 stage 7, US4's Stint packets: `ContextBundle::from_stint` reads a `stint.handoff/1`
  packet, checking the fields it reads against Stint's schema vendored at 9a72d30, checks its hash
  in Stint's canonical form, draws its
  verification as Stint's daemon's and its rules as no gate of Tervin's; a pasted Stint rendering
  is a prompt. No caller until spec 025's route. The Orbit report (T043) is built and goes into
  the next launch after a Send back; its fixture is not a recorded run. The Fleet edge remains.
- [x] 028 US3 on Tervin's own packets (`feat-handoff-packet`): **Left out** names each step begun
  and never ended and the lines a person types, **Ask of next** is proposed and the person's to
  rewrite, a blank one refused; a handoff that reached an agent is a Run (the ledger's ninth
  moment) naming both Threads and the sha256 of the bytes sent, whose trace draws a `handoff` row.
  The packet, its receipt and that Run are 028's; a Task's card proposes a handoff and a person
  launches it (012 T025 to T029, 2026-12-22). `handoff.sent` and the packet digest stay superseded by the receipt.
- [ ] 006, after three review rounds (`wave-4-006-rules-editing`, 2026-11-19), all NO-GO. Shipped:
  `ApprovalOutcome::AddRule` deleted (round 3 held it), the classifier's allow reason no longer
  calling a Moderate line "low risk", and the ctl refusal no longer recommending an allow rule. **No
  rule editor ships**: an in-memory deny-rule editor was built after round 3 and reverted
  (`c19d2f30`) because no round returned GO for it; a fourth round is the owner's decision.
  Persistence, "Try a command" (US2) and a repository's `.tervin/policy.yaml` (US3, which waits on a
  rule scoped to a place) are deferred. Pre-existing defects filed: #260 (banner and menu bar approve
  a multi-line action after showing its first line), #261 (`settings_set` writes any key).
  `specs/006-rules-editing/tasks.md` says task by task.

## Phase 1: deletions and the private repo (spec 12)

Phase 1 verified 2026-09-02: `cargo test --workspace --no-fail-fast` reported 1973 passed, 0 failed, 0 ignored over 75 `test result` lines; `pnpm exec vitest run` reported "Test Files  282 passed (282)", "Tests  3874 passed (3874)"; typecheck clean, clippy clean, fmt clean. `docs/test-counts.json` records both halves.

- [x] Repository made private. done, 2026-09-01, `gh repo edit`.
- [x] Homebrew distribution, release and pages pipelines, site, installer, `ci.autotag` test, the version anchor moved to Cargo.toml, six notices reworded. done, 2026-09-01, "The distribution surface goes".
- [x] Onboarding flow and its IPC. done, 2026-09-02, "The onboarding flow goes, and first run is an ordinary launch".
- [x] Remote integration installer and the consent-exception paragraph in CLAUDE.md. done, 2026-09-02, "The remote installer goes, and the consent rule names one exception".
- [x] Update checking and the AppMenu row. done, 2026-09-02, "Update checking goes, and the network table has six rows".
- [x] First-run capability disclosure paths in `disclosure.ts`. done, 2026-09-02, with the onboarding commit: `disclosure.ts` held no first-run path, only the level vocabulary the rail and Settings read; the one first-run note was inside `Onboarding.tsx` and went with it.
- [x] Theme import from terminals and images. done, 2026-09-02, "Theme import from terminals and images goes, and the palette reader with it".
- [x] Unicode picker and `unicode-table.ts`. done, 2026-09-02, "The Unicode picker goes".
- [x] Serial port paths in `session-manager`. done, 2026-09-02, "Serial ports and zellij go, and tmux keeps the multiplexer row".
- [x] zellij integration and its palette rows and CLAUDE.md paragraph. done, 2026-09-02, same commit.
- [x] `ROADMAP.md` marked superseded by this specification. done, 2026-09-02, "ROADMAP.md says it is superseded".

## Phase 2: the design system and the shell (spec 4, 5, 11, 15)

Phase 2 runs as four parts, each with its own plan under `plans/`, each executed task by task with a review per task and a whole-branch review at the end, all on the branch `v3-phase-2`.

### 2a: the design system (plan `2026-09-02-v3-phase-2a-design-system.md`)

The tokens, the three chromes with Glow as the default, one geometry, the motion table, and the Glow component library with a test per state. Nothing here is mounted on a surface: the app shows Glow's colours on the old furniture until 2b.

Phase 2a verified 2026-09-02: `cargo test --workspace --no-fail-fast` reported 1973 passed, 0 failed, 0 ignored over 75 `test result` lines, which is the Rust floor to the test and the binary, since nothing under `crates/` changed in this phase and the run is the claim rather than a check of a change; `pnpm exec vitest run` reported "Test Files  310 passed (310)", "Tests  4257 passed (4257)", 383 above the recorded floor, and `docs/test-counts.json` was re-recorded with it; `pnpm typecheck` clean over both projects; `cargo clippy --workspace --all-targets` clean, no warning and no error; `cargo fmt --check` clean; `pnpm lint` reported 0 errors and the three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; the twelve document readers, `docs.claudemd`, `docs.readme`, `docs-consistency`, `docs.evidence`, `docs.chords`, `docs.security`, `docs.cratemap`, `docs.citations`, `docs.references`, `design-doc`, `emdash` and `prose`, reported 113 passed over 12 files against the rewritten documents; the NUL-byte sweep named only `ui/src/lib/markdown.test.ts`, which is the deliberate case. Nothing was rendered: no claim about a pixel, a resolved colour or a duration on screen has been observed in this phase, which the task reports state per task.

The whole-branch review then found seventeen things to fix and one commit landed all of them, "The documents describe the tree that shipped, every chrome is asserted, and the stop rule reaches a descendant". Re-verified 2026-09-02: `pnpm exec vitest run` reported "Test Files  310 passed (310)", "Tests  4303 passed (4303)", 46 more than the phase left, and `docs/test-counts.json` was re-recorded at that number; `pnpm typecheck` clean over both projects; `pnpm lint` reported 0 errors and the same three pre-existing `exhaustive-deps` warnings; and the em-dash count over every added line of `git diff ad2c5a8` was 0. No Rust changed, so no cargo command was run and the Rust figures above are the phase's, not this commit's. The defect worth naming is the third one: the reduced-motion block stopped a live element and not the loop on its child, and both scans called it stopped because both paired a loop with a stop by substring. `base.css` now writes each state as `S` and as `S *`, `design/live.ts` owns the matcher both scans ask, and `accessibility.dom.test.tsx` mounts a live pill to check it. Still nothing rendered.

- [x] `ChromeTokens` superset with glass, gradient, glow, scrim, diff, role colours, elevations, radii. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] Glow component library in `ui/src/design/glow/`, every component of spec 4.2 in every state of the matrix, one dom test each. done, 2026-09-02, "The Glow composites: select, modal, toast, table, tabs, rail, top bar, stat chip, graph, timeline, chart and diff". Two commits: task 4 landed `glow.css`, the icon set, the sparkline port and twelve primitives, in "The Glow primitives: twelve components, each with every state and a test of it"; task 5 landed the twelve composites, the toast store slice in `ui/src/lib/toasts.ts`, and `dagre` as the one dependency the plan adds. Six decisions were recorded rather than left open. `design/live.ts`'s `GRADIENT_AT_REST_SELECTORS` gained `.glow-bar-fill` as a third entry, argued there, and the run timeline's elapsed portion wears that class rather than the list gaining a fourth. `docs/INDICATION.md` §8's "no progress bar, anywhere" narrowed to "over work in flight" and now names two exemptions per attribute: `Bar`, and `Timeline`'s slider value, which is a position the reader set rather than a claim about work. The helper module is `sparkline-path.ts` rather than the brief's `sparkline.ts`, because on a case-insensitive filesystem `./Sparkline` resolves it before `Sparkline.tsx`. `design/overlays.test.ts` now names two overlay cards rather than counting one, because the Glow modal is the vocabulary that replaces `.overlay-surface` and both stand until the last legacy dialog moves. The graph node's spring is a `cubic-bezier` that overshoots once, because CSS has no spring and the design's damping figure has no CSS form. And the toast reads `lib/dwell.ts`, which is the notice rail's own rule moved out of `App.tsx`, so the product has one answer to how long a sentence it raised by itself stays: derived from the words with a 5s floor, where the design's toast says a flat 4.
- [x] Glow chrome in `themes.ts`, default; Paper and Graphite set the new tokens to none. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] `chrome.test.ts` live-state clause; `design-doc.test.ts` third column; DESIGN.md colour table. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] Six control heights, five radii and the Glow type scale, shared by the three chromes. done, 2026-09-02, "One geometry for three chromes: six heights, five radii, the Glow type scale".
- [x] `motion.test.ts` rewritten per spec 4.3; DESIGN.md Interaction table. done, 2026-09-02, "Motion is a table with a 400ms ceiling, and a loop runs only on something live".

### 2b: the shell (plan `2026-09-02-v3-phase-2b-shell.md`)

Twelve surfaces in one list drawn as a tab row and a rail, the 56px top bar with the mark and the right cluster, toasts in place of the notice rail, the status bar under the well, the dock and the workspace frame gone, Board as home. The first commit where the app looks like the design.

Phase 2b verified 2026-09-03: `cargo test --workspace --no-fail-fast` reported 1976 passed, 0 failed, 0 ignored over 75 `test result` lines, which is a check of a change rather than a floor to the test, since `git-service/src/identity.rs` and the `git_identity` command landed in this phase; `pnpm exec vitest run --maxWorkers=4` reported "Test Files  317 passed (317)" and "Tests  4429 passed (4429)", and `docs/test-counts.json` was re-recorded at both halves, the UI floor rising by 1 and the Rust floor unchanged; `pnpm typecheck` clean over both projects; `cargo clippy --workspace --all-targets` clean, no warning and no error; `cargo fmt --check` clean; `pnpm lint` reported 0 errors and the three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; the twelve document readers, `docs.claudemd`, `docs.readme`, `docs-consistency`, `docs.evidence`, `docs.chords`, `docs.security`, `docs.cratemap`, `docs.citations`, `docs.references`, `design-doc`, `emdash` and `prose`, reported 118 passed over 12 files against the rewritten documents; the NUL-byte sweep, run under `bash`, named only `ui/src/lib/markdown.test.ts`, which is the deliberate case.

The whole-branch review then found eleven things to fix and one commit landed all of them, "The sentences say what the shell does, the orphaned badge rule goes, and the sparkline takes the design's gradient". Re-verified 2026-09-06: `pnpm typecheck` clean over both projects; `pnpm exec vitest run --maxWorkers=4` reported "Test Files  317 passed (317)" and "Tests  4431 passed (4431)", 2 above what the phase left, and `docs/test-counts.json` was re-recorded at that number; `pnpm lint` reported 0 errors and the same three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; and the em-dash count over every added line of `git diff 8d97499` was 0. No Rust changed, so no cargo command was run and the Rust figures above are the phase's, not this commit's. Two of the eleven are worth naming. The band's docblock and its test both said the inspector toggle was the only control in a band that draws three, and the test passed because its fixture had no Thread and no way back, which is a claim that was never exercised rather than one that decayed. And the token sparkline was stroked flat on the argument that no chrome writes a gradient a stroke can read; the mark had already answered that with a `<linearGradient>` of two token stops, and the sparkline is drawn only while a running Thread reports tokens, so the blend is a state rather than decoration. Still nothing rendered.

**The suite was run whole twice at `--maxWorkers=4` and both runs were green over all 317 files**, which answers the one thing task 3's fix round left open: an un-parallelised recording run there reported a single failure that two later runs did not reproduce, and it did not reproduce here either. Nothing was loosened to get that answer, and no file is named as a flake to watch. What starves the suite is established rather than mysterious: task 4's three runs against a load average of 51 and 70 timed out workers at 416 to 921 seconds with no assertion failure, and every named file passed in milliseconds alone.

**`tests/e2e` was typechecked throughout 2b and never run.** It drives an assembled application through WebDriver and there is no built window here, so every claim in that lane is a compile and a reading rather than an observation, including the top bar's derived control count of eleven. `tests/e2e/baselines/` is empty and its README says what 2d records into it. Nothing in this phase was rendered: no claim about a pixel, a resolved colour or a duration on screen has been observed, with the single exception task 5 records, the 1024px icon and the two wordmark previews, which the controller and the implementer each opened.

- [x] `SURFACES` to twelve with the `tab` flag; tab row; rail with collapse; keymap chords. done. The list, the flag and the chords landed 2026-09-02, "Twelve surfaces in one list, and every chord and document that names them moves with it"; the frame that draws both renderings landed 2026-09-03, "The shell is a 56px bar, a rail of twelve and the surface, and the dock and the frame go". That commit is also where the footer dock, the status rail, the `.workspace-frame` and the notice rail were deleted, where the toast host was mounted, and where the window minimum became the design's 1280 by 760, which made `NARROW = 860` unreachable, so the two-column collapse it chose went with it rather than being kept as dead code.
- [x] Top bar: default agent and model chip, git chip, token sparkline, health dot, bell, identity. done, 2026-09-03, "The top bar's right cluster: what a launch will use, the branch, tokens where reported, the daemon's state, what is waiting, and who you are". Six components under `ui/src/shell/`, one Rust command (`git_identity` over `git-service/src/identity.rs`) and one store slice (`costSeries`, deltas bounded to sixty points). The waiting chip and the application menu went with the pre-v3 controls: the bell's badge is the count and the identity's menu holds `AppMenu`'s rows. `design/columns.test.ts` reversed the assertion it asked to be reversed: the design's 480px pill fits at 1440 now that the cluster's names elide. The design's amber *reconnecting* is not drawn: nothing in this tree observes a reconnection.
- [x] The mark: `Mark.tsx` from `assets/tervin-mark.svg`; app icons regenerated. done, 2026-09-03, "The mark is the two-bar T, and the app icons are regenerated from it". The two bars in the asset's own 64-unit box, filled with a `<linearGradient>` of `--tervin-role-coder` and `--tervin-accent` because an SVG fill cannot take `--tervin-gradient`'s string, and a blurred copy underneath whose opacity is two new chrome tokens: `--tervin-mark-glow` at 0.9 under Glow and 0 under the flat chromes, `--tervin-mark-glow-hover` at 1 and 0. Two rather than the one the plan named, because a literal `1` on the hover would light a glow under a chrome that has none. The text wordmark went for the design's `tervin-logo.png` at `--wordmark-h`, which took `.lockup`'s accent and its gap with it, and the icons were rendered through `qlmanage` and `sips` with the command recorded in `docs/DESIGN.md`. Fix round 1 landed the rest: the asset ships with its near-black ground keyed out, alpha from the brightest channel above a 24/255 floor and colour un-premultiplied against black, so it draws under every chrome with no blend mode, where `mix-blend-mode: lighten` had kept the page and lost the whole wordmark under Paper. **Under Paper it draws pale**, because the art is light-on-dark, and what would fix that is a Paper export from the design source that this tree does not have. The lockup is the image alone, as the design's header is, so the mark's one call site is the identity menu's footer at 16 beside the version; `mark.dom.test.tsx` binds the component to `assets/tervin-mark.svg` in both directions.
- [x] Status bar under the Terminal well: `ui/src/shell/StatusBar.tsx`, the pane's facts derived on render, a field with nothing behind it drawing no element. done, 2026-09-02, committed 2026-09-03, "The status bar under the well carries the pane's facts, and draws nothing it did not observe". Built before task 2 by the controller's ruling, so the rail and the dock drew the same facts until task 2 removed them; task 2 also gave the band the `contentinfo` landmark the rail carried, and made the thread-state field the route into the Thread the pane is running. Three of the design's fields are not drawn and each says why: the runtime and package-manager versions have no source in this tree, and CPU and RAM are phase 5's `system_load`. The isolation indicator reads `Worktree` from the Thread's placement, and nothing at all where the runtime reports working outside it.
- [x] `TasksSurface` retired: background tasks stay in the Deck, `.tervin/` workflows move to Board automation. done, 2026-09-02, "Twelve surfaces in one list, and every chord and document that names them moves with it".

### 2c: the surfaces (plan `2026-09-02-v3-phase-2c-surfaces.md`)

Every existing surface re-composed from the Glow components, one folder each, and the code split measured.

- [x] One clock in `ui/src/lib/time.ts` and one change marker in `ui/src/lib/changekind.ts`, where there were six formatters and three tables. done, 2026-09-06, "One clock and one change marker, where there were six and three" (implemented by Codex from the controller's brief, reviewed and integrated by the controller).
- [x] Every existing surface re-composed from the Glow components, one folder each under `ui/src/surfaces/`. done 2026-09-06: Review landed 2026-09-06, "Review is a tab row over the Changes tab, and its rules live in one hook", and Ledger the same day, "Ledger is a Table under its seal, and its wording test is unchanged" (both Codex, from the controller's briefs), and Settings the same day in three commits ending "The controls in Settings are Glow's, and the derivations are the hook's" (Opus; its first round ported the shell controls and the fix round converted them); History and Debug the same day, "History is a switch, chips and session panels over one hook" and "Debug is chips over a log Table and a diagnostics Panel, and its rules live in one hook" (both Codex, each with a fix commit after review); Terminal the same day, "Terminal is three columns: Threads, the well, and the dock" (Opus, with a fix commit after review and one integration commit); Agents the same day, "Agents is an inbox over a table, and a deadline is a kind" (Opus, with a fix commit after review, one integration commit and a correction to the reachable test the rebase had broken, 3fde5af). What the seven replaced stays on disk until the retirement task below.
- [x] Code-split surfaces with `React.lazy`; bundle evaluation measured before and after. done, 2026-09-06, "Surfaces load when opened, and the bundle's first evaluation is measured" (Opus). Seven modules behind `import()` under one `Suspense` drawing `null`; first-load JavaScript 2,255,393 raw bytes to 2,026,955, with 236,765 in seven chunks fetched when a surface is opened. Those are `docs/PERFORMANCE.md`'s re-measured figures; the 2,078,179 and the six chunks this line used to carry were the pre-rebase reading, taken before the Agents landing added a seventh module. Two exceptions, each with its reason in `app.codesplit.test.ts`: the Terminal, which is never unmounted and is a sibling of the boundary rather than a child of it, and `UnbuiltSurface`, which draws the four unwritten surfaces and so has to be in the chunk that draws the first frame. Agents was a third until the rebase gave it a `ui/src/surfaces/` folder and an `import()` in the same step. The launch measurement is **not taken**: it needs the built window, and `docs/PERFORMANCE.md`'s new section says so where the row would be, for 2d's measured run.
- [x] Finding 1 (from the first rendered picture): the shell was 1620px wide at every window width and the timeline spilled past its track; fixed in "The shell is never wider than its window, and the bar gives way in the design's order" and "The timeline's playhead layer never leaves its track", measured by `tests/e2e/shell-width.e2e.ts`.
- [x] Retire the v2 surface vocabulary and settle the leftovers the per-surface reviews deferred. done, 2026-09-06, in three commits: "The old surface vocabulary is retired, and every reader has moved" (seven components deleted, `Surface.tsx` reduced to the two Specs still reads, the dim-control census widened to `surfaces/` and re-counted), "One Empty census, and one doc comment per Glow prop" (four conventions collapsed into one table and one matcher, eight prop tests added, and the deferred caps, the diff gutter, the table layout, the filter badge, the disclosures' `controls` and the one deadline module settled), and "The documents name where each retired rule went" (Opus).
- [x] The lint gate green again: eight react-hooks/exhaustive-deps warnings against a ceiling of four, none wanting a wider array. done 2026-09-06, "Eight warnings, four shapes: none of them wanted a wider array" (Sonnet).
- [x] The whole-branch review's seven findings: two tests' prose, the observed suffix into the Terminal hook, four documents describing the tree before the rebase, the Layout section naming `ui/src/surfaces`. done 2026-09-07, "Review's and Ledger's tests say it in sentences, and the observed suffix is the hook's" and "The documents describe this tree rather than the one before the rebase" (Opus).
- [x] Findings 2 to 6, from the first full e2e run under this shell (the Warden pipeline ran it): the dock's Live pill pulsing while nothing was in flight, the harness asking Escape to close a surface, the visual harness naming surfaces by copies, a restore counted before anybody looked at the well, a collapse claim printing pixels alone. done 2026-09-07, five commits from "The dock's Live pill is a mode, and only the fleet may make it pulse" to "Review round 1: the surface routes are derived, a binding has no window scope, inFlight is tested" (Opus). Both e2e cases that failed there are settled: the twelve visual baselines are recorded at `b9035c9` and `visual.e2e.ts` passes 8 of 8 against them. The well-floor case is settled at 509c5e7: the palette's card covers a v3 pane's whole well, so that frame locates the well and measures the card, and the bare frame still measures the well at 93.1% of its pixels.
- [x] The notice's Dismiss carries `data-testid="notice-dismiss"` again, the name two e2e helpers dismiss it by, lost when the notice became a Glow `Toast`. done 2026-09-07, "A notice's Dismiss carries the name the harness dismisses it by" (the controller).

### 2d: the terminal well (plan `2026-09-02-v3-phase-2d-terminal-well.md`)

xterm.js 6.0 and the renderer ladder, then the two forms of the Block well built and measured, and the owner choosing between them on the numbers.

**Where it stands, 2026-09-13 night.** The owner chose form A and Task 6 deleted form B, so every
task in this section is done but the Rust-owned grid, which was conditional on both forms failing the
look and is therefore closed by the choice rather than by work. The branch is `v3-phase-2d`.

**Three things wait on the owner and nothing else does.** Whether the glass panel's blur is built at
all, which three refusals already in the tree argue against; whether the cluster's elision order
stands as proposed; and when 2d merges, which decides where phase 3 branches from.

**In the worktree and not landed:** the pairing rebuilt on the note's design, two commits, green,
with a scoped Codex re-read running. Codex refused its first form with two high findings, one a
regression it introduced and one older than it, which is written up where that work is recorded.

- [x] xterm.js to 6.0; `renderer.ts` ladder becomes webgl then dom; addons re-pinned. done, 2026-09-07, "xterm.js 6.0, and the ladder is webgl then dom" (Opus). Six addons pinned exact at the versions published from the 6.0.0 tag, all six carrying its git head `f447274`; `@xterm/addon-canvas` removed because it published nothing from that tag and its last release declares xterm.js 5 as a peer, which is the whole reason the middle rung went. Three consequences no typecheck could name, each argued in the commit: `restoreScrollBarWidth` is dead because `FitAddon` reserves a fixed 14px now instead of measuring a `Viewport` that no longer exists, so the well is a pixel wider and the inspector's threshold moved 1112 to 1111; the well's background and its scrollbar moved from `.xterm-viewport` to the scrollable element that replaced it, taking four stylesheet rules with them into `toXtermTheme`; and a wheel now fires `onScroll` like the keyboard does, so the pane's second listener is gone and `a_wheel_scroll_reaches_the_strip_the_same_way_the_keyboard_does` drives a real wheel event where the old claim could only count listeners. `term.open` re-measured at five and twelve panes in `docs/PERFORMANCE.md`: 2.8 ms and 2.1 ms a pane, medians of five launches, so the growth the 5.5 row recorded is gone, and the section says the method cannot separate that from `openDetached`.
- [x] Terminal well form A: per-row bottom decorations, portal-hosted header per Block, cyan path decorations, glass panel around the well. done, 2026-09-07, "Form A: the well is a glass panel and each Block is a card drawn with decorations" (Opus). `ui/src/terminal/` is the whole of it, behind `appearance.wellForm`, whose two arms and default `"a"` land here so Task 4 adds an arm rather than a switch. Four claims settled against xterm 6.0.0's own source rather than against the research note's 5.5 reading: `registerDecoration` still refuses only a disposed marker and never the alternate screen; `BufferDecorationRenderer` now re-writes width, height and top on *every* refresh, which is #5088 and is what makes an accent bar sized in rows work at all where 5.5 would have frozen its first pixel height; the element is created lazily and only for a row inside the viewport, so a portal target is null until the Block has been on screen once; and `SortedList.insert` is batched behind a task now, which changes nothing a caller can see because every read flushes it. **The glass panel is the one thing in the line above that is not built, and the reason is three refusals already in the tree**: `app.zones.dom.test.tsx` walks the terminal stack's ancestors for `backdrop-filter` by name and asserts the stack carries no border, which is the v3 shell's own decision that the well *is* the surface; and `themes.ts` and `glow.css` both say blur over a flat background is invisible, which is what is behind that stack. A compositing pass per frame that shows nothing is decoration claiming a material, so the card's edge is its accent bar and its header's hairline instead, and Task 3's measurement (1) has nothing to time. Four well tokens added, pinned identically across the three chromes: `--tervin-well-card` at the design's own `#12131A`, green, red and the cyan a path is drawn in. Deviations, each argued at the line: the state is a dot and a word rather than Glow's `Pill`, which is `--h-20` in a row a little over eighteen pixels tall and chrome-coloured on a surface that may not read a chrome colour; the role avatar draws only for a Block a Thread ran, because nothing in the event vocabulary carries a role; and `handles.marks` keeps its name, because it is what the Block chords walk and must not go with whichever prototype loses.
- [x] Form A measurements into PERFORMANCE.md: blur frame cost under a streaming build; 10,000 per-row decorations and the `handles.marks` bound; translucent tint under glyphs; selection, copy, search and IME under the overlaid header; reflow churn; 60 fps of `yes` at twelve panes. done, 2026-09-07, "Form A measured: seven rows in PERFORMANCE.md" (Opus). `tests/e2e/well.e2e.ts` is the seven scenarios, `tests/e2e/well.ts` the arithmetic and the file layout, `well.test.ts` the 26 claims that hold them without a window. **Five rows taken, two written as not taken with the reason at the row.** The refresh walk is the finding the phase needs: `BufferDecorationRenderer` visits every decoration on the terminal on every rendered viewport change, on screen or not, and timed with two probe decorations bracketing that loop it costs 0.67 ms at the 2,988 elements 500 real Blocks produce, 1.02 at 4,988, 1.55 at 7,988 and **29.78 at 12,988**, which is a cliff every one of the three runs that reached it saw. So `MAX_ROW_TINTS` stays at 2,000: the shipped bound lands inside a frame with room to spare, 5,000 tints would cost two milliseconds of every frame, and ten thousand is out. The resident set went 346,016 KiB idle to 566,672 with 500 Blocks and 10,002 rows under them, and that figure does not separate the scrollback from the cards. Three observations beside the timings: the card's fill reaches the screen as `#12131A` under the glyphs and `allowTransparency` does **not** put a decoration element behind them; a column change costs 18 ms of xterm reflow and under a millisecond of path disposal; and the chevron takes a real click without starting a selection. **One defect found and not fixed here**: the marker the `block://started` handler registers lands after the command's output, so a fast command's header is drawn at the *end* of its Block, over the next prompt, which the two pictures in `tests/e2e/baselines/well/` show. **Two rows not taken, and the reason is the same machine state**: the screen was locked, WebKit paints nothing for such a window and served no animation frame at all, so row 6's frame-delta fraction has nothing to count and every timing above is a floor taken on frames the harness pumped through a queue it put in front of `requestAnimationFrame`. Row 1 is not taken because Task 2 did not build the glass panel and all 16 ancestors of the well answer `backdrop-filter: none`. The instrument was a temporary `window.__tervinWell` in `TerminalPane.tsx`, reverted; run against the tree as committed the spec records those rows as not taken and names it, which a green 7-passing run on the reverted build confirms.
- [x] Terminal well form B: one xterm instance per finished Block, live shell in the last; measured for mount cost, vi-mode scrollback, search, reattach replay, mid-Block TUI. done, 2026-09-07, "Form B: one instance per finished Block, the live shell last" (Opus). `ui/src/terminal/WellB.tsx` is the whole of it, behind the arm Task 2 left, and the header is form A's own `BlockHeader` drawn as an ordinary row on `--h-32` instead of portalled into an element xterm made. The rows are copied with `SerializeAddon`'s range, which 0.14.0 offers directly: `serialize({ range: { start, end } })` takes a marker or an absolute line at each end, both inclusive, and reads `buffer.normal` rather than the active buffer, with `excludeAltBuffer` keeping a `\x1b[?1049h` out of the answer and `excludeModes` keeping the live shell's bracketed-paste and mouse state out. **Nothing is removed from the live scrollback**, which is the phase's ruling, and it is why three of the four pane-spanning features cost this form nothing: vi-mode scrollback, the reattach replay and every cross-pane scan read the live terminal, which is unchanged. Search is the fourth and is the one that needed code: `searchInPane` runs the live addon and then every instance's own, because a match highlighted on rows the column has scrolled past is a search that answers yes and shows nothing. Two honest absences: a Block a full-screen program ran inside gets its header and a sentence rather than an empty terminal, because those rows were drawn on a buffer nothing copies from, and a Block still running gets no card at all. The instances ride the ladder rather than picking `dom` by hand, so the WebGL context per card is Task 5's to measure; they do not write the crash marker, because that key is one for the whole app and it is the pane's protocol. Bounds with their reasoning: `MAX_BLOCK_INSTANCES` 50 a pane and `MAX_INSTANCE_ROWS` 200, past which the card carries the rest of the Block in its own scrollback. Not measured and not rendered: `wellb.dom.test.tsx` drives real terminals in jsdom, which lays nothing out, so "collapsing takes no height" is the instance being gone from the document and disposed.
- [x] Form B's four measurements into PERFORMANCE.md, and both forms runnable from Settings so the owner can choose. done, 2026-09-07, "Form B measured, and both forms run from Settings for the owner to choose" (Opus). `tests/e2e/well.e2e.ts` gains a second `describe` beside form A's, so the two prototypes are read on one machine, on one commit, in one run, with the well put on form B by clicking the control the owner clicks. **All four rows taken.** A card's `term.open` is 14 ms at five cards and 24 at fifty against a pane's 2.8, the write drains in 41 to 208 ms, and a column of fifty takes 6.3 seconds of wall clock to build; `openDetached`, which the pane uses and a card does not, is named as the candidate for the gap and was not tested. **The WebGL context is the finding and it lands on the live terminal**: a card rides the same ladder a pane does, WebKit keeps a bounded number of contexts and drops the oldest, and by the second twelve-card population the *pane* had lost its own and fallen to the DOM renderer for good; at fifty cards roughly half the cards had lost theirs too, 19 to 24 loss events in one population. So `MAX_BLOCK_INSTANCES` at 50 is not what bounds this, a dozen cards is. The live terminal still holds every row, which the phase's ruling promised: the oldest of fifty Blocks is on lines 0 and 1 of a 983-line buffer and vi-mode walks 120 rows into it, while the card column's scroll does not move with the cursor. Search reaches every card and counts every row twice, 50 hits in the live terminal and 29 in the cards for a pane holding fifty Blocks, 15 ms to the first across 51 terminals; that row was re-taken on `3481e91` after finding 9's fix landed, and twenty-one of the fifty cards still hold no copy of the command line, with `MAX_PENDING_BLOCK_ROWS` at 8 against ten command lines submitted at once named as the untested candidate. A daemon reattach replays 8,586 rows, about 210 KiB under the 256 KiB bound, entirely into the live terminal, and **the column comes back empty** because it is per-window state built from events a replay does not carry; the next command draws a card again. A TUI mid-Block is drawn in the live terminal and its Block gets the header and the sentence rather than a card. Two things the row could not do: ⇧⌘Space could not be delivered by this harness at all, evidenced by a two-key control chord that could, so the mode was entered through the action the chord dispatches and only the motions are real keystrokes; and every timing is a floor, because the machine's screen was locked and the frames are the harness's. The Settings sentence now names both forms, what each gives up and that the owner chooses, and `settings.wellform.dom.test.tsx` holds all three. `mochaOpts.timeout` moved from three minutes to ten with the measurement that moved it: a scenario's own `this.timeout()` does not raise it.
- [x] The four items the measurements left open, taken the morning of 2026-09-07 without the owner's choice. done, 2026-09-07. The well-floor case, 509c5e7 "The palette's card covers a v3 pane's well, so that frame stops measuring it" (Opus, a test-only fix; the cause measured by a probe and a negative control). The burst bound, ffaa370 "A burst past eight commands lost every prompt row, and the pairing no longer resets on depth" (Codex from the controller's brief; `MAX_PENDING_BLOCK_ROWS` gone, a tripwire at 1,024 that says so in the Debug feed, both cases on a real xterm; the fifty-card measurement not repeated), with its two cases' own bound at 4f475ff after one flaked under load. The timings re-taken on an unlocked screen, 8eb65a6 (Sonnet; real frames served; form A's reflow 5 ms against the locked 18, row 6 taken for the first time at a 17 ms median, form B's column 175/480/2,369 ms and no WebGL context lost at any population, published beside the locked readings as an open question), and the comparison narrative reading those rows, 7432388. The cluster's elision order, e28a534 "The cluster gives up the project name first, the runtime id second, and the branch last" (Codex and one fix round; the `1ch` floor measured in WebKit after the controller's own review finding was overturned by the probe; **the order is the controller's proposal and the owner may overturn it**, DESIGN.md says so).
- [x] The third card-less Block says so in both forms. done, 2026-09-07, 9f49c92 "A Block longer than the scrollback keeps its card and says so, in both forms" (Opus, one fix round, re-review approved). Form A re-anchors a trimmed card to the buffer's first row, one re-anchor a frame; form B records the retained rows; one sentence in `BlockHeader`, no lost-row count anywhere because nothing observed one. Owed from its review: a fourth silent absence in form B, a Block whose start arrives while the alternate screen holds the grid gets no card and no sentence; the re-anchor's cost and the end markers at the card ceiling are not measured in a real window.
- [x] The harness refuses a binary built without the e2e feature. done, 2026-09-07, 5ef9f49 (Codex; a stamp written by `e2e:build`, a fail-fast check at the config's module scope, exercised live: a touched binary is refused with the cure named).
- [x] The five findings of an adversarial review of the nine commits since `3e04042` (Codex, read-only, verdict "do not ship", three of them high). done, 2026-09-13, nine commits from `9b009e2` to `9fff637` (Opus, one review and two fix rounds). A Block's last row is the shell's own `133;D` mark rather than the cursor when a delayed `block://finished` arrives, so a card can no longer draw a header over the next command's output; a row that scrolled away is told from a row a program erased by a sentinel marker on the buffer's first line, in the new `ui/src/terminal/fronttrim.ts`, with what that sentinel cannot separate written at the module; and the pairing tripwire keeps its accounting through a reset, so a released row draws no card rather than another command's. Two findings were the controller's own and are corrected rather than defended: row (2)'s sentence compared a pumped flush's callbacks to a 16.7 ms frame budget (`6219801`), and the Settings row the owner decides from stated form B's WebGL context loss as a rule when the unlocked re-take saw none (`c3c2673`).
- [x] The three readings that 9f49c92 and 8eb65a6 left unmeasured, and the walk they disagreed about. done, 2026-09-13, `0cbd8a6`, `9288c1d`, `b1b145c` and `b8d58ff`. Form A's re-anchor costs 0.021 ms and runs 0.79 times per real frame, three orders below the 1.5 ms the trimming arm moved the median by. The 500 end markers are below what either instrument resolves, which the row says including the run that read the difference with the wrong sign. **The harness clock resolves 1.000 ms, measured over 200,000 reads**, so reading (9)'s 0.495 ms is a count of boundaries crossed and not a duration; the three readings of that walk do not reconcile and the document says so rather than averaging them. `WALK_DRAIN_WAIT_MS` is 60 seconds on evidence, sixteen runs draining in 11.9 to 18.3 seconds, and the probes now refuse by name instead of publishing a row built on zero samples.
- [x] The 977 decoration elements on a measured pane that nothing in the product registers. done, 2026-09-13, `9112188`, `24aea79`, `55ce399` and `3437713`. **The defect is xterm's**: `SortedList.delete` searches by `marker.line` and `Marker.dispose` sets it to -1 before firing, so a disposed decoration stays on the list the refresh walk iterates, and a stranded key breaks the binary search for its neighbours. A drained pane held 68,466 entries with 1,000 live. It is a **step and not a rise**: about 67,000 in the first hundred Blocks, then exactly two per Block and none per line, which is about 3.6 ms a frame paid early with ten thousand further commands adding about 1.1 ms. Trims are not the route, which is where the controller's brief was wrong: bulk disposal is, an erase, a `CSI M` in a scroll region, and reflow taking 38 rows at once. Four routes out of it recover nothing between them, and `docs/research/xterm-decoration-disposal.md` is the upstream report, filed by nobody.
- [x] The harness refuses a binary relinked without the e2e feature, and the two well forms' Settings copy says which way each measured run went. done, 2026-09-13, `5ef9f49` and `c3c2673`.
- [x] The twelve visual baselines recorded against the shell as it now is. done, 2026-09-13, `b9035c9` (Opus). The top bar, the status bar and the key reference under Paper and Graphite at 1280 and 1440, on a screen read as unlocked before and after every run; `tests/e2e/visual.e2e.ts` passes 8 of 8 at zero differing pixels, once before the commit and again against the committed bytes. No renderer pinning was needed, because `NEVER_IN_A_BASELINE` keeps a well out of every crop here. The set on `v3-2d-baselines` is superseded rather than merged: `e28a534` moved the right cluster and those pictures are of a bar the product no longer draws. Three claims travelled with it because the commit made them false or found them already false, and the fourth is now paid: the capture notice named seven surfaces and called Specs "Plan", corrected 2026-09-14 to the eight this tree has built, with the four unbuilt ones named as omitted rather than forgotten. The notice now says in its own text that it has fallen behind twice and that nothing asserts it against `SURFACES`, because the alternative is a paragraph about the one-list rule that keeps breaking the one-list rule.
- [x] The two form A findings row (2)'s attribution recorded and nobody had repaired. done, 2026-09-13, `f05d277`, `4ef0316` and `fab73c3` (Opus). Both reproduced at `58acc65` before either was touched. A card opening on line 0 survived `905d3ca` as a residue, because the started handler's fallback took the cursor whenever no row was marked, so an event arriving ahead of its own bytes anchored at the top of the buffer; the cursor is now read only where five conditions make it honestly the Block's own first row, and nothing is drawn otherwise. A card asking for more rows than `MAX_ROW_TINTS` had left **every** card with no fill at all; a card now takes at most the budget, `enforceBounds` never evicts the card it is making room for, and a Block longer than the budget says so on its header instead of losing its fill silently. **Four sentences in `docs/PERFORMANCE.md` were false of the tree** and are corrected, including reading (4)'s claim that a header is drawn at the end of its Block, which had been stale since `905d3ca`.
- [x] A strip of pure black at the foot of the well, found by recording the baselines. done, 2026-09-13, `a2e1b3b` (Opus). **A regression the xterm 6.0 upgrade introduced**, not anything this design draws: `@xterm/xterm/css/xterm.css` paints `.xterm-viewport` a literal `#000` for an OS X scrollbar, and 6.0.0 removed both that scrollbar's native overflow and the code that used to write `theme.background` over the same element, so the vendored declaration became the whole of what paints the box. It showed in the band a whole number of rows cannot fill, 590 by 20 at 1440 and 430 by 10 at 1280, under all three chromes. The viewport is transparent now, so the pane's own `--tervin-well` shows and follows the alternate-screen swap; the blank-WebGL-canvas hypothesis was eliminated by reading the running document rather than argued away, and a control run with the rule removed reproduces the black. The baselines did not need re-recording, which was checked rather than assumed.
- [x] The Block pairing rethought before it was rebuilt, on the owner's standing word that a simpler approach is encouraged. done, 2026-09-13, `029d5a6` (Opus). Every positioning defect this phase found came from reconciling two channels that can disagree, so the design under test was that the shell's marks decide where a Block is and the events decide what it is. **It was tested rather than proposed, and a third of it was refuted**: the marks carry the position outright for three of the five known cases, partially for a fourth, and not for a program that never restores the screen, because a trimmed start and an alternate-screen start answer identically by the marker alone. `docs/research/pairing-from-the-bytes.md` is the note and `ui/src/terminal/pairingbytes.dom.test.ts` its eight real-xterm cases.
- [x] Both forms shown to the owner running; the owner chooses; the choice and its numbers recorded in DESIGN.md and PERFORMANCE.md. **done, 2026-09-13: the owner chose form A**, one terminal a pane with each Block drawn as decorations over its own rows. Task 6 carried the choice out in "Form B is deleted, and the numbers that chose form A stay": `ui/src/terminal/WellB.tsx` and its dom test, the `appearance.wellForm` field and its two tests, the Settings row, the `form === "b"` arms in `TerminalPane.tsx` with `finishBlockB` and the four collections only it read, the form B `describe` in `tests/e2e/well.e2e.ts` and the card-column rules in `base.css`. **The numbers stay and are marked as a deleted prototype's**: `docs/PERFORMANCE.md`'s form B section opens with the date and the commit, `docs/ARCHITECTURE.md`'s section is rewritten as the record of a prototype rather than of the product, and both say plainly that nothing below them describes what ships. Two claims that were the product's rather than form B's moved into `terminal-blockcards.dom.test.tsx` and are held there: a `clear` blanks a card's row where it stands and is never read as a scrollback trim, and a running Block whose rows `clearPane` took is drawn no card. What the numbers could not answer was which one reads as the design, which is why this line waited on a person: form A's are the refresh walk at 0.67 ms for 500 Blocks' 2,988 elements with a cliff at 13,000, and a column change at 5 ms of reflow unlocked; form B's are a column of fifty at 2.4 seconds unlocked and 6.3 locked, every Block's rows held twice, and a WebGL context loss on the live terminal past about a dozen cards on one run and none at any population on the next.
- [ ] Rust-owned grid: only if both forms fail the look; then its own phase, planned separately. **closed 2026-09-13 by the owner's choice**: form A passed the look, so the condition this line was written under is not met. Nothing was built and nothing was measured for it.

### 2e: the design fidelity pass (no plan file; `.superpowers/sdd/2026-09-19-design-fidelity/`)

**Opened 2026-09-19 by the owner, twice, in the same words both times: the product "follows the
design pattern but not the designs itself".** Not a phase in the v3 specification — a correction
round against `Tervin.dc.html`, taken surface by surface with the Terminal first and finished
before another surface is started.

Two surveys found 32 differences between the Terminal and its artboard. Ten of them were decisions
rather than edits and are settled in that directory's `rulings.md` as R1 to R10, each with what it
costs if it is wrong. Four commits so far: `e40f1cb` the menu bar mark, `e91103d` the well's tokens
and the Block card, `cd50944` the frame and the Glow component registers, `17cbc43` the composer's
two rows and the role ink.

- [x] The chrome's own values against both mockups: `panel`, `glass`, `glassBorder` and `line`. done 2026-09-19. The written spec and the two mockups disagreed and the mockups won, because a fill is a pixel: the spec's `rgba(18,19,26,0.72)` composites to within six values of the page, so every card in the product was very nearly the page it lay on. It cost Glow's `muted` its AA floor on the new panel, and the ink moved two steps rather than the panel moving back — `#7E808E` at 4.60, where the design's own `#7C7E8C` measures 4.4752 and misses.
- [x] The well's four state inks, and the accent split in two. done 2026-09-19. `--tervin-well-accent` was `#625CFF`, a violet no chrome writes and the worst-contrast ink in the well at 3.96 on a card. It is Glow's `#8B5CF6` now and is **focus only**; `--tervin-well-running` carries the design's cyan. They had to part because that cyan is three degrees from the palette's `brightCyan`, and the accent is also a focused pane's hairline, the vi cursor and xterm's search highlight — marks drawn over somebody's program output. Six below-AA pairs left the census.
- [x] The Block card is a card, in form A. done 2026-09-19. R1: the accent decoration was already a box tracking the Block's pixel height, so the border, corner, glow and fill are that element with a second child. No form B, and scrollback stays inside xterm.
- [x] The frame: the tab strip at `--h-36`, the frame hint gone, the pane head only in a split. done 2026-09-19. No seventh rung was invented — the design draws a 36px tab filling a 36px strip, so the band is the control.
- [x] The Glow components reach the design's register through props: `Pill` gains `register`, `Segmented` and `Select` a `size`, `Button` a `danger`. done 2026-09-19. The design has **two** pills and not one conflict, so neither was corrected into the other.
- [x] The composer is two rows, the owner's choice of three offered. done 2026-09-19. About 150px against 204. The design's 64px is unreachable without deleting the profile, the model and the isolation toggle, which that product does not have.
- [x] `--tervin-role-ink`, because a glyph punched out of a role tile was reading a *ground*. done 2026-09-19. On a Block card `--tervin-well` is redefined per pane on the alt-screen swap, so the role glyph would have changed colour when somebody opened `vim`.
- [x] **The well is its column.** done 2026-09-19, `1d1e6cf`, and the gutters turned out to be the two column-collapse chevrons rather than padding — they moved into a 36px band beside the tab strip. It was, measured live: `.terminal-surface` is `x=408 w=608` in a centre column running 336 to 1080, with `border: 1px` and `radius: 10px`. About 72px of page shows to its left and 64 to its right. This is most of why the surface reads as a widget in a box, and it was invisible to every test in the tree.
- [x] **A Block card reads as a card.** done 2026-09-19, `1d1e6cf`. The resting edge was `--tervin-well-hairline`, the rule drawn *inside* a well strip and nine levels off the card it was meant to bound; it is the design's own alpha now, and the inset went 1px to 3. **3 is the ceiling and it was photographed rather than reasoned**: the border sits under the glyphs, and against `printf 'jgpqy gypsy plunge'` it clears the descenders at 3 and would cross them at 4. The design's 12px gap stays unreachable in form A because a terminal's rows are contiguous — R1, and the populated design later showed its own gap comes from the shell's blank line, which a real session usually has and the e2e fixture does not.
- [x] The well is its column, the card gap is at form A's ceiling, and a measurement stops being ellipsed. done 2026-09-19, `1d1e6cf`. The gutters were the collapse chevrons, not padding; 3px is the card inset's ceiling and was photographed against descenders rather than reasoned.
- [x] **A Block card's body fill reaches full width on both renderers.** done 2026-09-19, `1d1e6cf`. The stamp's own band carries a diff row's ground from the last glyph to the grid's edge, so the `dom` renderer no longer stops it short. It was, settled from source rather than from a frame: `DomRendererRowFactory.ts:79` takes each row's length from `getNoBgTrimmedLength()`, which reads the *buffer's* background and so cannot see the override `CellColorResolver` applies for a decoration afterwards — the fill stops at the last glyph. `@xterm/addon-webgl`'s `RectangleRenderer.ts:219` walks `x = 0; x < terminal.cols` and closes each run at `cols`, so every column is painted there. **The shipped default is webgl, so the product is right and the camera is not** — every frame in this round is `dom`, because a `WKWebView` snapshot cannot read a WebGL canvas. What is genuinely wrong is the *fallback*: a reader whose GPU died twice drops to `dom` and gets a card whose body stops at the text. Nothing in the tree can fix it without writing a background into the user's own scrollback, which is not on the table, so this is recorded rather than open for work.
- [x] **The composer band is one row.** done 2026-09-19, measured in the real WebView at 1440x900 in Glow: 72px to 32px, one flex line, 220.9px of slack. Nothing shrank — three things moved, the way the design solves it: the isolation switch went to the line beneath beside the destination sentence that is already its consequence, the literal runtime id went because `profileGroups` already gives every row `note: p.runtime_id`, and the picker's 22px lettered tile went because **both** call sites passed `var(--tervin-line)` for its colour, a mark with nothing to mark. The profile picker *stayed*, on the measurement: the band spends 475 of 696 including it, and which agent runs a prompt is the most consequential thing this control decides. Neither picker elides, because a profile name's prefix can be another profile's name — `CPU 5…` one control along.
- [x] The gutter timestamps, on the design's side. done 2026-09-19, `bc99974`. R6 was overturned when the design was rendered *populated*: `BlockSummary` carries one timestamp per Block and nothing times a line, but Tervin can honestly know when it *received* one, and refusing that because the stored record has no field for it confused the database with the product. Two conditions travel with it — the stamp's `title` names it a receive time and not the program's clock, and a replayed row draws nothing, because bytes handed back by a supervisor were received by a process that is gone. **R16 put the column at the trailing edge to save the grid; the owner read the cost and chose the design's side.** Measured after building it, the cost is **13 of 86 columns**, not the 9 R16 estimated — that figure omitted the design's own 14 + 6 + 10 either side of the figure.
- [x] The Terminal measured against the design rather than eyed, element by element. done 2026-09-19, `bc99974`. Five closed with numbers, twelve unreachable figures each recorded at their own line with the constraint. The one no screenshot could have found: the state pill was **weight 500 under WebGL and 400 on the `dom` fallback**, because xterm's DOM renderer injects `.xterm-dom-renderer-owner-N span:not(.xterm-bold)` at specificity (0,2,1) and quietly outranked ours.
- [ ] The Threads column and the status strip have never been photographed with content in them. open. Formerly also the composer band, which** — photographed at 1440x900 with both side columns open, the two-row composer the owner chose is four rows, because the band was measured against a 576px centre and the column is 708. in progress.

- [x] **The graph blows one node up to fill the dock.** done 2026-11-16, spec 010 T021: the fit stops at 135% (`fitTransform`'s ceiling in `graph-layout.ts`), so one node is drawn at its own size. Photographed 2026-09-26 with the first live Thread the Terminal has ever been shot with: zoom-to-fit has no ceiling, so a single node is drawn as a ~260px disc and its caption at ~60px runs out of the panel. The design clamps its zoom to 0.35–3 and draws every label in HTML at a fixed 11px in screen space. Owned by the dock rebuild in flight.
- [x] **Six timeline ticks all read "0s"** on a run shorter than a second. done 2026-11-16, spec 010 T042: one tick per whole second the track spans, up to six, so a run under a second is the one label "0s" (`a_run_shorter_than_a_second_draws_one_tick_and_a_three_second_run_draws_four`). Found in the 2026-09-26 frame. A span too short to divide is drawn as six identical labels rather than as fewer.
- [ ] **A wrapped command line is drawn as the first line of its own output.** open, same frame. A card opens on the `133;B` row and its header covers that row only, so when prompt plus command is wider than the grid the continuation rows between B and the `133;C` row become body rows, each with a receive time. A long prompt and a medium command is enough, which makes it the common case rather than the edge.
- [ ] **The status strip ellipses fields to one or two letters** — `W…`, `c…`, `St…` — at the width the Terminal actually has with both side columns open. open. A field cut that far says nothing, and is worse than a field left out with the rest still readable.
- [x] **Roles seen on screen for the first time, and the form has four defects.** done 2026-11-19, spec 005 T025 and T026, held by four claims in `settings.roles.dom.test.tsx`: `a_new_forms_tile_hint_never_mentions_a_shape_kept_before` (the hint is keyed on a Role being edited without a shape, not on `form.glyph === null`), `an_empty_list_draws_exactly_one_new_role_control` (the footer's button is not drawn while the empty state carries one), `the_word_roles_is_a_heading_once` (the section under Advanced has no label of its own) and `every_field_label_is_drawn_in_the_label_register_and_names_its_control` (048 had already put the labels in one register; Tile, Default mode and Tools now name their groups). Not observed in the real window: the screen was locked on 2026-11-19. What was found then: A *new* Role's tile hint says it *"was written before Tervin kept a shape"*, which is false for one being created; an empty list draws **two** New role buttons; the section is headed "Roles" twice; and the field labels come in two registers (Name, Accent and Subagent policy large, Tile, Instructions and Default mode small). The refusal to save a Role with no tile worked and said why.
- [ ] **A Role's instructions in the launch prompt, and the Role on the sealed Run (spec 005 parts B and C).** deferred 2026-11-19 at the IPC review cap (`specs/005-roles/reviews/ipc-round3.md`): one finding, an image probe's output served to MCP and ctl readers inside a task launch's intent, blocks both. What unblocks them is #254 (`disclosure::run_row` serves a launch's whole intent, prompt, error and probe output, while prompt text is withheld); #255 is the finish's foreign-key failure on a Role deleted mid-launch. Built instead on 2026-11-19: the Role on the Thread record (`Thread.role`, every window draws it), `LaunchRole.glyph`, and the Role drawn on the Threads card, Block header, mention row, Agents row, Board card and graph node. Not observed in the real window: the screen was locked.
- [ ] **Agents offers a live Interrupt on a completed Thread.** open, to check before calling it a defect: the session may be open and able to take a prompt, which would make the control honest and the state line the thing to fix.

**What this round has already cost and is worth writing down.** Every pass before 2026-09-19 asserted
geometry in jsdom, which lays nothing out and resolves no `var()`, so a green suite said nothing
about whether the surface looked right — and it did not. The camera is
`node scripts/e2e-spec.mjs <spec>` with a spec written outside the repo, and it has two traps that
each cost a pass: `pinTheWindow()` pins **Graphite**, so a frame taken without `pinChrome("glow")`
is the wrong chrome for every token this round moved; and the WebGL canvas comes back blank in a
`WKWebView` snapshot unless the dom renderer is forced first. **The harness's `ChromeId` is
`"paper" | "graphite"` and predates Glow**, so the design's own chrome has no baseline at all — open,
and the reason the first round of findings was diagnosed against the wrong values.

## Phase 3: the work model and the board (spec 7, 8, worktree tier of 9)

**In progress from 2026-09-13. The plan is `plans/2026-09-13-v3-phase-3-work-model.md`**, fifteen tasks written from a five-part reading of the spec and of the tree it lands on rather than from memory. It closes twelve questions the specification leaves open, each with what the ruling costs if it is wrong, and three of those are worth knowing before any task is read. **The ledger's seal:** section 8.3 puts `task_id` and `spec_hash` inside the hash chain, and `Run::canonical` is positional and unversioned, so appending two fields would make every ledger ever written verify as broken at seq 1; the plan pushes them only when present, so a row with neither produces exactly the bytes it produces today. **The transition table:** section 8.4 says SCF's table verbatim, and verbatim breaks two of the spec's own flows, so it is seeded from SCF's and each added edge is written with the flow that demands it. **A trace is undefined** anywhere in the spec or the tree, and four things rest on it, so the plan defines it as an assembly of the run, its blocks and its thread events, which observes and never derives.

**A known limitation of ruling R16, found by the implementer rather than named in the ruling.** R16 makes a board row's identity the project root and the slug together, and `project_root` is a path stored in a database that outlives the directory it names. So a project that is moved or renamed produces a second set of Specs on its first listing under the new path, with the first set orphaned: still in `board.sqlite3`, still carrying their approvals, their questions and their Tasks, and reachable by nothing. Nothing in phase 3 reclaims one. It is recorded here rather than as a task because the fix is a decision somebody has to make first, and there are at least two: a stable project id written into the repository, which makes `.tervin/` carry an identifier and so puts it back in the hands of whoever cloned it, or a reconciliation the user is asked about, which needs a way to be sure two directories are the same project rather than two checkouts of it. The second is what `git worktree` makes genuinely hard. The cost of doing nothing is bounded and silent: no data is lost and none is wrong, and a Spec's review state simply stops being found.

The branch is cut from `main` once 2d merges, per decision 23. Nothing in phase 3 depended on which well form shipped, and the choice was made on 2026-09-13 in any case; if it starts before the merge it is cut from `v3-phase-2d` and rebased later. Every task's commit updates its line here in the same commit, which is the habit `4439347` recorded breaking.

- [x] The background task's id is renamed so the board's Task can take the plain name. done, 2026-09-13, "The background task's id says which task it is" (Opus). `cargo build --workspace` named three readers, `crates/tervin-core/src/lib.rs`, `crates/tervin-core/src/task.rs` and `crates/tervin-app/src/tasks.rs`; each is changed and nothing else. `ui/src/lib/api.ts` names neither and needed no change. Codex's adversarial read caught the rest: the phase 3 plan's own ruling R2 still described the old name as current, and the doc comment called background work the product's own schedule when `path_index_rebuild` is a person asking for it. Both are corrected in this commit, and the distinction the comment now draws is what the record is for rather than who asked for it.
- [x] `tervin-core/src/work.rs` vocabulary. done, 2026-09-14, "The work vocabulary is tervin-core's, and a spec has five states" (Opus). `SpecId`, `TaskId` and `RoleId` take the shape `ids.rs` already uses, minted with their own fresh prefixes (`spec_`, `task_`, `role_`) rather than importing `ids.rs`'s `define_id!`, which is private to that module and outside this task's scope. `SpecStatus` carries the five arms the brief asks for and not SCF's eight (checked out at `~/Projects/forge` for the comparison, not copied from): the module's own doc comment names the three SCF states that are folded away and why. `ExecutionMode`, `Isolation` (with `Container` and `Gvisor` named here and refused only at the later launch task, per R10), `GateKind` and `Verdict` round out the module, each with a comment saying what confusable neighbour it is not. `docs/ARCHITECTURE.md` gained a section naming `work.rs`, which `docs.cratemap`'s own rule requires in this commit, and both crate-graph summary lines moved together since the test holds them to the same text.
- [x] `crates/tervin-work`: specs, tasks, transitions, roles, gates, verdicts, named in ARCHITECTURE.md. done, 2026-09-14, "tervin-work holds the board's vocabulary and its rows" (Opus). The eleventh crate, depending on `tervin-core` and nothing else in the tree: `status.rs` is `TaskStatus` and where a Task may go, `model.rs` is the rows, `store.rs` is the SQLite file with its migration and every query, `lib.rs` re-exports both plus the `tervin-core` vocabulary. **The transition table is R3 and not section 8.4's "verbatim"**: SCF's own table was read at `~/Projects/forge/packages/board-core/forge_board/workflow.py` rather than recalled, and three edges are added with the flow written beside each, `in_review` to `ready_for_agent` for decision 28's send back when the Thread is gone, `backlog` to `in_progress` for decision 25's card under an unapproved Spec, and `in_progress` to `ready_for_agent` for the board's leftward drag. `the_three_edges_ruling_r3_adds_are_legal_and_are_the_only_additions` fails on a fourth, so one has to be argued rather than slipped in. **R4 is expressed here so task 7's mirror has one thing to agree with**: `COLUMNS` gives each column a single `drop_status`, `ready_for_agent`, `in_progress` and `in_review`, and the other statuses in a column are drawn and never dropped into, which is what makes `ready` reachable only by hand. `the_drops_a_board_refuses_are_pinned_with_the_reason_for_each` is what binds `COLUMNS` to the table and pins the four drops that stay refused with a reason each; task 8 draws R9's refused drop from that list, and it is what found the missing third edge. Eight tables, `specs`, `spec_questions`, `tasks`, `task_criteria`, `task_transitions`, `roles`, `verdicts` and `gate_requests` with its `deadline_kind`; a transition carries `actor_kind` and `actor_name`, the ledger's own shape, because `spec_approve` is a writer of those rows. The migration is `block-engine`'s mechanism with two departures: no `ADOPTED_VERSION`, and the batch, the steps and the stamp in one transaction, which is what earns the first, since a file then holds this schema and a version or neither. Its own file rather than `workspace.sqlite3`, since `user_version` is one number per database. **No write uses `INSERT OR REPLACE`**, which is a delete plus an insert under `foreign_keys = ON`: an identical save of a Spec destroyed its questions and detached its Tasks, an identical save of a Role unassigned it from every Task, and re-sending a gate request erased an answer already given and let a contradictory one through. `ON CONFLICT(id) DO UPDATE` everywhere it is an edit, a plain `INSERT` for `gate_requests` where a duplicate id is refused because a recorded decision is never rewritten. 35 tests, the store's against a real SQLite file in a temporary directory including a reopen, a future stamp refused before anything is written, a status word this build cannot read reported rather than defaulted, and a failing step proving the tables and the stamp arrive together.
- [x] `block-engine/src/spec_file.rs` read-only parser under the no-write guard; raw lines kept. done, 2026-09-14, "A spec file is read, and what it cannot classify it keeps" (Opus). `parse(path) -> ParsedSpec` reads `.tervin/specs/<slug>.md`: frontmatter (`id`, `title`, `repos`, `execution_mode`, `skill_profile`) between two `---` fences, and five sections read structurally, Requirements, Constraints and Decisions as prose, Acceptance criteria as `Criterion { text, met, test_name }` with a trailing `(test: \`name\`)` parenthetical read into `test_name` and stripped from `text`, Open questions as `Question { text, resolution }` resolved only by a `resolution:` line directly beneath it. Everything this version cannot place, an unrecognised heading and its lines, a non-checklist line under Acceptance criteria, prose above the first heading, is kept verbatim under `raw` rather than dropped. Malformed frontmatter (invalid YAML, or a `---` that never closes) is reported in `frontmatter_problem` and does not stop the body from parsing. `no_route_here_writes_or_runs_anything` in `workspace_dir.rs` now scans `spec_file.rs` too, in this commit. Nine tests, each a real file in a temporary directory: every section, an unrecognised heading, a named test, a resolved and an unresolved question, no frontmatter, frontmatter alone, an empty file, malformed frontmatter, and a missing file, each parsing into a `ParsedSpec` rather than an error.
- [x] The `runs` columns of spec 8.3, inside the hash chain, with every row written before them still verifying. done, 2026-09-14, "The ledger records which task and which spec, and every row written before it still verifies" (Opus). The fixture was built first and by the build that predates the change: at ab4d001 a throwaway `tests/` binary appended six runs through `Store::append_run` with fixed ids and timestamps and copied the file to `crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3`, which carries `user_version` 1 and a `runs` table of exactly twenty columns; the test reads both of those before opening it, so a fixture generated afterwards by the code it tests could not pass as this one. `task_id` and `spec_hash` are pushed only where they are present, each behind its own name and its own byte count, which is the one deviation from R1 and is argued at the line and in ARCHITECTURE.md: R1's bare form seals `(no task, spec "x")` identically to `(task "x", no spec)`, and the tagged form that fixed it was still forged by the adversarial review, which put the separator inside the value and substituted `task_id = "task_x\0spec_hash\0abc"` for the two-field row in a real database with the chain still verifying. The count is what closes it among the new fields, and a third review found that counting cannot defend them from the uncounted field in front: a cost of `"\0task_id\06\0task_x\0spec_hash\03\0abc"` with the attribution cleared has the bytes of a row with no cost that names both, so an outside edit erased attribution with nothing resealed. The rule that closes that is the row's rather than the encoding's, **no field entering the canonical form may contain a NUL**, asked at `Run::caused_by`, at `append_run` and at `verify`, where only the third is in the path of an edit made outside Tervin. A row that breaks it is `Verification::Unsealable` rather than `Broken`, because "the seal cannot decide" and "somebody changed this" are different facts, and the MCP answer and the window's own copy now say which. The fixture's six rows are checked clean rather than assumed. `no_two_states_of_the_two_new_fields_seal_alike_however_the_values_are_chosen`, `no_field_that_enters_the_seal_may_carry_the_separator`, `a_task_id_carrying_the_separator_cannot_be_substituted_for_two_fields` and `a_cost_carrying_a_counted_suffix_cannot_stand_in_for_the_fields_after_it` are the family, the field census and the two substitutions. `RUN_COLUMNS`, `run_from_row` and `append_run` move in this commit with the two columns appended at the end; `Some("")` is refused at `Run::caused_by` and again at `append_run`, which is the only door into the table; the schema version is 2 because an older build would recompute a seal without these fields and call the file tampered with. Per the brief's ruling neither field is added to `disclosure::run_row`, and `which_task_and_which_spec_caused_a_run_do_not_leave_this_machine` holds that rather than the comment alone.
- [ ] The rest of spec 8.3's SQLite tables, in `tervin-work`. open. Six remain and all six are phase 8's: `notifications`, `knowledge_chunks`, `knowledge_vectors`, `memory_notes`, `identity` and `integrations`. Task 5 deliberately built none of them, because a table with no reader looks like a feature that exists.
- [ ] IPC of spec 8.5 for specs, tasks, launch (worktree), verdicts, roles, runs; `api.ts` callers. in progress. **`launch_preview` and `task_launch` joined them 2026-09-18**, leaving verdicts, roles and runs.  **The six `spec_*` commands are done**, 2026-09-14, "Specs is a surface over the files, and what it could not parse it shows" (Opus): `spec_list`, `spec_read`, `spec_save`, `spec_approve`, `spec_resolve_question` and `spec_validate` in the new `crates/tervin-app/src/work.rs`, each crossing `blocking()` because all six are database work, with their `api.ts` wrappers and the Specs surface as their first reader in the same commit, because `ipc.registered` requires a caller and `exports.reachable` requires a reader. **The seven `task_*` commands and `plan_gate_approve` are done**, 2026-09-14, "The transition table is one table, read from both sides" (Opus): `task_list`, `task_create`, `task_update`, `task_move`, `task_archive`, `task_delete`, `task_criteria_set` and `plan_gate_approve`, each crossing `blocking()` and each scoped by the project. **`role_list`, `role_save` and `role_delete` landed 2026-09-19 in `bc99974`**, with a Settings section under Advanced as their `invoke()` caller and a schema 4-to-5 migration behind them: `project_root`, because the shipped copy already said "in this project" while the index was global, and `glyph`, because `RoleTile` takes a closed five-way union and a stored Role had nothing saying which of the five it was. Three commands rather than four, `spec_save`'s shape. `verdicts` and `runs` remain open. The adversarial review of the plan — run before a line was written, which is the rule — found two load-bearing claims false and three defects that would have shipped: `role_save` reads the row through the *scoped* store or it is a way to take another project's Role; `save_role` was rewriting `created_at` on every edit and a short payload wiped two NOT NULL columns; and the silent-merge trap is a **create**, not the rename the review itself suggested testing — a fresh id under a taken name has no id conflict, so the name clause fires and the existing Role quietly takes the newcomer's fields.
      What it cost while it was missing, recorded 2026-09-19 because the shape recurs: `save_role` exists in `tervin-work`'s store with test callers only, no `role_*` command is registered in `generate_handler!`, and nothing in `ui/src` invokes one. So `preview.roles` is always empty and `task.role_id` is always null, and the whole role vocabulary the v3 Terminal redesign built on top of it is plumbed and unreachable: the filled `RoleTile`, `--tervin-role-ink`, the Block header's role label, the Threads card's role avatar and the link that carries a Task's Role onto the Thread it launched. Every one of them is fixture-tested and none has run against a real Role. The honesty rule is satisfied — R5 draws no role element where no role is known, rather than an id or a blank — so this is an absence rather than a lie, but it means the design's `TESTER` label cannot appear in the product at all until these commands land. **Filing a Task and its acceptance criteria in one call is built, 2026-12-10 (#96)**: `task_create` takes the criteria and the project key the window was drawn for, and refuses another project's; both halves of what follows are closed by it, and its three compensation tests went with the compensation. It was deliberately not task 8's, raised 2026-09-14 in task 8's fix round and ruled on there: either `task_create` taking criteria or a `task_duplicate`, so that copying a card is one transaction rather than a compensated pair. It is filed rather than built because `CLAUDE.md` requires a written plan and an adversarial review before the IPC command surface in `tervin-app` changes, and clearing that bar inside a fix round for an unrelated finding is how a command surface grows without anybody reviewing its shape. **What the interface does today is a compensation and it is honest about its own failure**: `useBoard.ts`'s `duplicate` calls `task_create` and then `task_criteria_set`, a criteria write that fails takes the half-made card back with `task_delete` and reports that the copy was not filed, and the case where that removal *also* fails has a distinct sentence naming the half-copy left on the board. So the current behaviour is safe rather than merely unfinished, and what a host command replaces is the compensation and its three tests, `copies_the_acceptance_criteria_with_it_with_fresh_ids_and_none_met`, `files_no_half_copy_when_the_criteria_cannot_be_written` and `says_the_half_copy_is_on_the_board_when_it_could_not_be_taken_back`. **The same entry carries the second half of it, raised in task 8's fix round 2: a command that writes should take the project root it was invoked for and refuse a mismatch, rather than trusting its own current root.** The two want the same command and for the same reason. The host moves first: `set_project_root` and `follow_project_root` both write `state.project_root` inside the call, and a `tervin://project` link is a report of a move already made, so between that and `refreshEnvironment` landing, every surface is drawing one project's rows while a write would land on another's. No surface can see that gap by watching `environment.project_root`, because during it the store's value and any snapshot of it both name the project being left, which is what made `task_create` file one project's Task into another's board. The interface answers it today with `store.ts`'s `projectSwitches`, announced before the host is asked by all three routes and held to that by `lib/projectswitch.test.ts`, so no stale card is drawable during the window at all; what a root-checking command would add is a refusal on the host, which is the only place that can be certain. Same bar as the atomic duplicate: a plan and an adversarial review before the command surface changes.
- [x] `ui/src/lib/board.ts` mirror and `board.transitions.test.ts`; and **`plan_gate_approve`**, which fix round 1 moved here from task 6. done, 2026-09-14, "The transition table is one table, read from both sides" (Opus). **Three things can drift and the mirror test reads all three**: the edges, each column's title, statuses and single drop status per R4, and `REFUSED_DROPS` with the reason on each entry. `board.transitions.test.ts` reads `crates/tervin-work/src/status.rs` as text and imports `ui/src/lib/board.ts` as code, with a guard per scan so a regex that stopped matching cannot report success; eight mutations, four to each side, were each confirmed to turn the intended test red. `REFUSED_DROPS` moved out of `status.rs`'s test module and is exported, which the brief left to the implementer: task 8 needs the reasons in shipping code for R9, and a TypeScript test reading a private `#[cfg(test)]` fixture would break on any tidy-up of that block. **`plan_gate_approve` files the list and `status_for` decides where the cards land**, R5 with decision 25, with an empty plan and a blank title refused whole rather than filing the cards above them; it also answers an open Plan gate for that Spec, the way `spec_approve` answers an open Spec gate. The Specs surface's absence became a control: `proposedTasks` in `useSpecs.ts` turns the plan's unskipped steps into `ProposedTask`s, the sentence states R5's rule rather than predicting which arm applies, and the notice afterwards says which happened. **`tasks` gained `project_root` and the schema is 3**, which is R16 extended rather than repeated and is the one decision here the controller may want to reverse: scoping a Task through its Spec loses the Task somebody filed directly and the Task a deleted Spec orphaned under `ON DELETE SET NULL`, and the unique key on `key` alone refused the second checkout whose directory name starts alike. The departures from the plan's signatures are `task_list -> Vec<TaskCard>` rather than `Vec<Task>`, so decision 8's bar does not cost one IPC call per card, and `task_move` with no `actor` parameter, because every mover reaching it is a person and the two that are not are written inside the host. `api.Task` is the board's now and the background one is `api.BackgroundTask`, the same call `tervin-core` made when it renamed `BackgroundTaskId`. **Fix round 1**, 2026-09-14, "A plan is filed once, an edit writes what it names, and a commented-out edge is still a removed edge" (Opus): six findings, three high. The mirror's scanner stripped `//` and not `/* */`, so a commented-out target removed an edge from the Rust table while all eight comparisons passed; it is a character walk now, counting the depth block comments nest to, and the guarantee is the four-way mutation regression rather than the scanner, per the controller's ruling against a Rust parser and against comparing compiled data. `Store::file` is one `BEGIN IMMEDIATE` transaction that reads the Spec's status, mints the keys, writes every card and answers the plan's gate, which closes findings 2 and 3 together: a filing that fails partway leaves no cards, and an approval cannot be withdrawn between the decision and the rows. `plan_approvals` records the plan's identity under a primary key, so a second approval hands back the first one's cards with `replayed` set; the identity is the Thread and the moment of the `plan.proposed` event, never a digest of the text. `Store::patch_task` writes only the columns a patch names, so a title edit no longer reverts a concurrent body edit or puts an archived card back. Step 3 backfills `project_root` from the referenced Spec rather than blanking every row, since a Task under a Spec had its owner recorded all along. And `adopt`'s generation guard is uniform across all five routes that can write `detail`, which is task 6's fix arriving at the one entry point that never got it: unguarded, filing under one Spec and then selecting another sent the second's draft to the first's file, reproduced and quoted. **Fix round 2**, 2026-09-14, "A version number that any build could have written is spent" (Opus): three findings. The first corrects a ruling rather than the work, and the corrected rule is the commit's subject: `board_db()` lives in a shared data directory and `migrate` returns early on a stamped-current file, so a database stamped 3 by the first build would have run neither the revised step nor the batch and every task creation on it would have failed for ever. Step 3 is frozen as it shipped and step 4 repairs both version-3 shapes, which is also why `Upgrade` is now `Sql` or `Shaped`: SQLite has no `ADD COLUMN IF NOT EXISTS` and a migration may not reach for one shape by catching the other's error. The plan identity gained a digest of the submitted list, because the Thread and the proposal's moment do not move when a plan is revised, so a revision replayed the original cards and dropped the added work; and the replay now compares the Spec and a SHA-256 digest of the list as well as the identity, because the same proposal filed under a second Spec was answered with the first Spec's cards. The raw-string decoy the review reported **did** hide a removed edge from the scanner as it stood, so raw strings are lexed like every other string and `a_table_that_is_not_the_table_cannot_stand_in_for_it` pins both halves.
- [x] Board surface: the stats strip, three columns, the card, the kebab and the empty state. done, 2026-09-14, "Board is three columns over the transition table" (Opus). **The line said "three default chips" and the design says five**, and what ships is three: `ui/src/surfaces/board/` draws Agents active, Specs approved and Blocked, and names Cost this week and Average cycle time in its own list of absences, because nothing in this tree reports a cost and no command reads a Task's transitions, so both chips would be figures nobody measured. `useBoard.ts` reads `COLUMNS` and `columnFor` out of `ui/src/lib/board.ts` rather than writing a column table of its own, so the header is `Review and approval`, spelled as `status.rs` spells it. **The drag is not here**: it is task 9, and `board.dom.test.tsx` scans this folder for `draggable`, `onDrag*` and `onDrop` and fails on any of them, because `dragDropEnabled` in `tauri.conf.json` means those never fire in the shipped window while jsdom dispatches whatever a test asks it to. All three column feet are refused with a reason each per R10, the card's menu refuses Start agent run with the launch modal named, and the surface ends in a panel naming the six things the design draws there that this tree does not. Board left `UNBUILT` in this commit and became the third static import in `App.tsx` with its reason beside it, `HOME_MARKER` in `app.codesplit.test.ts` moved from `unbuilt-` to `board-surface`, and `empty.dom.test.tsx`, `prose.test.ts`, `app.density.dom.test.tsx`, `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md` and `tests/e2e/screenshots.ts` moved with them. **Fix round 1**, 2026-09-14, "A delete is asked about, a copy keeps its criteria, and the board is of one project" (Opus): four findings, two high. **Delete asks first**, in a Glow `Modal` naming the Task, its criteria and everything the host cascades to, with the accent on "Keep it" rather than on the destructive answer, which is `ApprovalSheet`'s own rule; cancelling writes nothing at all. **The board is of a project and follows it**: the read was mount-only and this surface is never unmounted, so switching project left the previous project's cards drawn, counted and actionable, and `taskCreate` takes content rather than an id, so Duplicate filed one project's Task into another. The cards are cleared during render rather than in an effect, so no frame exists in which a stale card can be acted on, and every write is guarded again at the moment it runs. **Duplicate carries the acceptance criteria**, with fresh ids and none met, and a criteria write that fails takes the half-made card back rather than reporting a copy that has no meter, which is how this board says nobody wrote criteria at all. **The keyboard lands on the next card** after a removal instead of on `document.body`, on the previous one where the card was last, and on the board's own heading where it was the only one. Two guards written in this round were deleted again in it: a project comparison inside the read and a generation bump in the clear were both unreachable, which a mutation pass proved by leaving the suite green on every mutation of either, so the rule has one defence and one test that reddens for it.
- [x] Specs surface: rows, expansion, questions, criteria, traceability, Approve spec. done, 2026-09-14, "Specs is a surface over the files, and what it could not parse it shows" (Opus), with one part of the line explicitly not built. `ui/src/surfaces/specs/` holds `SpecsSurface.tsx` (the migrated `PlanSurface`, moved in the commit before it), `SpecFiles.tsx` composed from Glow, `useSpecs.ts` where every sentence the surface says now lives, and three test files. A row per spec file with its status as a word, its criteria met over criteria written, its open questions and how many of its lines Tervin could not classify; an expansion with the findings, the questions and the box that answers one, the raw lines verbatim, the file itself editable, Save and Approve. **Section 6's clause is the first test in `specs.files.dom.test.tsx`**: unparsed lines are shown raw, on the row as a count and in the detail as the lines themselves. **Traceability is what a criterion's `(test: name)` parenthetical carries and no further**: nothing joins a criterion to a Run, because `run_*` is task 14. A file too large to read is listed with the reason rather than left out, a list that could not be read says so rather than drawing a project with no Specs, and a refused approval is an answer beside the control rather than an error.
- [x] Launch modal with the worktree tier, model list with runtime rows, role, verdict toggle, cost basis. done, 2026-09-18, "The launch is composed, and the row records the attempt rather than the intention" (Codex, verified by the controller). `ui/src/components/LaunchModal.tsx` and its stylesheet are new rather than modified: the brief said modify and the file had never existed, which is R11's plan defect rather than a liberty, so the census rows and the Board wiring land in the same commit. **Ruling AA resolved a contradiction in the ledger's favour**: the brief wanted the row written before the Thread starts and `run.rs` says a row is written when the outcome is known and never updated, because the hash chain cannot survive a mutation. The row records the *attempt*, whose outcome is known the moment it returns, so a failure to start still produces a row saying so; the residual, a process killed during the attempt leaving no row, is written at `attempt_launch` as the cost of an append-only seal. **The implementer found a containment defect nobody asked for**: a base branch could resolve outside the project through a symlink, so `confined_to_project` canonicalises both the project and the repository root before comparing, held by `a_base_that_symlinks_the_project_outside_its_checkout_never_starts_a_runtime_there`. Three absences are R10's and are drawn with sentences rather than computed: the cost basis is phase 4 and its absence names the missing pricing table rather than missing run history, the isolation segments name phase 4 rather than claiming docker is not on PATH, and the preview carries `Located` itself because `Discovery` collapses `NotInstalled` and `Unproven` into one boolean. Partial success is reported as partial: the board and the ledger are separate databases with no atomic commit across them, a post-start write failure says the agent is running and must not be relaunched, and a failed runtime's worktree is never force-removed because it may already have written.
- [x] Verdict bar in Review Changes; Approve and merge. done, 2026-09-18, "A verdict has three endings and none of them is a seal" (Codex, verified by the controller). **Ruling AF overrules decision 28's last sentence**: it says every verdict is a Ledger row, and `ledger.rs` says exactly two moments write there and neither `Outcome` nor `Gate` has an arm fitting a human decision, so recording an approval as a successful ungated command is the over-claim that file exists to prevent. A verdict is recorded in `verdicts` with `actor_kind` and `actor_name`; the sealed chain gains nothing, and `append_run` still has the two call sites Task 12 gave it. *If verdicts belong inside the seal that is its own task with its own plan and review, because it changes what gets hashed.* **Ruling AG decides a case the brief does not mention**: R21 left the drag out of `in_review` unanswered, and a card dragged away would leave an open gate with no answer that honestly describes it, since `Declined` means a Spec nobody signed off rather than somebody moved the card. A move out is refused while an unanswered Pr gate exists, with a sentence naming the verdict bar. A `Withdrawn` arm was considered and rejected: it records a decision nobody made. **Three tests hold that guard and two cover cases nobody asked for**: `no_legal_drag_out_of_review_bypasses_its_unanswered_pr_gate`, `archiving_cannot_hide_a_task_whose_pr_verdict_is_still_pending`, and `neither_launch_claim_nor_launch_completion_bypasses_a_pending_verdict`. Send back splits on an observation rather than a column, because `thread_id` being present does not mean anything is running and `state.threads` is the only honest source.
- [x] Runs surface: list and trace with observed labels; Copy as Markdown; Verify chain. done, 2026-09-18, "A trace is assembled from what exists, and says what it could not read" (Codex, verified by the controller). **Ruling AJ corrects R6's own definition**: it says a trace is the run, its Blocks and its Thread events, and "the Blocks whose `run_id` matches" names a column that does not exist, the only Block a Run points at being `Run.block_id`, singular and optional. So a trace is the Run, the one Block it names if it names one, and the Thread's events, with no invented join and no time window, which is the derived causal chain R6's own cost line warns against. **The events are the Thread's rather than the run's and the type says so**: `event_rows_read`, `event_limit`, `event_limit_reached` and `thread_present` are all carried, so a silently truncated timeline is impossible and "nothing happened" is separable from "the events were pruned", which retention makes a real case because it deletes events and never Blocks or Runs. `a_full_thread_event_page_reports_its_bound_instead_of_claiming_a_complete_trace` holds it. **Ruling AK**: `run_trace` is a pure read, because normalising any field on the way out changes the bytes `Run::canonical` seals and makes the row report itself tampered with. **Ruling AL** settles the filter shape the plan omitted, R11 making an invented one a plan defect. **Ruling AM**: Copy as Markdown ships and makes two existing sentences false, so both moved in the same commit to "No route exports the ledger as a whole; one trace can be copied as Markdown in Runs", through `lib/clipboard.ts` rather than a bare `writeText`, which nine sites once used to claim a copy the webview had refused. **Ruling AN**: Runs is lazy, R7's static argument having been Board's alone.
- [ ] **Re-compose `ui/src/surfaces/specs/Surface.tsx` out of Glow, and delete it.** open, added by fix round 1. Phase 3 task 6 *moved* that file out of `components/` rather than deleting it, which the controller accepted as the better call: R8's first sentence says migration rather than rewrite, and re-composing it is a rewrite. What it costs, written down so whoever takes it knows before starting: `SurfaceHeader` and `RunRow` re-composed out of `design/glow/`, roughly forty existing assertions in `surfaces/specs/specs.document.dom.test.tsx` and `surfaces/history/plan-history.dom.test.tsx` that are written against the markup that is there, the `.run-*` rules in `design/base.css`, their rows in `docs/COMPONENTS.md`, and `design/surface-vocabulary.test.ts`, which imports both components by name. `prose.test.ts` also carries the last `<SurfaceHeader>` scan and the `Surface.tsx` skip beside it, and both go with the file. Until then the word *shared* is what has gone: nothing outside `surfaces/specs/` reads either component.
- [x] Plan surface folded into Specs' proposed tasks. **The plan surface is folded in**, 2026-09-14, "The plan review moves into the Specs folder, and takes its vocabulary with it" and the commit after it (Opus): `components/PlanSurface.tsx` is `surfaces/specs/SpecsSurface.tsx` and draws as one of that surface's two regions, with `components/Surface.tsx` moved to `surfaces/specs/Surface.tsx` because its two components have one reader between them. **The proposed tasks followed in task 7**, 2026-09-14, "The transition table is one table, read from both sides" (Opus). They were held back by a plan defect rather than a choice: section 7's plan gate creates Tasks through `plan_gate_approve`, the self-review assigned that gate to task 6, and task 6's interface list named only the six `spec_*` commands, so R11 left the command with no specified signature in any task; the controller ruled in fix round 1 that the approval half is task 7's, because approving a plan creates Tasks. `proposedTasks` in `useSpecs.ts` turns the plan's unskipped steps into `ProposedTask`s, a skipped step being the reader saying it should not happen; the touched files become the card's body. The absence R10 asked for is still drawn where no Thread has proposed a plan, because there is then nothing to file and a dim button would imply a plan is waiting somewhere.

**The whole-branch review of phase 3, 2026-09-19.** Five findings the per-task reviews could not
see, two high, all fixed before the phase merged. **Two were the controller's.** R16 made a board
row's identity its project and slug, and was applied to the board and to `tasks` and never swept
back to Specs, which shipped before the ruling existed: a Spec save composed its path from
whichever project the host was in now, so switching projects and saving wrote one project's file
under another's name. *A ruling made mid-phase is only as good as the sweep behind it.* And the
Task 13 map said the only honest source of a Thread being alive is the registry rather than a
stored column, which was half right: registration survives the process exiting and the adapters
report that exit through `is_running`, which the lookup never consulted, so Send back recorded
progress against a dead session and stranded the Task. Liveness is the adapter's observation.
The other three: an approval could restore an approval a concurrent save had invalidated,
defeating the point of task 6's fix, which had tested the read-then-approve race and not the
approve-then-save one; the board admitted a runtime whose shutdown it could not drive, so a
verdict recorded a cancellation it then failed to carry out, which is fake feature parity; and a
port was committed before the runtime started and never released when it refused. The lifecycle
refusal is keyed on an `observed_termination` capability rather than a hardcoded list, which is
the honesty rule's own mechanism.

**A known intermittent, recorded because it could not be caught.** One interface test has failed
on a first run and passed on re-run across four separate tasks, never the same test twice and
never naming itself: counts of two, one, one and zero across consecutive runs of an unchanged
tree, including under the verbose reporter. It is real and it is somewhere in a worker that
recovers. Chasing it further was costing more than it was worth.

### Found sideways, and worth its own heading

**A pane said it was recording every line while recording nothing.** Found 2026-09-19 while
measuring an unrelated prototype, fixed in `bc99974`. This is not a phase item; it is the
product's central promise failing quietly, and it is here so the shape is not forgotten.

- [x] Detect the loss of a prompt mark and say so, in two sentences because there are two absences. done 2026-09-19. `tervin.zsh` appended its `133;B` prompt-end mark to `PS1` **once, at load** — and in zsh `PROMPT` *is* `PS1`, so anything rewriting the prompt afterwards wiped it. **powerlevel10k rewrites it on every prompt**; so does starship on bash and three of 143 stock oh-my-zsh themes. Meanwhile `133;A` kept arriving from `precmd`, `builder.rs:303` *births* a pane `Reporting`, and `:634-643` dedupes the first `133;A` into nothing — so the optimistic state stood and zone 3 drew `recording every line`. On zsh that was **true and useless**: Blocks formed and were listed while the well could not place them and the typed line could not be read. On macOS's `/bin/bash` 3.2 it was **false**: nothing was recorded at all. Detection is an observation about the stream — a `133;C` in a cycle that drew something and saw no `133;B` — never an inspection of anybody's configuration, which is what lets it cover the four causes found and the ones nobody predicted. Two store fields, because collapsing them would tell `paneObservability` and Triggers that a pane forming Blocks forms none.
- [x] The bash DEBUG trap, in both directions. done 2026-09-19. The cause is not what the investigation first found, and the correction is the useful part: entering a function *or* a sourced file clears the active DEBUG trap on 3.2 **and** on 5.3 — only versions below 4.4 restore it — so `tervin.bash` could never see what it was replacing, on any version. It traps nothing at load now and does the read, the compose and the install from `PROMPT_COMMAND`, the one place both work. It also stops Tervin clobbering **anyone else's** DEBUG trap on 4.4 and up, which it had been doing.
- [ ] **bash 4.4's `PS0` for the prompt-end mark.** open, and it is the shape rather than a patch: `PS0` is emitted by the shell before each command and cannot be overwritten by a `PS1` rewrite. The failing design is *"append once to a prompt string"* and the surviving one is *"emit around the prompt every time"* — which is exactly why **fish and pwsh are immune** and nu emits no OSC 133 at all. Leaves bash 3.2 where it is.
- [ ] **Re-asserting the marker in `precmd` cannot fix powerlevel10k**, which forces its own precmd last on every prompt. Taken for zsh anyway because it repairs the three oh-my-zsh themes cheaply. A fix that reaches p10k is an ordering fight and is not attempted; the detection above is what covers it, honestly, by saying so. open as a question rather than as work.

### The design moved, 2026-09-20, and one of its new features lands on the same constraint

`Tervin.dc.html` refreshed in `7525980` — 520 insertions, six new panels, none removed. The
owner is editing it live, so the repo's copy is a snapshot and is re-checked rather than
trusted. `docs/research/2026-09-19-design-parity.md` has the survey.

**Re-checked 2026-09-26 and the repo copy is current** — downloaded and compared byte for
byte, md5 `941cb7b5…`, 166,171 bytes, identical. The project's own listing agreed: *Tervin,
edited 6 days ago*. So everything below still argues from the right file. The check is about
a minute and is written down in memory as `tervin-design-is-a-moving-target`: the file list
shows each page's edited time, and a right-click offers **Download** directly above
**Delete**. `Components.dc.html` was not checked on that pass and its listing also read six
days.

**Checked 2026-09-26, the second time, and `Components.dc.html` had moved** — refreshed in
`7188093`, 52,519 to 54,076 bytes, alone in its commit. A 1x/2x viewing toggle, which is a way of
looking at the sheet and not a component; graph node labels moved from SVG `<text>` to ellipsing
HTML over the shape; and edge labels now sit on a pill, 10.5px mono on `rgba(10,11,15,0.82)`,
corner 4, padding `1px 5px` — which `Tervin.dc.html`'s dock already drew at `1px 4px`. No `:root`
token moved. `Tervin.dc.html` was identical again.

- [x] The Block fold is removed rather than faked. done 2026-09-20, `d915c48`, **R17**. A decoration cannot take a row's height away, so the chevron drew a curtain over rows that kept theirs and a folded Block left a screenful of blank grid. Recorded as a *conflict* — the design draws a rotating chevron and its chevron works, because its Block is a DOM box. What it costs is written beside it: no way to fold finished output away, bounded by the Block chords, and an honest fold that *removes* rows is not foreclosed. Only a chevron that pretends is.
- [ ] **Checkpoints and `Rewind here`, and they are the Terminal's biggest new ask.** open, and **the space half is now specified**: `.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md`. It does not inherit the fold's defect, because `block-engine` already keeps each Block's output — `inline` holds the head as raw bytes with ANSI intact, larger output spills to a file — so a rewind can **rebuild** the scrollback rather than hide it, and the rows leave with the Blocks. Four rules make that honest and the second is the one that will be skipped: a Block whose output hit the spill ceiling is missing output and says so, because a silently truncated replay is the easy mistake *precisely because the result looks perfect*. Still open: every Block header gains a checkpoint chip — *"Checkpoint N, written when this Block finished"* — and a `Rewind here` offered on any Block that is not running. What rewind does in the design is a **view** operation: it keeps the Blocks up to the chosen one, drops the rest, and toasts *"Rewound to N. 3 later blocks set aside, the worktree is unchanged"*, with an Undo. **"Set aside" is the collapse problem again**: in form A those Blocks are rows in xterm's grid, and hiding rows does not reclaim their space — which is exactly why the collapse is being removed rather than kept. A rewind that leaves a screenful of blank grid behind it is the same defect wearing a better name. The honest form has to be settled before this is built.
- [x] **What writes a checkpoint is unbuilt and unspecified here.** answered 2026-12-22, see its end. *"Written when this Block finished"* implies something per-Block in git — a commit, a stash, a worktree snapshot — and nothing in this tree does it. `git-service` is where it would live. Cost, and what happens to an untracked file, are both unanswered by the design. **Still open on 2026-11-19, and not for want of trying:** spec 017 specified a writer, #180 built one into `git-service`, and three rounds of design review returned NO-GO each time, on a write into the person's repository that could reach a branch, a configured program or a mirror push, and then on a separate store that still touched the project's objects and could not prove whose it was. The writer was taken out; nothing in the tree writes a checkpoint (`specs/017-checkpoints/review-round3.md`, and its "What must change before building" for whoever resumes it). Replay, the half that needs no checkpoint, is built. **2026-12-13:** a writer is built again, in a store outside the project and taken before each prompt rather than after each Block, with a restore in Review (docs/ARCHITECTURE.md, "A checkpoint is taken before each prompt"). The per-Block chip and the Runs rows are still unbuilt. **2026-12-22:** both are built: a checkpoint after each command that finishes in an agent's worktree, a chip on its card, and a Checkpoints panel under a Run. `Rewind here` stays the owner's question (spec 017 T025).
- [ ] Re-read **R8** against the new dock. open. That ruling settled what the graph may claim and was decided against a **two**-view dock; the design now draws three views (Trace, Threads, Roles), a `Flagged only` filter, a collapsing alert row, a legend, and a timeline reading *"live, 12m 48s so far"* rather than a fixed total. The Trace view is derived from Thread state, which R8 never considered.
- [ ] Three self-contradictions in the new material, to raise with the owner rather than implement. open, **and re-read 2026-09-26 in context: one of the three is a gap the design is missing, and the other two were read too hard.** *"Worktree clean at this point"* is on a checkpoint **row in Runs** (`cp_4f2c1a0`, shaped like a commit id, *"after cargo test -p rules-engine · 74 passed"*): a record of what the tree was when the checkpoint was taken. `Rewind here` says it touches nothing. Both are true if a checkpoint is a record and a rewind is a view, so the real question is the one the next item already asks — what writes a checkpoint. The $40/day cap states its own limit in its own sub-line (*"Codex and LM Studio report none, so their spend is not in this figure"*); that is a disclosed limit, which the honesty rule allows, not a contradiction. **The merge queue having no conflict state is real** — the one row that approaches it is an overlap warning (*"Merging this first will make that agent rebase"*), and nothing says what the queue shows when a merge fails. That goes to the owner as something the design is missing.
- [ ] **Nothing in the consistency web reads the design asset.** open, and found by refreshing it: 853 design tests passed without noticing the authority had changed underneath them. The design is what every fidelity finding argues from and no test holds the product to it — which is why drift is only ever caught by somebody looking.

### The well's third prototype, measured and refused

- [x] Form C: finished Blocks as plain DOM rather than one xterm instance each. measured 2026-09-19, refused, `bc99974`. Built only to be measured, on the argument that the costs which killed form B — `term.open` per card, a WebGL addon per card, and the renderer falling off the ladder at twelve Blocks — do not apply to spans. They do not: **6ms at fifty Blocks against form B's 2,369**, no GL context, no measurable memory, and `webgl` held in all fifteen runs. It is refused anyway, because it loses all four things the grid gives form A for free. **Selection across the boundary is structurally impossible**: on `webgl` the grid has no text node at all, only three canvases, so a DOM range has nothing in the grid to end on. Search finds two indexes and the product searches one. vi-mode stops at the boundary. And a reattach took the grid from **10,011 rows to 11**. `docs/PERFORMANCE.md` gains its section beside forms A and B, on the argument that kept form B's section after the prototype was deleted: a measurement is the reason a decision was made, and deleting it leaves the decision with nothing behind it.
- [ ] Delete the form C prototype, keeping its numbers. open. `ui/src/terminal/{wellc.ts,WellColumn.tsx,wellc-probe.ts}`, the second describe in `tests/e2e/well.e2e.ts`, and two `type-floor.test.ts` exemptions. The precedent is form B's deletion; hold it until the owner has read the section. **Unmeasured variant worth a run first:** DOM cards that do *not* remove rows from the grid — which keeps selection and search working and converges toward form A with richer decorations.

## Phase 4: isolation and providers (spec 9, 7)

- [x] `agent-runtime/src/isolation.rs`: container and gVisor wrappers; `isolation_probe`. done
      2026-11-16, spec 008 T045 to T051, T019, T029, T030 and T033 to T037,
      `crates/agent-runtime/src/isolation.rs` (`wrap`, which adds `--runtime=runsc` under
      `Isolation::Gvisor`) and `crates/tervin-app/src/work.rs` (`isolation_probe`); reconciled
      2026-11-19. Not observed: a gVisor container, because docker lists no `runsc` here (008 T007,
      BLOCKED: owner). The window's design rows are the next line's. Built (`0da795d` to `885c8d7`): the wrapper with
      `--entrypoint`, `--mount` and a pinned `--host`; the bounded, pinned probe; the hardened,
      named and removed short containers; the record, the client's kernel identity, the launch
      guard and the four adapters' removal on reap; `tervin-app/src/containers.rs`'s quarantine,
      reaper and startup sweep. T019 with T020 and T032 (2026-11-16): a Board launch composes and
      retains one `Plan` at preview, refuses it at submit or runs it exactly, writes the container
      record before the spawn and the outcome after, and records the tier on the Task, the
      placement and the Ledger row; Container is held back for Claude profiles. T033 to T037
      (2026-11-16): `isolation_probe` (`Read` starts no container; `CheckImage` is a press) and
      `isolation_defaults_save`, the defaults in `config_dir()/isolation.toml`, and the precedence
      rule in the preview, so Settings and the launch modal now fill the probe a preview reads and
      Container can be chosen once docker answers and an image is saved. Not built: the window's
      design rows (T021's, T026, T035's, T040, deferred to spec 048). Not observed: anybody
      choosing Container in the built app; every claim is a test's.
- [-] docker and runsc discovery through `binaries`; Settings Isolation defaults with image and mounts. moved
      to spec 008 T035 (BLOCKED: the design's four Settings rows, the mounts row among them, are
      spec 048's redraw; its merge unblocks them) and T038's Settings half with T040 (BLOCKED:
      Dockerfile consent and Build image sit on 048's image row and need a reviewed command that
      returns the Dockerfile's bytes; the redesign merge and that review unblock them). Partly
      done 2026-11-16. Docker discovery is built (spec 008 T049, `locate_cached`); `runsc` is read
      from docker's runtime list, and none is registered on this machine, so gVisor is unmet here
      (T029, observed 2026-11-16). Settings draws the Isolation defaults section with this
      branch's setting row (docker's answer, the default tier, the image, Save, Check); the
      design's rows, the mounts row, extra mounts and Dockerfile consent wait on spec 048.
- [x] Spec 008 T022: the docker client's own last stderr line in a launch error, and the Codex
      app-server's and exec's exit reports naming the docker client for a container launch. done
      2026-11-16 for ACP's launch error and both Codex reports (exec's held by a stand-in-client
      test; the app-server's by none). Not observed against a daemon: the ACP test returned early
      because OrbStack's daemon stopped answering partway through the session.
- [x] Mounts recorded in the Ledger row. done 2026-11-16 (spec 008 T019): `intent` carries
      `mounts` and, for a container launch, the preview's own `isolation_detail`.
- [x] `models.rs` provider to runtime table and its test. done 2026-11-16 (spec 009 T001,
      `4e91de2`; the request in T010, `7c6dd17`).
- [x] Provider keys, Test connection, the Local row listing discovered endpoints. done
      2026-11-16 (spec 009, `36a3f5a` to the T020 commit). Observed: the installed `claude` and
      `codex` answering their status verbs as signed in, and `muse usage --json` taking 1.4 to
      1.6 s against a 1500 ms bound (research.md R4.2), since raised to 3000 ms. Not observed: any request to a real
      provider host (the `TERVIN_LIVE_PROVIDERS=1` request test was not run), Google's route,
      fish and nushell, and whether the three CLI verbs reach the network. The Meta row lists no
      runtime until spec 003 registers `muse`.
- [x] Real-docker tests with return-early skips. done 2026-11-16 for what is built (spec 008).
      Run on this machine against docker 29.8.2 under OrbStack, started for the run, with
      `alpine:3.20.3`, `hello-world:linux` and `python:3.12-alpine` already local; none returned
      early. Ran: `a_container_cannot_write_outside_its_mount_and_holds_no_capabilities`,
      `observing_a_tier_reports_supported_only_when_every_check_held`,
      `an_image_entrypoint_never_runs_in_a_version_read_an_observation_or_a_launch`,
      `the_version_read_runs_under_the_launchs_hardening`,
      `a_version_read_or_observation_past_its_deadline_leaves_no_container`,
      `a_path_with_a_colon_is_mounted_where_the_plan_says`,
      `an_observation_carries_when_it_was_taken_and_on_which_daemon`,
      `observe_reports_partial_when_the_write_reaches_the_host_owned_by_another_uid` (OrbStack
      maps the write to the person, so ownership was reached and differed),
      `docker_reports_the_endpoint_each_single_selector_names`,
      `a_daemon_that_changed_behind_the_socket_refuses_the_launch_and_leaves_removal_unconfirmed`
      (the `ID` comparison against the real daemon; a second daemon behind one socket was not
      arranged, and the test prints so), `an_acp_launch_whose_container_cannot_be_removed_returns_container_unconfirmed`,
      `reaped_is_published_only_after_the_container_is_gone`,
      `a_dropped_launch_stops_and_reaps_its_client_before_removing_the_container`, the two in
      `isolation_gate.rs`, and `a_client_that_outlived_its_tervin_is_stopped_before_the_container_is_removed`
      in `tervin-app/tests/container_records.rs`; and with T019, in `tervin-app/tests/task_launch.rs`,
      `the_ledger_row_records_the_same_detail_the_preview_showed`,
      `no_environment_value_reaches_the_preview_or_the_ledger_row`,
      `a_probe_read_after_the_preview_does_not_change_what_the_launch_runs`,
      `the_task_the_placement_and_the_ledger_row_carry_the_retained_plans_tier`,
      `a_plan_that_can_no_longer_run_is_refused_at_submit_and_never_replaced`,
      `a_worktree_owned_by_another_user_than_the_plan_names_is_refused`,
      `the_guest_working_directory_is_the_one_the_preview_mounted_when_the_worktrees_directory_is_a_link`,
      `a_worktree_that_resolves_elsewhere_than_the_preview_mounted_is_refused_and_nothing_starts`,
      `a_record_is_written_before_the_client_is_spawned_and_removed_only_after_a_confirmed_cleanup`
      and `a_launch_whose_container_cannot_be_removed_keeps_its_worktree_claim_and_branch` (each
      passes the submit-time check against the real daemon; none starts an agent, the `start`
      closure stands for the runtime); and with T037, in `tervin-app/tests/isolation_defaults.rs`,
      `a_tag_that_moved_since_the_image_was_chosen_refuses_the_launch`,
      `defaults_saved_after_the_preview_do_not_change_what_the_launch_runs` and
      `a_mount_source_that_moved_after_the_preview_is_refused`. Returned early, the daemon not
      answering (`_ping` timed out) from partway through the 2026-11-16 session:
      `a_saved_image_is_pinned_by_the_id_docker_printed_when_it_was_chosen` and
      `a_client_that_exits_before_the_agent_spoke_fails_the_launch_with_its_own_last_stderr_line`.
      Not run: the workspace suite with docker absent from PATH (SC-006's second half); any gVisor
      container (`runsc` is not registered here, T007's default); a real Claude in a container
      (T027, and T002 holds Claude back from the Board); a real agent of any kind started by a
      Board container launch (every launch test's `start` closure stands for the runtime); the
      SC-001, SC-003 and SC-005 runs through the window; whether a mounted config directory or a
      variable passed by name signs a Linux agent in; a host Unix socket bind-mounted into
      OrbStack or Docker Desktop (the assumption that would upgrade FR-004's note); and the Debug
      Diagnostics docker row, which spec 016 draws and this feature only feeds.

**Choosing a CLI and a model**, researched 2026-09-14 across four fronts and written up in
`docs/research/choosing-a-cli-and-a-model.md`. The headline refutes a comment in this tree:
`codex debug models` renders the catalogue as JSON, offline, unauthenticated, in 31ms, eight
models each with its own `supported_reasoning_levels`, while `codex/runtime.rs:205-213` ships an
empty list on the written argument that no such set exists. Verified by the controller, not
taken from the report. Two adapters declare `model_selection: Supported` while the interface
offers nothing to select and says nothing, which is the silent disabled control arrived at from
the other side; two report the model Tervin *asked for* as the model the session *reported*; and
the ACP adapter never reads `config.model` at all while the top bar draws it. The seven ordered
items are at the end of the note.

- [x] Delete the Codex empty-list premise and read `codex debug models`; efforts become
      per-model from `supported_reasoning_levels`, which retires the `strings`-derived global
      list that offers a `minimal` no model supports and withholds a `max` three do. done 2026-09-19, `e91103d`. `codex debug models --bundled` renders the catalogue offline — the flag is documented as "Skip refresh and dump only the bundled catalog", so discovery contacts no provider — and `LaunchChoice` gained an `efforts` field so a model carries its own. Verified against the installed binary rather than a fixture: each visible model's offered efforts equal its own `supported_reasoning_levels` in order, and `gpt-5.6-luna` takes `max` where `gpt-5.5` does not, which is why one runtime-wide list was the wrong shape. **The control it feeds is `ThreadPanel`'s and not the Board modal's** — that payload has no effort field at all, which is recorded below as its own item.
- [x] `LaunchOptions` on the local adapter returning what its own `/v1/models` probe already
      found. It is the one runtime whose list is observed rather than written down, and today the
      only use of that list is `.next()`. done 2026-09-19, `e91103d`. The probe's answer is cached and offered, and a failed refresh clears it rather than going on offering the previous server's catalogue.
- [x] Stop reporting a requested model as a reported one, on codex and local, so the status
      bar's "the model this session reports using" is true wherever it is drawn. done 2026-09-19, `e91103d`. Codex's `session_metadata` returns `model: None` with the reason written beside it — *"`exec --json` has not reported a model. A launch request is no report."* — and the local adapter reports what the endpoint's own response named, clearing it at the start of every turn because a new turn may be routed differently.
- [x] Read `config.model` in the ACP adapter or stop drawing it for ACP profiles; and re-check
      `docs/AGENTS.md:303` against ACP's session config options, stabilised 2026-06-24. open, and
      **narrowed 2026-09-19 to one element, because the adapter turned out to be honest already**:
      `acp/mod.rs:239` declares `model_selection: Unsupported` with the reason *"The model is
      chosen by the agent's own configuration. ACP has no model selector."*, its `launch_options`
      offers no models, `session_metadata` never sets one, and `config.model` is read nowhere in
      the file. Three of the four claims are therefore already right.
      The fourth is `shell/DefaultAgentChip.tsx:93`, which draws `profile.model` for *any*
      profile. Its own doc comment is the argument against it: the chip says what *a launch would
      use*, and for an ACP profile a launch would use nothing of the sort, because nothing sends
      it. So a `model` typed into an ACP profile is drawn in the top bar as a decision Tervin has
      made and will not act on — the same defect the codex and local adapters were just fixed for,
      arriving from the interface's side instead. The fix is one condition: draw the model only
      where the profile's runtime does not declare `model_selection: Unsupported`, and say why at
      the line. Held back only because another task owns that file this afternoon. done
      2026-11-16, `c7164f4` (spec 007 T013 to T015, with `d94d35e` carrying the declaration on
      `agents_overview`): the chip leaves the model out where the overview's `model_selection`
      says `unsupported`, and its title ends with the adapter's reason.
- [x] The composer's missing branch: an empty list at `supported` or `partial` draws the
      runtime's own sentence where the picker would be, never nothing. done 2026-11-16,
      `4c6f185` (the adapters' `models_absent`) and `70c4ad6` (the composer and the modal draw
      it), spec 007 T016 to T020.
- [x] **A Task launched from the Board cannot choose a reasoning effort at all.** done 2026-11-16, `d373a9f` (the host, with revalidation at submit) and `e58faf7` (the modal's Effort row, the composed form), spec 007 T008 to T011; `tervin-work` needed nothing, because the effort is checked and sent by `work.rs` and never stored. Found 2026-09-19 while the per-model efforts landed: `grep -rn effort crates/tervin-work/src/` returns nothing, and `LaunchDraft`/`LaunchPreview` carry `model` with no `effort`. The per-model lists already reach that modal in `LaunchProfile.models[].efforts` and are ignored. A fix touches `crates/tervin-work/src/`, `crates/tervin-app/src/work.rs` (IPC surface, so a plan and an adversarial review first), `ui/src/lib/api.ts` and `ui/src/components/LaunchModal.tsx`. `LaunchConfig.effort` already exists, so `agent-runtime` needs nothing.
- [x] `Discovery` gains a typed discriminant for "could not establish" and a `checked_at`;
      not a match on the note's text, which `binaries.rs:99-111` forbids by name. done
      2026-11-16, `a3fd53c` (spec 007 T021 to T025): `Discovery.presence` and
      `Discovery.checked_at`, drawn in Settings. What follows is the record of how it got there.
      **The type landed on 2026-11-15 and is a field of nothing yet** (spec 007, T005 and
      T006): `agent_runtime::Presence` has the three arms and is built from `Located` and from
      the local adapter's `ProbeOutcome`, held by
      `a_binary_found_on_either_path_is_observed_and_could_not_check_keeps_its_reason` and
      `an_endpoint_that_answered_is_observed_a_refusal_is_absent_and_an_undecided_one_says_why`.
      `Discovery` does not carry it and has no `checked_at`: both change what
      `agents_discovery` returns, so they wait for the review in
      `specs/007-launch-choices/review-gate.md`, which has not run. (That review returned GO
      in round 4 on 2026-11-16.)
- [-] Not observed by a test: what the installed Codex CLI does with the value after
      `-c model_reasoning_effort=`. The comment in `codex/runtime.rs` `turn_args` cites the
      upstream override parser (`codex-rs/utils/cli/src/config_override.rs`), read on
      2026-11-16 and not executed. moved to spec 007 T031 (DEFERRED: a live Codex turn needs a
      signed-in `codex` and is gated on `TERVIN_LIVE_CODEX=1`; the owner runs it). T030, which
      wrote this line, is done.

## Phase 5: the live picture (spec 6)

- [x] `fleet_graph` and `fleet_events_since`; graph component with Threads and Roles views; observed edges only. done by spec 010: the graph is the Graph surface's Agents view (`ui/src/surfaces/graph/`, `deriveFleet` in `fleet.ts`) with the Trace, Threads and Roles views (T038, T039), an edge only from an event that named both ends (T028, `an_edge_is_drawn_only_from_an_event_that_named_both_ends`), and the Roles view's edges counted from the host's handoff receipts (T058). Not built, by decision: `fleet_graph` is retired, because the graph is a pure function of the events the window holds (`specs/010-fleet-graph/review-gate.md`, section B), and `fleet_events_since` is not built by the owner's decision of 2026-11-14 (010 T005).
- [x] Timeline with replay, Live and Scrubbed. done 2026-11-16 and 2026-11-19, spec 010 T042, T043, T045, T046 and T071, and spec 017 T018 and T019 (`123f5035`): `ui/src/design/tervin/Timeline.tsx` on the Graph surface's Trace view, playback and the scrub in `ui/src/surfaces/graph/useFleet.ts` (the right edge is Live), and Replay of one Thread's recorded events (`replayThread` in `ui/src/lib/store.ts`). Still open in spec 010: the stamp slot's readout (T044, on owner question T006's default) and the gate half of a scrubbed graph (T047, after T025). Not observed in a real window (017 T029, BLOCKED: the screen was locked).
- [x] Agents table with inbox and deadline kinds. done 2026-09-06 in phase 2c, "Agents is an inbox over a table, and a deadline is a kind" (`ui/src/surfaces/agents/`); what phase 5 adds is the roles column once roles exist. **The Role reached the row 2026-11-19 (spec 005 T019)**: the host records the Role a board launch used on the Thread (`Thread.role`, T008), and each row draws its glyph and name under the agent's, or "no role"; the `custom` placeholder is gone. Not observed in the real window: the screen was locked.
- [x] Overview surface. done 2026-11-14, spec 011 T008 to T014 (`ui/src/surfaces/overview/`): Waiting on you, Running now, Gates open, Tasks, Recent runs, Repository and Knowledge, from `gate_list`, `task_list`, `ledger_recent`, `path_index_status` and this window's Threads, with no new command. Not drawn, and said so on the surface: Recent verdicts, which waits on `verdict_recent` and its review, and the span, cost and sparkline of a Thread row (T037). Not driven in the real window (T015 open).
- [x] Insights surface with `insights_series`. done 2026-11-16, spec 011 T008 to T010 and T016 to T018 (`405b7996`, `da67dd04`): Insights is built as Usage, `ui/src/surfaces/usage/`, over `insights_series` in `crates/tervin-app/src/work.rs`. It draws each agent's newest usage report, verdict outcome counts, board gate waits and how long Tasks took, and says on its face that cost and tokens per day and how long agents' permission requests waited are not drawn, with the reason (spec 011 plan.md, "What Usage says it cannot show"). Owner questions T003, T005 to T007 stand at their defaults.
- [ ] How long agents' permission requests waited, for Usage (spec 011 `review-gate.md`, follow-up note 1). Every `permission.granted` and `permission.denied` has to carry the id of the request it answers, and the request has to be written when it is asked. Open at 2026-12-22: Claude Code's hook refusal carries its id since #710, but both events are built after the decision; Muse, Codex and ACP write none. An event-vocabulary change with its own review; rows already stored stay unpaired.
- [ ] Cost and tokens per day, for Usage (spec 011 `review-gate.md`, follow-up note 2). Each usage report has to say what its counts cover, and a session's start has to be recorded so a running total has a baseline. Open at 2026-12-22: `CostSnapshot.token_scope` exists and only the Codex app-server path fills it (`crates/agent-runtime/src/codex/normalize.rs`); every other adapter leaves it out, and no baseline is recorded. It needs observing against a two-turn and a resumed session before it is believed.
- [-] Configurable stat chips: Cost this week, Average cycle time. Cycle time is built as a figure on Usage (spec 011 T006, #772); a chip is not, and is spec 011 T022 (DEFERRED: no design draws a stat strip or a configurable chip, and a week's cost cannot be added up from stored usage reports; a design and a report that says whether its counts are running totals unblock it).
- [x] Status bar with `system_load`, machine and agents' share. done 2026-09-19, "The status bar reads the machine, and says which part of the figure Tervin started". `crates/tervin-app/src/system_load.rs` is the reading — `ps` over the whole process table and `vm_stat`, both macOS's own, with the share walked down from this process — and `ui/src/shell/StatusBar.tsx` draws `CPU 34%` and `RAM 41%`, expanding under the pointer into the design's second claim. Three decisions the honesty rule made rather than the design: the word is **Tervin** and not "agents", because the set counted is every process this window started and a `vim` in a pane is not an agent; a walk that could have missed something says **"at least"**, which is `Share::floor` and is filled both by a daemon holding panes and by a line of `ps` that would not parse; and a lost process table refuses **both** figures, because a figure carries a share and the only share a failed walk could report is "none", which is a claim about the machine and not about the failure. The interval is 5s with its reasoning beside it: a reading is 27ms of subprocess, and `ps`'s `%cpu` is a decaying average over up to a minute, so a faster poll redraws an estimate that has not finished moving. It stops while the window is hidden.

## Phase 6: the coordinator and dispatch (spec 7, 9)

- [-] Coordinator: supervised multi-agent, plan gate, handoff rules, subagent policy. moved to spec 012 T009, T010, T013 and T014 (BLOCKED: spec 048's redraws of the Specs view, the launch modal and the Roles editor; the redesign session), T017 to T022 and T024 (DEFERRED: plan.md D1 and D17 to D20, the approvals and IPC reviews' three-round cap; T024 also BLOCKED on spec 003 T012), T023 (BLOCKED: spec 027 T036 and T038, the 027 session), T025, T026 and T029 (DEFERRED: D21 at the cap), T027 and T028 (BLOCKED: spec 028 T033, the 028 session), T036 (DEFERRED: D11, fan-out) and T044 (BLOCKED: spec 048 phase 4). Partly built by spec 012 (2026-11-17 to 11-19, `crates/tervin-work/src/coordinator.rs`): a supervised Spec's Planner opens its Plan gate on `plan.proposed` and the gate holds the Spec's other Tasks at preview and claim (T008, T046); the launch preview carries the pattern sentence from the launched Role's first rule that names a Role (T011, T012, T047). Built 2026-12-22: a handoff proposed on the card and launched by a person (T025 to T029). Not built: enforcing a Role's tools or subagent policy (D17), fan-out (D11). Nothing of it observed in a real window (012 T044).
- [x] Board automation rules with loop guard. done, spec 012 T031 to T033 and T050: the `board_rules` table, the cascade inside the change's transaction with a guard of ten moves per rule per change, and Settings › Advanced › Board rules. A board file from before the table gains it when it is opened (`a_board_file_stamped_5_before_board_rules_gains_them_when_it_is_opened`). Not observed in a real window (012 T044).
- [x] Dispatch sources: failing test, trigger, issue. done 2026-12-22: a pane's last Block and a trigger notice each open the New task sheet filled in (spec 012 T030, `ui/src/lib/blocktask.ts`), and an issue does from Launchpad (spec 013 T033). A text selection was left out by the owner's answer (012 T041). Not observed in a real window.
- [x] Port isolation with `PORT` and `TERVIN_PORT`. done 2026-09-16 and 2026-09-18, in phase 3, before the factory plan's specs (`29bc9da7`, and the launch in `f4634e86`); reconciled 2026-11-19: `crates/tervin-app/src/ports.rs` records a Task's number from 49152 to 65535 in the board, `LaunchConfig::with_port` in `crates/agent-runtime/src/runtime.rs` sets both names over the profile's, and `work.rs`'s launch passes it (`allocate_for_launch`). Held by `an_allocated_port_overrides_both_profile_names_in_the_child` (a real child process) and `crates/tervin-app/tests/task_launch.rs`. Tervin opens no socket and does not check whether anything else holds the number, which `ports.rs` says.
- [x] Shared-resource warnings. done 2026-11-19, spec 012 T034 and T035 (`ui/src/surfaces/board/useBoard.ts`'s `sharedOn`): the card's port on its own line, and a box saying which files another live Task's Thread also recorded changing, which port another Task is also recorded on, and which port another live Task's Block mentioned listening on, never "in use". The other Thread is named by its runtime until spec 005 T008 gives it a Role. Tested in jsdom against stubbed `review_attribution` and `blocks_query`; not observed in a real window (012 T044).

## Phase 7: Review in full (spec 10)

Spec 013: overlap, conflicts, the graph, blame, stashes and rebase were built on 2026-12-10 (#108),
after the IPC review's third round refused the first build of them
(`specs/013-review-in-full/reviews/`). The merge queue and Launchpad were
built on 2026-12-22 (#108); a fan-out set in the queue is not (013 T018).

- [x] Commit graph. done 2026-12-10, spec 013 T025 and T026.
- [x] Three-way merge editor. done 2026-12-10, spec 013 T004, T005, T007 and T009: a side, both or an edit per block.
- [x] Interactive rebase through `GIT_SEQUENCE_EDITOR`. done 2026-12-10, spec 013 T027 to T029.
- [x] Blame naming the agent and Task. done 2026-12-10, spec 013 T023, T025 and T026.
- [x] Stashes. done 2026-12-10, spec 013 T027 to T029.
- [-] Pull requests through the GitHub App, with the network notice. moved: the offline draft is built (spec 013 T030, T031, #291); Create waits on spec 043 T023 and T031 (BLOCKED: owner, `gh` or spec 015's token adapter) and spec 015 US1.
- [x] Merge queue. done 2026-12-22, spec 013 T003, T013 to T017, T019, T021 and T022.
- [x] Launchpad. done 2026-12-22, spec 013 T033, for the repository `origin` names. Not observed in a real window (013 T043).
- [x] Conflict prevention: `overlap_report` on card, Changes and Thread panel. done 2026-12-10, spec 013 T006, T009, T011 and T012.
- [-] A comment on a diff line, sent to the Thread that wrote the change (spec 043 US1). moved: built for the visit in spec 043 T007, T009 and T010 (#293); holding comments across visits is 043 T005, T006 and T008 (DEFERRED: a schema step not attempted).
- [-] Outside reviewers on a Run's diff, findings in one shape (spec 043 US2). moved: the findings shape is built (043 T003, T004, #293); running a reviewer is 043 T011 to T016 (DEFERRED: `reviewer_run` NO-GO at round 3) and T017 (BLOCKED: spec 026).
- [-] The pull request loop through `gh`: checks, review threads, back to the agent, merge on approve (spec 043 US3). moved to spec 043 T018 to T029 (BLOCKED: owner, T031, whether Tervin drives `gh`, which reaches GitHub).

## Phase 8: knowledge, memory, connect, Team (spec 9)

- [ ] Knowledge in `file-index`: chunking, FTS5, `sqlite-vec`, embeddings through the local adapter, RRF fusion. open.
- [ ] `knowledge_search`, `memory_append`, `memory_list`, `fleet_status` on `tervin mcp`. open.
- [ ] `.tervin/memory/<project>.md` rendering. open.
- [ ] `crates/tervin-connect`: GitHub (token and App), Slack, SMTP, seven tracker syncs, each with `test()`, a state row and what it sends. open.
- [ ] `prices.toml` with the as-of date and the ninety-day staleness test. open.
- [ ] Notification matrix and the bell's list. open.
- [ ] Identity: OIDC and SAML sign-in, SCIM on the daemon, RBAC roles onto Rules policy; Partial until observed. open.
- [ ] `capability_surface.rs` walks every new declaration. open.

## Warden

Warden is the owner's QA platform, in a separate repository, and until 2026-09-06 it had no
true picture of this tree: it ran its own Playwright suites against a URL and Tervin has
none. Warden's side of the work is on its branch `webdriver-engine` and `tervin-reality`
(a W3C WebDriver engine that names elements by XPath and requests its viewport in CSS pixels
whatever unit the server speaks; `warden convert` for vitest, cargo and the wdio reporter;
`warden ingest` folding one invocation into one execution with provenance on each test;
`warden agent` walking a journey with a screenshot per step; the dashboard drawing a real
store's run, media and findings and saying in words what the store lacks), reviewed and
re-reviewed per task, not pushed. The honest list of what Warden still cannot say about
this tree is in `docs/TESTING.md`.

- [x] `scripts/warden.mjs`: seven steps, each skippable with `--suite`, feeding the three
      suites, the requirements and one journey into a local Warden store and the
      dashboard's snapshot. `ui/src/lib/warden-pipeline.test.ts` drives it as a process.
      done 2026-09-06, "One command gives Warden a picture of this tree, and says what it
      cannot see" and "The pipeline builds what it launches, and empties what it re-derives"
      (Opus), and run end to end on 455a347 the same night: vitest 4,718 and cargo 1,976
      passed, 13 e2e spec reports (14 failures, which became findings 2 to 6 above), 15
      CTRF files ingested as one execution linking all 22 requirements, 8 of 8 journey steps
      with 9 screenshots, and the dashboard read at localhost:3001 showing this tree's run
      with the gate held on the e2e failures.
- [x] `tests/e2e/warden-reporter.ts`, `.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml`. done 2026-09-06, "Warden reads this tree: a wdio reporter, the requirements, the journey, the config" and "The requirements name the scenarios they hold, and the journey clicks a fixed name" (Opus).
- [x] `warden.config.ts` gains the browser engine, the two viewports, the store path and the journey directory. done 2026-09-06, in the same two commits.
- [ ] Run the pipeline on the merged `main` after the 2c merge and keep the dashboard served for the owner; then the two Warden follow-ups the run showed (the verdict card prints a whole stack trace where its first line and a disclosure would do; the results list draws all 6,748 rows where a page or a cap with a sentence would). open.

## Cross-cutting, every phase

- [ ] `docs/PERFORMANCE.md` gains a row for every measurement the spec names. open.
- [x] `docs/ARCHITECTURE.md` names every new crate and module. done, 2026-09-18. `docs.cratemap.test.ts` enforced the module half all along, so each landed with its task; what this line added is the part no test holds: **phase 3 emits no events at all**, and every surface it built reads on demand rather than subscribing, which a reader arriving at a board would assume otherwise. The same section records that an event name is a bare string literal on both sides of the boundary with nothing comparing the spellings, so a typo on either side compiles, passes every suite and produces an event that silently never arrives. That is the two-lists defect in the IPC surface, recorded rather than fixed because fixing it wants its own plan and review.
- [x] `docs/DESIGN.md` carries the Glow column, the motion table, the mark. done in phase 2, verified 2026-09-18: all three are present and machine-checked by `design-doc.test.ts` and `motion.test.ts`, which read the scales, the rungs, the motion table and every hex back out of the stylesheets and fail when either side moves.
- [x] `CLAUDE.md` surface count, consent exceptions, status. done, 2026-09-18. The surface count moved with each surface as it was built, because `docs.claudemd.test.ts` reads it back. **The consent exceptions are unchanged and that is the finding**: phase 3 built a board that launches agents and added no new writer to a pane, because a launch composes a `LaunchConfig` and is not on that path. The status line now says what phase 3 left.

## Spec 039: program status (OSC 7501), built 2026-11-15 (`c474b93`), run in the window 2026-11-16

Built from revision 0.4 of the Program Status Protocol, read on 2026-11-15 from the
specification kitty 0.50.0's own page names; the grammar, the URLs and what follows from them
are in `specs/039-program-status/research.md`. What is not claimed, each of it written down
because discovering it later is the failure:

- [ ] **No program has been observed emitting OSC 7501.** Every sequence in every test was
      printed by the test. "Observed from a real program" is unmade until one is seen. open.
- [x] **Run in the real application** (T046). done, 2026-11-16: `tests/e2e/program-status.e2e.ts`
      drives the e2e build with a real zsh and a real vim, and crosses the host's one `emit` of
      `pane://program-status`, which still has no unit test of its own; the journey failed
      with that `emit` removed. Seen: each of the five states, printed with `printf`, drawn as
      `<state> · reported by the program` on the pane head, the tab and the spoken name;
      `idle`, `working` and `blocked` gone at the next prompt, `done` and `error` kept through it
      and gone at `exit`; a `blocked` report made while the keyboard was in the other pane set
      `data-wants-you`, drew `[>]` and its sentence on the tab, and ⌥⌘U (dispatched in the
      page, not pressed through macOS) moved the focus line and the keyboard there; the same
      inside vim's alternate screen, the bytes written by vim's own `echoraw()`.
- [ ] **The ring does not paint.** Seen 2026-11-16 in the real window: with `data-wants-you`
      set by a blocked report, a photograph showed no ring. `[data-pane][data-wants-you]` is an
      inset `outline` (`base.css`), and the pane's `.terminal-surface` is `position: relative`
      with an opaque background, so WebKit paints it over its parent's outline;
      `elementsFromPoint` at the pane's edge returns the surface. Made `position: static` in the
      page (with the outline moved 6px inward), the dashed amber ring appeared. The tab's `[>]`
      mark paints. `[data-split] [data-pane][data-focused]` is drawn the same way and is likely
      hidden the same way; not photographed on its own. This is spec 036's drawing, not 039's,
      and is not fixed here. *2026-11-20, #204:* both are now drawn on `[data-pane-ring]`, the
      pane's last child, positioned after the surface (`app.attention.dom.test.tsx`,
      `paints_the_ring_and_the_focus_hairline_after_the_terminal_surface`); not photographed,
      the screen was locked. open until a window shows it.
- [ ] **The pane head's label is elided at ordinary widths.** In a two-pane tab of a 1440px
      window with both side panels open, the label showed 49 of its 263 pixels, `[>] b…`, so
      the provenance words were whole on the tab and in the spoken name and not on the head.
      The journey's log line says `(elided on screen)` while that holds. open.
- [ ] **The daemon was not exercised with the new protocol in a window.** There is no `tervin`
      on this machine's PATH, a login shell's included, so there was no installed daemon to
      rebuild and `tervin daemon status` from PATH could not be read; the e2e window ran its
      panes itself. The socket half is held by `every_state_the_protocol_defines_survives_the_socket`
      in `terminal-core`. open.
- [ ] **Not run over `ssh`.** Nothing listens on port 22 here (Remote Login is off), so
      `ssh localhost` was refused before any prompt. open.
- [ ] **The feature-detection query (`OSC 7501 ; ?`) is not answered.** A program that asks
      first and sends nothing without a reply will send Tervin no reports. An answer is a write
      to a program that may be on another host and needs its own plan and review. open.
- [ ] **Child records are not held.** A report carrying `id=` is refused whole, so a program
      that reports a blocked worker under a child id while its root says `working` shows
      `working` and is not ringed. open.
- [ ] **`msg`, `title`, `kind`, `progress` and `app` are not drawn.** They are validated where
      the specification discards a bad report, and dropped. open.
- [ ] **Without shell integration, a killed program's `working` or `blocked` stands** until the
      pane's process ends, because the prompt that would end it is not seen. open.
- [ ] **`done` and `error` stay until replaced, withdrawn or the pane's process ends.** Kitty
      also drops them on focus or a key press; this build does not. An owner call. open.
- [ ] **A single pane draws no head**, so its status is on the tab and in its spoken name only.
      open.
- [ ] Owner decisions built on their defaults (tasks T007 to T010): the ring stays while a
      blocked report stands; a blocked report raises no banner; the state words are the
      protocol's own (`idle`, `working`, `done`, `blocked`, `error`); Tervin's adapters emit
      nothing. open.
- [ ] The three `REQ-STATUS-*` requirements in `.warden/requirements.yaml` were written and
      not ingested: the Warden pipeline was not run. open.

## Spec 027: the Codex app-server, the tasks after the first gate (2026-11-15) and after the schema (2026-11-16)

Carried without a new adversarial review, so it stops at every line a review or the owner owns.
Each task's own line is in `specs/027-codex-app-server/tasks.md`. The 2026-11-15 work was built
against a test peer speaking the protocol over a real pipe, with no `codex` run and no live turn.
On 2026-11-16 the installed codex-cli 0.169.0's schema was read (research R12) and the owner's
login was used for the live tests named below and one hand probe: four one-word turns, and one
turn asking Codex to write a file it was then refused.

- [x] The answer to an approval is a closed three-variant type (`Decision`), and
      `no_code_path_can_send_a_widening_decision` reads the shipped module for any other spelling.
      done, 2026-11-15.
- [x] A prompt during a turn is `turn/steer`; Stop cancels open questions, asks, and ends the
      process only when the turn is still running five seconds later. done, 2026-11-15.
- [x] Codex's own hook runs are listed with the session, a blocking one is credited to the hook,
      and `waitingOnApproval` is the waiting state until Codex says the request resolved. done,
      2026-11-15.
- [x] The permission line no longer says Tervin can intercept on an installed arbiter alone: it
      waits for the confirmation the capability already waited for. done, 2026-11-15.
- [x] A message the adapter does not know keeps its whole body behind the event's raw pointer;
      before, the app-server path kept the first 200 characters. done, 2026-11-15.

What is not claimed:

- [ ] **Most of this has not been observed on a real Codex turn.** Observed on 0.169.0: two
      turns held in one process, a resume and a fork. Not observed: steering, interrupt, hook
      runs, the waiting state, auto-review, a reroute, the mid-session sandbox change and the
      three refused questions, which are the protocol's behaviour against Tervin's test peer.
      The names they match on are in the installed codex's own schema
      (`the_codex_app_server_contract_tervin_depends_on_still_exists`); the schema test holds
      names, not shapes, and the shapes around the older names were read from Codex's source on
      2026-11-03. Each capability row says partial for that reason. open.
- [ ] **Whether real Codex accepts `sandboxPolicy: {type: "workspaceWrite"}` with no other
      field** is unverified. A refusal fails that prompt in Codex's words and the mode stays
      pending. open.
- [ ] **Whether Codex times an approval request out by itself** is unverified; Tervin sets no
      timer. open.
- [ ] **The five-second interrupt grace is not measured.** It is longer than the spec's 1.5 s
      because the process here is the whole Thread. open.
- [x] Codex's auto-review deciding an action is credited to Codex, and `model/rerouted` names the
      model Codex moved the Thread to, both read from codex-cli 0.169.0's own schema. done,
      2026-11-16.
- [ ] **An auto-review that timed out or was aborted is unclassified**, with its body kept: the
      schema says it ended and not what Codex then did. A command Codex's auto-review denied and
      whose item later completes `declined` is two rows, both credited to Codex. open.
- [x] A resume reads where the thread ran with `thread/read`, resumes there and forks anywhere
      else, observed on codex-cli 0.169.0 after one real turn. done, 2026-11-16.
- [ ] **A Thread whose first launch had no prompt cannot be resumed**: codex-cli 0.169.0 writes
      no rollout for a thread with no turn, and refuses to read, resume or fork it ("no rollout
      found"). The launch fails in Codex's words. 0.163.0 accepted that resume. open.
- [ ] **File changes stay declined** (T015) and `apply_patch` is not an arbiter tool name
      (T003): both wait on a plan and a review for a route that judges paths. open.
- [ ] **A Reviewer role does not yet launch Codex read-only** (T036, T038): the Board launch in
      `tervin-app/src/work.rs` was another agent's in-flight file then; now the block is that the launch prompt asks every agent to write a notes file, which a read-only Codex cannot. Owner's call. open.
- [x] `a_real_codex_thread_survives_its_second_prompt` is rewritten for the held session: it
      ends a turn on `thread.completed`, asserts the process is alive between turns, and passed
      once against a signed-in codex-cli 0.169.0. done, 2026-11-16.
- [ ] **A request for wider permissions and a tool's question have no form**, so both are
      refused; spec 003's question events are what they wait for. open.
- [ ] **String request ids** are refused with an error carrying the id, which is tested. The
      0.169.0 schema allows them (`RequestId` is `string | int64`); whether real Codex sends one,
      and what it does with the refusal, is unobserved. open.
- [x] `generate-json-schema` side effects looked for: it creates the empty directory
      `$CODEX_HOME/tmp/arg0-macos` (`~/.codex/…` when the schema test runs) and needs no
      network (research R12). done, 2026-11-16.
- [ ] **The quickstart's in-app step was not walked** (step 7: the approval sheet, the Ledger
      row, the strip reading supported after a first answer in `pnpm app`). Steps 1 to 6 were,
      on 2026-11-16. open.

## Spec 030: steering a running turn (US1) and deny-only answers (US3), built 2026-11-17

Built test-first on `wave-4-030-steer` from `74c3a12`. US2 (routines), US3 (answering over the
control socket) and US4 (routine outcomes) touch the board schema, the IPC surface and the
approvals path, so they wait on the two briefs under `docs/superpowers/plans/2026-11-17-030-*`
and on specs 012, 015, 016 and 011; each task's own line is in
`specs/030-steer-routines-remote/tasks.md`.

- [x] `Capabilities.steer`, declared by every adapter with what to do instead, and a refusing
      `AgentSession::steer` default. done, 2026-11-17.
- [x] One place decides whether a prompt is a steer, `agent_runtime::runtime::dispatch_prompt`,
      and `thread_send` runs it. Codex and Muse send `turn/steer` naming the running turn;
      each rises to supported for the session on the host's own word. done, 2026-11-17.
- [x] The composer's placeholder says what the send chord does mid-turn, and the word "steer"
      is drawn only where the runtime declared it. done, 2026-11-17.
- [x] US3, deny-only: `tervin ctl list-approvals` and `tervin ctl answer` over the existing
      socket, an actor through `resolve_request` into both audit rows, the relay's absence as a
      capability row, and "Answerable from" on the approval sheet, which names the socket only
      while one is bound. Reviewed GO in round 2 of brief A. done, 2026-11-17 and 2026-11-19.
- [x] Decision 3 (2026-11-07) holds: the socket can refuse a held request and cannot allow one,
      until a confirmation an agent cannot give is built (T051, its own later change). done.
- [x] Routines (US2's schedule half) and their Insights counts (US4) left 030 at the review cap:
      round 3 was NO-GO on a relative executable path and on checkpoints after the claim losing
      the full flush. plan.md D8 holds both findings. recorded, 2026-11-19.
- [x] Schedule routines (US2) and their counts in Usage (US4), on `feat-routines-030`: both
      findings are closed, as `specs/feat-routines-030/plan.md` says. done, 2026-12-22.
- [ ] Left out of routines: event routines (D3), fire now (D4), delete (D5), "nobody was present"
      (D6) and a guard across routines (D7). open.

What is not claimed:

- [ ] **No steer has been observed against a real Codex or Muse turn.** Both are exercised
      against test peers over a real pipe; Muse's `turn/steer` shape and its `steered` flag were
      read from Muse 1.4.20's own schema (`msp.schema.json` sha256 `70c91759…`, the file spec
      003 read). open.
- [ ] **What Claude Code does with a prompt read mid-turn is unobserved**, so its composer
      sentence says the prompt joins the conversation and not that it is queued or steered.
      `a_mid_turn_prompt_to_claude_is_read_after_the_turn_ends` (T011) needs a paid live run,
      which is the owner's call. open.
- [ ] **The Agents surface's own composer (`components/ThreadPanel.tsx`) is unchanged**: it
      still disables Send while a turn is in flight on Codex, and Muse's new `turn_active` makes
      it do the same there. The spec named the Terminal's composer only. open.
- [ ] **`send_input` on the Codex app-server still steers a prompt sent mid-turn** (027's
      behaviour, kept). Plan Q6 asks whether `steer` should be the only caller of `turn/steer`;
      the controller decides. open.

## Spec 031: arena, converged 2026-11-17 against `74c3a12a`

Each task's own line is in `specs/031-arena/tasks.md`.

- [x] `GitService::resolve_tree` (T024), so Review can say "N lanes converged: identical diffs" from
      git's own trees. `a_branch_tip_resolves_to_its_tree_and_equal_content_gives_equal_trees`,
      real repository. Nothing reads it until T029. done, 2026-11-17.
- [x] A lane's cost words (T017, T018): `laneCost` in `ui/src/lib/arena.ts` says "$0.41" where the
      Thread priced its work, "tokens only, 3,902 tok" where it only counted, "not reported" where
      it said neither, and "not observed running in this window" for a lane this window never
      held. Evidence only, as `railCost`. Four tests in `arena.test.ts`; no surface reads it until
      T022. done, 2026-11-17.
- [x] The arena, launch to verdict (US1 to US4, #127): `tervin-work/src/store/arena.rs`, `tervin-app/src/work/arena.rs`,
      the launch window, the card and Review. done, 2026-12-22.
- [ ] A handoff given to an arena (T044, T045), and the merge queue's prefix (T046), wait on a
      packet digest and a merge queue, neither of which is built. open.


## Spec 002: deterministic agent routing, built 2026-11-19 as far as its reviews allowed

Built test-first on `wave-4-002-routing` from `42145c00`. Both protected surfaces, the board
schema (`routes`) and the IPC change (`LaunchPreview.route`, `.tervin/routing.toml`,
`route_rate`, `route_show`), were NO-GO after three rounds each, so none of them is in the tree;
`specs/002-agent-routing/plan.md`, "After round 3", names the finding each one waits on, and
each task's own line is in `specs/002-agent-routing/tasks.md`.

- [x] `agent_runtime::routing::route`, a pure function: the first enabled rule whose keyword
      (whole words, lowercased) or category matches picks a runtime, the profile is the person's
      own (`default_profile` first), an unavailable pick keeps its own `Located` sentence, and
      the sentence names the rule or the choice and never ranks. done, 2026-11-19.
- [x] `[[routing.rule]]` in `agents.toml`, carried forward by a Settings save; an unknown key,
      a duplicate id or a word that is not plain is a reported error. done, 2026-11-19.
- [x] `tervin route preview|run` from any shell, against `agents.toml` alone; `run` starts
      Claude Code or Codex with the task as one argument, never through a shell, and Ctrl-C
      reaches the agent. Driven through the real binary against fake CLIs. done, 2026-11-19.
- [ ] **The launch modal does not route**: it still opens on the first profile in the file,
      ignoring `default_profile`, and shows no rule. Deferred with IPC round 3. open.
- [ ] **`.tervin/routing.toml` is read by nothing.** Deferred with IPC round 3 (the consent
      recheck reads the digest and the consent at two moments). open.
- [ ] **No route is recorded or rated.** Deferred with board schema round 3 (the CLI's open
      changes a rollback-journal board's mode). open.
- [ ] **Not observed**: `tervin route run` against the real `claude` and `codex` (only `--help`
      and `--version` were read, to check the argv form), and anything in the window. open.
- [x] Issue #258 filed for the pre-existing defect the review found: the launch modal offers a
      shadowed profile row that never takes effect. done, 2026-11-19.

## Specs 010, 018 and 048: what is not built, and what nobody has seen (2026-12-22)

- [x] 018 US1: a Grill's questions, its Assumed list and Overturn, and a Codex Grill held read-only.
  done 2026-12-23 (#849).
- [ ] 018 T011: a Grill on Muse, an ACP agent or a routed host is still observed and read-only by prompt
  only. open.
- [ ] 018 US1: no real agent's Grill has been read, and Assumed has not been seen in the real window. open.
- [ ] 010: the Graph surface and its preview under a screen reader. Nobody has listened. open.
- [ ] 010: frame time on a real fleet. `tests/e2e/fleet-scale.e2e.ts` draws a synthetic one, fifty finished
      Threads and their tool calls, and has not been run (T050 needs an idle machine). open.
- [ ] 010: a graph with handoff edges at scale. The synthetic fleet has none. open.
- [ ] 048: a running command is drawn in the grid and becomes a card when it ends (049 Q6). open.
- [ ] 048: an agent started outside Tervin has no row of its own on Agents. open.
- [ ] 048: an MCP server that failed is said in Settings and not in the problem row. open.
- [ ] 048: a pane whose directory is outside the project says no branch; the pane header's tooltip says why.
      Decided, not a gap to fill without a host change.
- [ ] 048: the window is created on the dark ground (`tauri.conf.json`), so a light theme may flash dark at
      launch. Nobody has looked. open.
- [ ] 048: the redrawn menu-bar mark has not been seen in a real menu bar. open.
- [ ] 048: the dialogs and strips of T102 have been rendered in the `pnpm screens` harness only: the close
      question and the lost-supervisor strip. The multi-line paste and alternate-screen ones were seen
      in the real window on 2026-12-22; the open-path, scrollback and clipboard ones nowhere. open.

## What the real window showed and was not fixed (2026-12-22)

- [x] A launched Claude Code Thread's `can_use_tool` request was held by the host and the window was not told: it
      said "Nothing is waiting on you" until some other event made it read again. The arbiter now tells the window
      of every request it holds, once it is listed (`specs/fix-held-tells-window/plan.md`).
- [x] After a restart a Task in review cannot be read, "outside the open project", and Approve and merge is still
      offered: `worktree_roots` is filled only by the process that cut the worktree. What Tervin recorded is taken
      back, and Approve waits until the change was read (`specs/fix-window-851/plan.md`, #851).
- [x] 010: Trace draws a call held at a gate as running, and flags it as open for minutes, while it waits on you.
      The request names its call, and Trace draws that one waiting on you (#851).
- [x] 048: a launched Thread's request carries no pane, so the approval card in a pane cannot appear. A launched
      Thread has no pane, so the sheet is right; the spec promised otherwise and is corrected (#851).
- [x] 048: hint mode cannot label a link inside a finished command's card. It labels them where the card draws
      them (#851); a nested agent card's lines are not links and are not labelled.

## Spec 037: what was not verified in a real window (2026-12-26)

- [ ] 037: a preview with the network off. open (T107).
- [ ] 037: the rest of T107 was seen in the e2e build's own window with WebDriver input, not in `pnpm app` by a
      person's hand. open (T107).
