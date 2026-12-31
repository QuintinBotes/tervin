# Review round 1: Muse registered as an agent (#98)

Read-only Codex review of commit 7db145e19, 2026-12-29, one round. Verdict NO-GO, on what registration
made reachable. What was done with each finding, then the verdict as written.

| Finding | What was done | Test |
| --- | --- | --- |
| P1 1, the panel claims a gate before evidence | Fixed: `tervin_can_intercept` waits for the evidence the bridge waits for, and the panel says which is missing | `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide`, `a_drifted_schema_keeps_the_bridge_partial_after_resolved_by_user` |
| P1 2, the Ledger seals a refusal Muse never took | Fixed: the adapter reports delivery, and `Stopped` only once Muse credits the refusal on the tested version | `a_refusal_is_reported_as_stopped_only_once_muse_credits_it` |
| P1 3, the judge settles and the person is still asked | Fixed: the question is taken back when Muse settles it, or its session ends; a late answer "changed nothing" | `a_request_muses_judge_settles_is_taken_back_from_the_person` |
| P1, profile arguments change the command | Fixed: a bare word or `--` before `serve` is refused, and so is `--approval-judge` | `the_spawn_never_passes_a_disable_listen_or_no_session_log_flag` |
| P2, first run adds any `muse` | Fixed: the first run adds none; Settings offers it | `a_muse_on_path_is_offered_and_never_added_by_itself` |
| P2, Tasks cannot launch | Kept, as the review asks, and now said in `docs/AGENTS.md`, the changelog and the plan | none: an existing refusal |
| P2, resume after a restart | Fixed: a model the Thread ran on is not refused by a list nobody has read | `a_model_the_thread_ran_on_is_not_refused_by_a_list_nobody_has_read` |
| P2, reading models selects a cleared default | Fixed: only the choices are taken over | `opening_settings_reads_no_muse_models_and_a_press_reads_them_once` |
| P2, a refusal for the session | Fixed: only a choice for `once` is sent | `a_refusal_for_the_session_is_passed_over_for_one_that_refuses_once` |
| P2, isolation checks read the declared runtime | Fixed for containers and hosts, by program name. Open: a hand-written ACP profile of `muse acp` may still pass `--trust-workspace`; it predates this, and is T044's | `a_muse_profile_is_held_back_from_containers_whatever_its_binary` |
| P2, R12 says a person settled | Fixed in `research.md` and `tasks.md` | none |
| P3, schema version | Fixed | `another_release_on_the_same_schema_is_said_to_differ` |
| P3, two cache counts | Fixed: the input count is left out | `input_tokens_leaves_out_the_cached_ones_a_real_turn_counted_inside_it` |
| P3, `tervin ctl` may deny | Left: a decision made earlier, and deny only | none |
| Tests | The registered profile has a test, and the live probe fails on another profile | `the_registered_muse_starts_on_the_profile_seen_to_ask` |

The fixes have not been reviewed by Codex.

## The verdict

## Review of `7db145e19` — Muse Code registration

**Three P1 findings block registration.** The most serious is that Tervin can tell someone it stopped a command without knowing whether Muse accepted the refusal.

I reviewed the commit, the plan, R12, the runtime specification and the relevant launch and approval paths. This was a static, read-only review. I changed nothing, ran no tests and started no agent CLI.

Paths below are relative to `crates/agent-runtime/src/` (`runtime`) and `crates/tervin-app/src/` (`app`) unless otherwise specified.

### P1 — Permission and gate correctness

#### 1. The interface claims a gate before it has evidence

`runtime/muse/mod.rs:1714-1719`  
`ui/src/components/ThreadPanel.tsx:1292-1304`  
`ui/src/lib/threadstate.ts:125-130`  
`ui/src/lib/strings.ts:1678,1821`

Start a Muse Thread on 1.5.5 without issuing a command. Alternatively, start one on another version.

The registered arbiter makes `tervin_can_intercept` true immediately. The panel displays **“Tervin Rules gate this Thread”** and the Thread list can say Tervin holds its actions before they run.

The capability correctly remains `Partial`, but the interface independently claims the gate. That contradicts `docs/AGENTS.md:1080-1084` and the product rule in CLAUDE.md.

The explanatory paragraph does acknowledge unasked edits. The shield and unconditional tooltip still promise too much.

**Required change:** distinguish the ability to receive requests from observed enforcement. Make the panel and Thread list reflect the same evidence as the capability.

#### 2. The Ledger can record an enforced refusal that never reached Muse

`runtime/muse/mod.rs:1294-1313,1331-1351,1386-1408`  
`app/state.rs:5149-5159,5447-5464,5730-5741`

Concrete sequence:

1. Muse requests a shell command covered by a Tervin deny rule.
2. The arbiter records `Gate::EnforcedDeny`.
3. Muse offers no usable refusal, or rejects `approval/decide` with `-32053 approvalRequirementStale`.
4. The adapter reports that nothing was sent or that Muse refused the answer.

The Ledger already says the refusal was enforced. This is precisely the distinction the existing `decide_reporting` machinery addresses.

**Required change:** defer enforcement attribution until delivery and resolution establish that Muse accepted the refusal.

#### 3. A judge can settle a request while Tervin still offers to stop it

`runtime/muse/mod.rs:981-990,1042-1056,1294-1313,1386-1399`  
`runtime/muse/normalize.rs:372-409`  
`app/state.rs:5949-5952`

Consider this protocol sequence:

1. Muse sends `approval/request`. The arbiter waits indefinitely for a person.
2. Muse sends `approval/resolved` with `resolvedBy: "llmJudge"` and `policyResult: "allow"`.
3. Tervin removes the adapter's waiting entry, but leaves the arbiter's hold outstanding.
4. Someone presses Deny. Muse returns `-32051 approvalAlreadyResolved`.

Tervin now reports **“nothing was allowed”**, although Muse already reported an allowance.

R12 did not observe this race. The implementation and panel explicitly acknowledge that the judge can settle first.

**Required change:** withdraw the corresponding hold on external settlement, suppress late decisions and describe the actual settlement.

### P2 — User-visible correctness

| Finding | Concrete sequence and location |
|---|---|
| **First-run setup bypasses the version check** | Put an unrelated program named `muse` on PATH and start Tervin without `agents.toml`. Bootstrap adds and saves a Muse Code profile using the filename alone. `offered` cannot undo it. `runtime/profile.rs:608-613,795,842-855`, `app/state.rs:1720-1731`, `app/commands.rs:7045-7057`. |
| **Muse Tasks cannot launch** | Read the catalogue, choose a model and launch a Board Task. Muse inherits `observed_termination: Unsupported`, and Board refuses it regardless of the model. This also affects Task-based arenas, Grill and routed launches. `runtime/muse/mod.rs:640-659`, `runtime/runtime.rs:1270-1283`, `app/work.rs:8215-8222,10414-10421`. The instructions at `docs/AGENTS.md:357` are misleading. |
| **Resume fails after restarting Tervin** | Use the offered profile with no configured model, read the catalogue, select a model, start a Thread, quit and reopen. Resume validates the recorded model against the now-empty catalogue and returns “Choose a model offered by this profile.” `app/commands.rs:9804,10924-10930,8951-8956`, `runtime/runtime.rs:1355-1358`. |
| **Reading models can restore an unavailable default** | On a machine with Muse installed and Claude absent, let discovery clear the default Claude selection. Press Read Muse's models. `refreshAgentProfiles` selects Claude again. `ui/src/surfaces/settings/providers.tsx:160-161`, `ui/src/lib/store.ts:9395-9417,9443-9463`. |
| **A refusal can exceed the requested scope** | Supply `denied` with scope `session` and `abort` with scope `once`. Deny the request. The adapter chooses the session-wide denial first. `runtime/muse/protocol.rs:241-245`. FR-003 requires once-only answers. |

Keep Board's lifecycle refusal until termination has been demonstrated. Document the present Threads-only limitation in the meantime.

### Launch paths and pre-existing gaps

The ordinary registered path is sound in several important respects. Registration supplies `:ask-me`. Start and resume both send it, resume reasserts the approval mode, and the adapter refuses the explicit trust and permission override flags. See `runtime/registry.rs:216-221` and `runtime/muse/mod.rs:244-263,1480-1537`.

I found no ordinary native Muse path through the container or SSH preview checks, routines, review or routing that silently grants an approval. `HumanOnce` also excludes automatic grants from standing allowances.

Registration nevertheless exposes existing weaknesses.

- **P1 — Profile arguments can change the invocation.** A native profile with `binary = "muse"` and `args = ["exec", "--json"]` constructs `muse exec --json serve`. The documented headless subcommand receives `serve` as its prompt, outside the MSP startup that supplies `:ask-me`. See `app/commands.rs:9859-9860`, `runtime/muse/mod.rs:431-467` and `specs/003-muse-runtime/research.md:65-75`. This invocation follows from the code. Its live outcome remains unverified. Restrict native profile arguments to supported host options.
- **P2 — Isolation checks depend on the declared runtime.** A custom ACP profile using `muse acp --trust-workspace` receives a different runtime ID and avoids the native trust and container checks. A host Task configured with runtime `codex`, binary `muse`, a named model and no mode or effort reaches the bare remote CLI construction without `:ask-me`. See `app/commands.rs:7389-7413`, `runtime/isolation.rs:1216-1227`, `app/work.rs:9891-9905,9926-9934` and `app/remote.rs:1738-1754,1780`. These alternate-profile routes predate registration.
- **P3 — The control socket can answer without a person or matching rule.** An authorized client can list approvals and issue `tervin ctl answer <id> deny`. This is the existing intentional deny-only policy, confirmed at `app/ctl.rs:2450-2509`. It matters when attributing a decision to a person.

The Ledger and outstanding-hold defects above also existed in the previously unregistered adapter.

### Evidence, bridge and token accounting

**P2 — R12 overstates human participation.** `specs/003-muse-runtime/research.md:589-591` says a person settled first. The live test installs a scripted deny-everything arbiter at `crates/agent-runtime/tests/muse_session.rs:2238-2245`. The observation establishes that Muse credited Tervin's refusal and the marker was absent. It establishes no human interaction. The bridge likewise cannot distinguish a person's answer from a rule or socket denial.

**P3 — Numeric schema drift is unchecked.** `runtime/muse/protocol.rs:47-62` checks the release and fingerprint correctly. A host reporting 1.5.5, the tested fingerprint and `schema.version = 2` still passes. The recorded schema version is 1. A credited decision can therefore raise the bridge in this inconsistent case.

**P3 — `uncached_input` is correct for R12, with one remaining ambiguity.** The recorded result is **194 uncached input tokens**, from `38,067 − 37,873`. Missing totals, inconsistent totals, positive cache writes and subtraction underflow are handled conservatively.

However, `inputTokens = promptTokens = 100`, `cachedTokens = 80`, `cacheReadTokens = 90` produces 20 uncached plus 90 cached. The usage total becomes 110. Use the same cache figure throughout or suppress the ambiguous result. See `runtime/muse/normalize.rs:197-202,424-430` and `app/usage_by_work.rs:401-410`.

The model button itself correctly requires a press and presents the network and configuration uncertainty beforehand. Its refresh behavior needs the correction above.

### What the tests actually establish

- The offer test at `app/commands.rs:21278-21308` supplies synthetic discovery results. It misses bootstrap entirely.
- The host test at `crates/tervin-app/tests/task_on_host.rs:1856-1869` verifies a preview refusal using a test runtime. It does not exercise the registered adapter or a launch attempt.
- The fake session tests use `:test-profile` at `crates/agent-runtime/tests/muse_session.rs:29,217`. They do not establish that production registration always supplies `:ask-me`.
- The live probe at `crates/agent-runtime/tests/muse_session.rs:2231,2281-2297` can pass when `:ask-me` never asks and `:read-only` subsequently gates. It was useful for discovery. It is insufficient as a regression test for the chosen production profile.
- Missing cases include judge-first settlement while a real hold exists, rejected refusal delivery against the Ledger, numeric schema drift, resume after catalogue loss and Board launch with the actual Muse runtime.

The registration should wait for truthful gate presentation, refusal accounting and settlement handling. The single observed refusal supports a narrower capability than the application currently presents.

**NO-GO**