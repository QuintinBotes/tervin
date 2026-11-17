# Wave 1 review, round 2: specs 007, 008 and 009

Run by the owner on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt` (codex-cli 0.169.0; 584,881 tokens) against ce69d93 on wave-1-review-gates. The final answer is recorded below unedited.

```

All three gates remain NO-GO.

I reviewed HEAD ce69d93 read-only, including CLAUDE.md, round 1, the relevant architecture sections, the amended gates, plans and tasks, the cited implementation, and 4e91de2’s models.rs. The intervening changes are documents only. I changed no file and ran no test suite, container or authenticated provider request. CLOSED below means resolved in the proposed design, not implemented or experimentally verified.

007 — model and effort at every launch

Here G means specs/007-launch-choices/review-gate.md; T means its tasks.md.

007-1 CLOSED — G:114-118 retains the preview’s effort and compares the submitted draft.
007-2 CLOSED — G:82-85 specifies exact membership after filtering an empty choice.
007-3 CLOSED — G:93-98 specifies the fallback; T:65 tests both configured-model cases.
007-4 CLOSED — G:86-101, G:141-147 and G:187-205 cover the launch doors and adapter boundary.
007-5 CLOSED — G:206-207 correctly attributes missing Option handling to serde.
007-6 CLOSED — Agreed, no change; G:208.
007-7 CLOSED — Agreed; G:684 limits the claim to the absence of profile environment values.
007-8 CLOSED — G:299-300 and G:313-321 explicitly say “adapter declaration”.
007-9 OPEN — G:428 reuses origin_of. Configuring https://host\key\SENTINEL/v1 makes that helper return https://host\key\SENTINEL, retaining the credential-bearing path.
007-10 CLOSED — G:376-401 puts the list, state and generation under one lock.
007-11 CLOSED — Agreed, no production reader; G:461-462.
007-12 CLOSED — G:547-560 defines the four pairs and requires available ⇒ Observed.
007-13 CLOSED — G:578-580 limits what the timestamp establishes.
007-14 OPEN — The same https://host\key\SENTINEL/v1 input reaches the endpoint reason through G:581-583’s origin rule.
007-15 CLOSED — G:585-589 explicitly chooses no fabricated presence default.
007-16 OPEN — With profile.model="m", preview m, then withdraw m from the catalogue and submit effort=None: G:90 still accepts m because it equals configured_model. G:125-127’s blanket withdrawal promise is therefore false.
007-17 CLOSED — G:141-154 checks both composer and handoff launch targets before creation or packet consumption.
007-18 CLOSED — G:538-545 and G:567-568 correctly say “found”.
007-19 CLOSED — G:392-401 defines Reading and last-started refresh wins; G:477-483 specifies controlled-order tests.
007-20 OPEN — https://host\key\SENTINEL/v1 survives the proposed origin helper, including model-row notes covered by G:424-432.
007-21 CLOSED — G:187-205 specifies a sufficient token boundary and checks every builder.
007-22 CLOSED — Agreed: these corrections fit the existing architecture; G:699.

New findings and remaining corrections:

P2 — The proposed display-origin function is not a URL parser.
specs/007-launch-choices/review-gate.md:428; crates/agent-runtime/src/local/identify.rs:206-214.

Input: https://host\key\SENTINEL/v1. origin_of splits only on /, ? and #, so its “authority” includes \key\SENTINEL. HTTP URL parsing treats those backslashes as path separators. The configured string is accepted unchanged by normalise_base_url at local/mod.rs:595-607, so the proposed absence sentences, Discovery.path and model notes still disclose it.

Use the request URL parser to obtain and serialize the origin, with a constant fallback on failure. Test backslash paths and malformed schemes as well as ordinary path/query/userinfo inputs.

P2 — The withdrawal contract contradicts the configured-model exception.
specs/007-launch-choices/review-gate.md:90 and :125.

Input: profile.model="m"; catalogue initially lists m; the next catalogue removes it; submit the retained m with no effort. choice_refusal accepts it. This is an explicit exception, not a snapshot race.

The design should retain the useful configured-model escape but state precisely that revalidation refuses choices lacking either current catalogue membership or explicit profile authorization. Add the withdrawal test with a configured model so the exception cannot be mistaken for catalogue validation. If unconditional catalogue withdrawal refusal is intended instead, the rule must change.

The other requested checks:

The lifecycle and choice checks use the same LaunchOptions value under G:102-108. I found no interleaving that gives launch_options a list and absence sentence from different generations under the specified lock/generation design, nor an empty list without its state sentence.

The composer and handoff are the two callers reaching the single existing config.effort assignment at commands.rs:4818. Board adds the other assignment. Checking named models does change accepted command inputs: thread_start(model="future-model", effort=None) currently forwards that name and would now refuse it unless configured in the profile. The normal current picker offers catalogue values; configured defaults remain possible. Stale picker selections will now fail instead of launching.

The token grammar is sufficient for unchanged string interpretation through Codex’s TOML-or-string fallback. Claude argv and app-server JSON do not intrinsically require that grammar, but applying the common token contract there is consistent. It does not establish that a future token is supported; membership still supplies that check. The quoting comment is wrong for the documented parser: quoted TOML strings lose their delimiters. Current upstream source confirms that behavior; I did not execute the installed CLI. [Codex override parser](https://raw.githubusercontent.com/openai/codex/main/codex-rs/utils/cli/src/config_override.rs)

The five Discovery constructors support the proposed invariant. Generic and ACP availability follows a located path; Claude/Codex successful spawns become Observed; local availability requires Answered with models. “Found” is truthful for all four displayed pairs.

007 verdict: NO-GO. Before its [REVIEW] tasks start, replace the textual origin extraction and reconcile the withdrawal wording/tests with the configured-model exception. Neither requires an architectural change.


009 — Model providers

Here G means specs/009-providers/review-gate.md; T means its tasks.md.

009-1 CLOSED — G:165-175 defines a cache written only by existing agents_discovery.
009-2 CLOSED — G:176-184 specifies a nonspawning lookup holding LOGIN_PATH across check and lookup.
009-3 OPEN — Cached Discovery.path still leaks \key\SENTINEL for https://host\key\SENTINEL/v1 until 007’s origin helper is corrected.
009-4 CLOSED — G:59-64 matches the lowercase serde spelling and test in 4e91de2.
009-5 CLOSED — G:268-290 closes both selectors and excludes extra IPC fields from the body.
009-6 CLOSED — G:292-294 specifies the correct 401 and timeout meanings.
009-7 CLOSED — G:295-300 accurately states the window trust boundary.
009-8 OPEN — The address inherited from Discovery.path has the same backslash-path counterexample; G:363-367.
009-9 CLOSED — G:344-351 removes the duplicate outcome and reason.
009-10 CLOSED — G:405-424 replaces fixed-marker/last-line parsing.
009-11 CLOSED — G:433-440 expressly disclaims protection against an rc file controlling its shell.
009-12 CLOSED — G:409-413 and G:425-431 distinguish unset, empty and unusable.
009-13 CLOSED — G:414-418 uses optional nushell lookup and records its verification limit.
009-14 CLOSED — Agreed, no change; G:398-401.
009-15 CLOSED — G:449-453 and G:664-681 correct the memory promise.
009-16 CLOSED — G:459-476 specifies real-shell tests for the named shells and observable side effects.
009-17 CLOSED — G:547-555 and T:270-278 move the counts, numeral array and three hosts together.
009-18 CLOSED — Agreed, no change; G:560-563.
009-19 CLOSED — G:526-537 correctly selects no_proxy().
009-20 OPEN — G:514 accepts {"models":[{"name":"models/"}]}, counting an entry with no model identifier.
009-21 OPEN — G:514 rejects {"nextPageToken":"next"}: models is absent and the object is not {}. That is the empty-repeated-field case combined with a continuation.
009-22 CLOSED — G:519-520 counts entries in this reply and prohibits automatic pagination.
009-23 CLOSED — G:568-572 checks keys before headers and excludes non-success bodies from reasons.
009-24 CLOSED — G:636-641 requires recorded CLI verdicts and rejects unfamiliar successful output.
009-25 CLOSED — Agreed; G:646-649 parses and drops bounded CLI output.
009-26 CLOSED — G:521-524 correctly records the distinction between reference checking and live observation.
009-27 CLOSED — G:264-275 makes the CLI fallback selectable through a validated closed action.
009-28 CLOSED — G:419-431 preserves the complete value before usability validation.
009-29 OPEN — T:311 still calls spawn_name. With an unread LOGIN_PATH, that reaches the old unbounded PATH probe before the bounded CLI runner.
009-30 CLOSED — G:220-230 specifies the production-path test in its own binary, including a positive spawn control.
009-31 CLOSED — Agreed: these corrections need no architectural change; G:764.

New findings:

P2 — CLI resolution escapes both new bounds.
specs/009-providers/tasks.md:311; crates/tervin-core/src/binaries.rs:282, :334-351 and :544-571.

Input: invoke provider_test(openai, cli_status) with no cached login PATH and a .profile that backgrounds an endless stdout writer. spawn_name → which → locate first runs search_path_from using unchanged run_briefly. Its reader uses unbounded read_to_end; a background writer can retain that pipe after the lookup stops waiting. The subsequent CLI’s 64 KiB cap and 1500 ms deadline do not govern this subprocess or reader.

Resolve the CLI using a nonspawning cached lookup, or include resolution and its lock acquisition in one bounded operation. No path in provider_test should reach the old unbounded PATH runner.

P2 — The amended probe breaks fish login shells.
specs/009-providers/review-gate.md:409-418; specs/009-providers/tasks.md:234-238.

Input: SHELL points to fish, Tervin lacks OPENAI_API_KEY, and config.fish contains “set -gx OPENAI_API_KEY example-key”. The proposed POSIX if/then/fi and ${NAME+set} probe cannot run in fish. Reusing shell selection with only a nushell exception returns could_not_check for a usable key.

Add a fish probe using fish’s own presence and conditional syntax, preserving the same complete-value framing, and a real-fish test that skips explicitly when absent. Fish is already a Tervin shell; its syntax is intentionally non-POSIX. [Fish variable and conditional differences](https://fishshell.com/docs/current/fish_for_bash_users.html)

P2 — Google’s decoder mishandles the edges of its stated mapping.
specs/009-providers/review-gate.md:514.

Inputs: {"models":[{"name":"models/"}]} and {"nextPageToken":"next"}. The first passes without naming a model. The second is rejected although the design’s own empty-repeated-field rationale also applies when another response field remains present.

Require a nonempty model component after models/. Define the absent-models case alongside validated continuation fields, while continuing to reject error-shaped objects. The continuation-only empty-page form is an inference from the documented response schema and ProtoJSON mapping, not an observed live reply. [Google response schema](https://aistudio.google.com/api-reference/models/list-models), [ProtoJSON default-field omission](https://protobuf.dev/programming-guides/json/)

The other requested checks:

discover_agents has one production caller, agents_discovery at commands.rs:3432. Nothing in the amended design requires another discovery to populate status. locate_cached’s specified lock scope prevents retry_login_search_path from clearing the cache between its check and lookup. The test’s locate("sh") control does exercise shell startup even though sh is on the inherited PATH: locate reads login_search_path first.

The framing does not truncate multiline keys and makes no remaining hostile-rc authenticity claim. Fish is a syntax-coverage gap, not a marker-forgery finding.

The principal response shapes agree with the public references: Anthropic data/id with has_more, OpenAI data/id without documented pagination, and Google models/name with nextPageToken. Their empty arrays remain valid. [Anthropic list reference](https://platform.claude.com/docs/en/api/models/list), [OpenAI list reference](https://developers.openai.com/api/reference/resources/models/methods/list)

In locked reqwest 0.12.28, no_proxy at async_impl/client.rs:1427-1430 clears explicit proxies and disables automatic system proxies. It covers HTTP_PROXY, HTTPS_PROXY and ALL_PROXY. The proposed HTTP body cap and total request timeout close the identified HTTP bounds problem; the remaining bounds escape is CLI lookup.

009 verdict: NO-GO. Before T006–T014 and T023 start, correct the CLI resolution path, add fish framing, repair Google’s two decoder cases, and require 007’s corrected origin implementation before displaying cached addresses. These are changes within the existing architecture.


008 — Container isolation, including the decided A1, A2 and A3 designs

Here G means specs/008-isolation/review-gate.md; T means its tasks.md; D means specs/008-isolation/architecture-decision.md.

008-1 CLOSED — G:132-136 consistently keys commands and storage by the AppState project’s canonical root.
008-2 CLOSED — G:138-144 and G:187-194 bind observations to destination, tier, image and agent.
008-3 CLOSED — G:146-155 separates Read from hardened CheckImage.
008-4 CLOSED — G:177-179 and D:99-110 assign names, labels and bounded removal to the short-container owner.
008-5 CLOSED — G:157-162 overrides ENTRYPOINT and CMD on every container route.
008-6 CLOSED — G:187-194 dates and attributes evidence; G:205-207 limits its meaning.
008-7 CLOSED — G:208-212 correctly describes bounded image-printed text.
008-8 CLOSED — G:261-273 moves precedence to launch preparation.
008-9 CLOSED — G:275-282 requires reread/comparison at save and launch preparation.
008-10 CLOSED — G:288-299 separately pins image identity and labels provenance honestly.
008-11 CLOSED — G:304-315 specifies --mount and explicit delimiter/control-character refusals.
008-12 CLOSED — G:317-324 names socket, home and SSH widening in the preview.
008-13 OPEN — With worktrees_dir a symlink to /Volumes/worktrees, the retained mount uses the symlink spelling but wrap’s -w uses the later canonicalized config.cwd.
008-14 OPEN — The same symlinked worktree-directory input passes the uid:gid check but still changes the working-directory argument independently of the retained Plan.
008-15 CLOSED — G:434-444 validates names and withdraws the unverified successful-assignment claim.
008-16 CLOSED — Agreed; G:439-444 corrects the pflag explanation.
008-17 CLOSED — G:539-546 and T:175 remove the invented migration and update destructuring tests.
008-18 CLOSED — G:34 and G:550-553 list the approval change and prohibit tier-as-gate wording.
008-19 CLOSED — Agreed; the selected file storage at D:38-40 avoids this schema change altogether.
008-20 CLOSED — D:38-40 chooses the file and keeps the board at schema 5.
008-21 CLOSED — D:292-303 specifies the selected configuration-file approach.
008-22 CLOSED — G:132-136 and G:621-624 require project_key consistently.
008-23 CLOSED — Agreed; G:335-337 acknowledges sensitive path metadata.
008-24 CLOSED — G:662-666 and T:109 use the retained Plan’s tier.
008-25 CLOSED — G:677-694 keeps one nested value and correctly explains the unchanged seal.
008-26 CLOSED — G:696-702 bounds image text and withdraws the secret-free claim.
008-27 CLOSED — G:732-738 and T:130 require observed host ownership before upgrading the level.
008-28 OPEN — A failed agent initialization followed by failed container removal still reaches the host’s ordinary failed-launch cleanup path.
008-29 OPEN — The symlinked worktrees_dir input leaves -w derived from canonicalized LaunchConfig.cwd, rather than a retained guest working directory.
008-30 OPEN — An ACP initialization timeout with unsuccessful docker removal returns a launch error; work.rs:4024-4038 can retire the checkout and release the claim while termination remains unconfirmed.
008-31 OPEN — DOCKER_HOST=unix:///tmp/docker-forward.sock, where that socket forwards to another machine’s daemon, passes A2 while forwarding credentials off-machine.
008-32 CLOSED — G:34 and T:16-20 explicitly inventory the previously omitted native approval bridge.
008-33 OPEN — Start a login-PATH probe that holds LOGIN_PATH for approximately 19 seconds, then invoke Read. G:169’s blocking locate_cached lock acquisition can exceed Read’s ten-second deadline.
008-34 CLOSED — G:393-400 and G:476-477 carry the actual check-return time.
008-35 OPEN — T:108 still adds the profile-named config directory and permits the undecided Claude default. A profile with CLAUDE_CONFIG_DIR=/ exercises the recorded unsafe default.
008-36 OPEN — The failed-initialization/removal-failure input remains unresolved under A1, and the locally addressed forwarding socket defeats A2’s locality claim.

New findings and required corrections:

P1 — A1 does not define safe failed-launch behavior when removal fails.
specs/008-isolation/architecture-decision.md:120-134; crates/tervin-app/src/work.rs:4017-4038.

Input: a containerized ACP peer ignores stdin and never answers initialize. The adapter stops its docker client, but removal cannot be confirmed because the daemon stops answering. Returning an ordinary RuntimeError reaches attempt_launch’s failure branch, which attempts worktree retirement and releases the Task claim. There is no registered session whose shutdown_and_wait the host can subsequently consult.

The same problem must be addressed in Claude’s failed initial delivery, Codex exec’s failed/cancelled launch, and app-server initialization/start failures. App-server currently discards shutdown_and_wait errors at app_server.rs:619, :655, :664 and :680; those failures cannot remain discarded after removal becomes part of that result.

Specify a distinct “container termination unconfirmed” launch outcome carrying the cleanup identity. Preserve the checkout and claim, retain a reconciliation record, and prohibit fallback/retry as a fresh launch until cleanup is confirmed. Cleanup for cancelled launch futures must remain owned after the caller disappears. This is an architectural completion of A1, not merely another rm call.

A1’s successful-session Stop wording is otherwise right: removal failure must return the explicit uncertainty message, and work.rs:1520 retains registration and checkout. The reaped notification must represent client reaping plus container cleanup, rather than publishing the current client-only result first.

I found no ordinary PID-reuse sequence that deletes another live build’s correctly attributed container under the conservative sweep rule: the live owner starts before its container. Preserve that ordering check and leave uncertain attribution alone. It does not solve the failed-launch case while the owning Tervin process remains alive.

P2 — A2 establishes a local socket address, not a local daemon.
specs/008-isolation/architecture-decision.md:215-232.

Input: a Unix socket /tmp/docker-forward.sock forwards to /var/run/docker.sock on another machine; DOCKER_HOST names that local socket. Every --host and daemon-ID comparison can succeed while container environment values reach the remote daemon.

Pinning is correct for preventing context/environment redirection between calls. Its locality conclusion is stronger than its evidence. Before GO, A2 must either define how an accepted socket is attributed to the intended local Docker service, or have the owner explicitly accept a “local socket; upstream locality not established” contract. That is an architectural clarification of the selected A2 promise.

The split of environment validation from destination ownership is sound: T048 can reject profile controls within the existing adapter/config boundary, while A2 owns destination identity. The split does not itself prove daemon locality.

P2 — The retained Plan omits the guest working-directory decision.
specs/008-isolation/review-gate.md:418-426; crates/agent-runtime/src/isolation.rs:230.

Input: the user relocates worktrees with a symlink from paths::worktrees_dir() to /Volumes/worktrees. Preview retains mounts at the original spelling. attempt_launch canonicalizes the checkout/cwd at work.rs:3930-3952, and wrap then emits -w /Volumes/worktrees/<id>, although that guest path was not mounted there. Matching uid:gid does not catch this; the container can fail before its agent starts.

Retain the guest working directory alongside the mounts and use it for docker’s -w. Define canonical source-path handling before preview, and refuse a changed mapping at submit rather than deriving a new guest location.

P2 — A3’s selected writer does not provide the promised whole-file atomicity for concurrent saves in one process.
specs/008-isolation/architecture-decision.md:294-303; crates/tervin-core/src/paths.rs:216-239.

Input ordering: save A opens isolation.toml.tmp-<pid>; save B encounters that same name, removes it as “left over”, and creates its replacement. A then renames B’s temporary file while B is still writing it. A can report success while a preview reads B’s partial TOML and treats the defaults as unusable.

Serialize this file’s read/modify/write operations within a process and prevent a concurrent writer’s temporary file from being mistaken for a stale one. Keep the explicitly accepted cross-build whole-file last-writer behavior separate from this defect. Also distinguish missing defaults from unreadable/malformed existing defaults in the preview path: an unreadable saved Container setting must not silently become an effective Worktree default merely because Settings would show an error.

A3’s location, per-project fields and older-build behavior are otherwise specified: D:294-303 and T:185 put the file under config_dir, ignore unknown keys, treat missing as absent and malformed as unusable, while older builds ignore the file. The valid-file precedence rule prevents .tervin content from lowering a saved setting. No board migration is needed. These corrections preserve the selected A3 architecture.

P2 — The probe deadline does not bound waiting for LOGIN_PATH.
specs/008-isolation/review-gate.md:168-175; specs/008-isolation/tasks.md:130.

Input ordering: existing discovery starts a login shell; that shell exits near ten seconds after backgrounding a process retaining stdout, so the unchanged PATH runner waits another drain interval while holding LOGIN_PATH. Read then calls locate_cached and waits for that lock beyond its own ten-second deadline.

Use a nonblocking or deadline-aware cached lookup for the probe. Returning “could not check while PATH discovery is in flight” is sufficient. Keep check and lookup under one acquired guard; do not wait outside the probe’s budget.

P1 — The amended launch task still builds on the two explicitly unsafe undecided defaults.
specs/008-isolation/tasks.md:108; specs/008-isolation/plan.md:169-177.

Inputs: a Claude profile with no observed container permission bridge; and a profile setting CLAUDE_CONFIG_DIR=/ or a shared account directory. T019 explicitly constructs its Plan using those defaults despite the round 1 warnings recorded immediately beside them.

Before T019 starts, either obtain the owner’s T002/T003 decisions or make the dependent behavior unavailable pending those decisions. Merely repeating the warnings does not close 008-35. A1’s new Stop design does not establish Claude permission requests or config-directory confinement.

The remaining checks hold as proposed: Read starts no container; explicit entrypoints suppress image ENTRYPOINT/CMD; observation keys and Evidence prevent cross-agent/image/daemon evidence reuse; consent is compared rather than silently updated; image labels are described as labels; finish_task_launch and placement use the retained tier; the Ledger adds one nested JSON value without changing Run::canonical. No additional protected area was found beyond the listed IPC and approval changes.

008 verdict: NO-GO, including the decided designs. Complete A1’s unconfirmed-cleanup outcome, resolve A2’s locality claim, repair A3’s concurrent-save/error behavior, retain the guest cwd, bound cached lookup acquisition, and stop T019 building on undecided unsafe defaults. A1 and A2 require architectural amendments or clarification. A3’s storage choice can stand; its implementation contract needs correction.

Cross-gate: The 007→009 presence/origin dependencies are stated in 009 tasks.md:416-418, and 009→008 helper dependencies are stated directly on T049 at 008 tasks.md:130; however, make T048, T050 and T051 prerequisites of enabling T019, rather than allowing T048 afterward, and land the Task/placement tier changes with that enabling change—T019 before lifecycle ownership otherwise permits a compiling tree whose “observed termination” still concerns only the docker client. Preserve both 007’s single current-options validation and 008’s retained-Plan validation in attempt_launch, with a combined regression test in whichever lands second; rebasing signatures alone does not enforce that. The task file lists reveal no additional unlisted CLAUDE.md protected area.
```
