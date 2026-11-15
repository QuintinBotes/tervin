# Wave 1 review, round 1: specs 007, 008 and 009

Run by the owner on 2026-11-15 with `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-15-wave1-review-brief.txt` (codex-cli 0.169.0, model gpt-6.1-sol, reasoning effort none; 165,844 tokens) against 7657e03 on wave-1-review-gates. The final answer is recorded below unedited but for one change: the example URL with a username and password in it is written with `<password>` in place of the word the reviewer used, because the pre-commit secret scanner reads that form as a credential.

```

All three gates are NO-GO as written.

I read CLAUDE.md first, the relevant architecture sections, the gates and their supporting plans, research and tasks. HEAD is 7657e039; its changes since 5fc74f1 are review documents and tasks, so the cited implementation is unchanged. Code references below are to 5fc74f1. I changed no file and ran no test suite, container or authenticated provider request. CONFIRMED below means established by the code and the concrete input described, not experimentally reproduced.

007 — model and effort at every launch

The gate’s “What could go wrong” items:

- C1, preview/submit disagreement: REFUTED for the proposed retained-view assignment. Preview effort “high”, then submit the same ticket with “low”: work.rs:3511-3513 compares the whole draft and refuses it. With the same draft, the proposed assignment reads view.effort, so attempt_launch does not substitute another effort.

- C1, whitespace, case and empty rows: REFUTED for a fixed, ordinary catalogue. Inputs effort=" high " and effort="HIGH" fail exact membership against “high”; effort="", effort="   " and a missing field become None. The empty catalogue rows mean no override, not a runtime effort named "". See review-gate.md:75-82, codex/runtime.rs:140-162 and claude/mod.rs:128-138.

- C1, model without its own efforts: REFUTED under the specified fallback rule. A Claude model row with efforts=[] can use Claude’s runtime-wide “high”; a configured Codex model absent from its catalogue cannot, because Codex’s runtime-wide list is empty (codex/runtime.rs:366-370). Keep both cases in the tests.

- C1, argv exposure: CONFIRMED, with an important limit. thread_start({…, effort:"HIGH"}) currently reaches Claude’s --effort unchanged (commands.rs:4818; claude/mod.rs:443-446). Codex exec receives a TOML value through -c (codex/runtime.rs:582-593). These are argument values, not shell interpolation; “shell injection” would be the wrong finding. The Board membership check closes this only for the Board.

- C1, older window: REFUTED. A JSON draft omitting effort deserialises an Option as None. Deriving Default is not what supplies this serde behaviour.

- C1, schema/secrets: REFUTED for the added effort field itself. No persistence or credential source is introduced.

- C2, sanitised efforts: REFUTED for leakage from profile.env. The lists come from adapter launch options, not resolved profile environment. Codex labels/descriptions are catalogue output; Claude’s values are constants. This does not make arbitrary adapter output a secret-proof type.

- C3, declaration versus observation: REFUTED as a new capability upgrade. commands.rs:3382-3388 copies capabilities().model_selection; it does not observe selection working. Keep “adapter declaration” explicit. A configured Claude profile, before any discovery or Thread, is a concrete case where Supported here is a declaration rather than evidence from that launch.

- C4, credentials in models_absent: CONFIRMED beyond userinfo. Userinfo such as https://user:<password>@host/v1 is scrubbed by local/identify.rs:240-266 in the proposed arms. But https://host/v1?api_key=SENTINEL is not: that scrubber removes authority userinfo only. A refused connection puts shown into the absence sentence (local/mod.rs:680-681); an HTTP failure also includes the URL (local/mod.rs:480-484). The before-discovery constant is safe.

- C4, list/reason race: CONFIRMED. First return {"data":[{"id":"m"}]}, then start a refresh whose server accepts but stalls. local/mod.rs:460 immediately clears the models; the proposed absence sentence is not rewritten until discover completes. launch_options can return an empty list with None or the previous result’s reason. Codex has the same clear-before-refresh pattern at codex/runtime.rs:85-94.

- C4, older reader: REFUTED as a production compatibility problem. The proposed serde default accepts the older shape; nothing currently persists or deserialises LaunchOptions in production.

- C5, presence versus available: CONFIRMED as a reader-contract problem. An endpoint returning {"data":[]} has presence=Observed and available=false (local/mod.rs:534-546, :673-678). A Claude executable exiting 1 has the same combination. These are legitimate different questions, but the proposed colour and accessible label can communicate different answers unless the wording explains them.

- C5, timestamp: REFUTED as an equality break; Discovery has no PartialEq. However, a timestamp only dates the stated observation—it cannot strengthen its meaning.

- C5, secret reason: userinfo leakage is REFUTED by local/mod.rs:497-500; query/path credential leakage remains CONFIRMED as above.

- C5, old Discovery JSON: CONFIRMED as a deserialisation failure in isolation, but REFUTED as a current production migration blocker: there is no production reader of that older JSON. State that explicitly rather than inventing an observation as a default.

Additional findings and required changes:

P1 — Revalidation does not cover the new effort invariant.
crates/tervin-app/src/work.rs:4100

Input: preview model “m” with effort “high”; refresh Codex’s catalogue so “m” disappears or now offers only “low”; submit the unchanged draft and ticket. lifecycle_refusal still passes, and the retained “high” reaches the runtime. The ticket protects against changed input, not changed adapter offerings.

Before T009 starts, specify a submit-time model/effort validation against a coherent current catalogue snapshot. Refuse and require another preview on invalidation; never silently change the choice. Test both removal of the effort and removal of the model.

P1 — The composer remains an unchecked launch door.
crates/tervin-app/src/commands.rs:4818

Input: thread_start with a Claude model and effort="HIGH", or a Codex model that offers only “low” with effort="high". The host accepts it.

007 must close this before GO: its scope is effort at every launch, and its own argv discussion makes host validation load-bearing. Add the existing IPC command’s input semantics to the gate and use the same validation rule for composer and Board. UI filtering is insufficient.

P2 — “Observed” does not always mean “answered”.
crates/agent-runtime/src/registry.rs:352-373; crates/tervin-app/src/commands.rs: existing discovery constructors; specs/007-launch-choices/tasks.md:T025

Input: an executable file named aider on PATH with a nonexistent interpreter. Generic discovery only locates it; it never runs it, yet Presence::from(Located) becomes Observed and T025 counts it as “answered”. Claude/ACP can likewise retain path-based presence after a failed spawn.

Change the count wording to describe what presence actually establishes, or distinguish located from answered. “Checked HH:MM” must not imply a successful process reply.

P2 — Separate locks cannot provide the promised list/reason snapshot.
specs/007-launch-choices/tasks.md:T018; local/mod.rs:460, :788-805

Input: the stalled refresh above, or two concurrent discoveries finishing in reverse order. Updating a second Mutex eventually is insufficient.

Store and read models plus their state/reason coherently. Specify refresh-in-progress behaviour and concurrent-refresh ordering; exercise the real socket path with controlled completion order.

P2 — URL scrubbing is narrower than the secret claim.
crates/agent-runtime/src/local/identify.rs:240

Input: the saved query-key URL above. Either restrict accepted URLs to a credential form the scrubber covers, or use a display representation that omits credential-bearing query/path content. Apply it to models_absent and Presence reasons.

P2 — Membership alone assumes trustworthy effort spellings.
crates/agent-runtime/src/codex/runtime.rs:125-162, :590-592

Input: a catalogue row offering the literal effort value "\"high\"", selected unchanged by the window. Membership succeeds, but exec sends model_reasoning_effort="high", whose TOML interpretation differs from the literal selected value.

Specify accepted effort token syntax at the adapter boundary, or encode the value with verified string semantics. Add a real argv/protocol test; do not describe arbitrary catalogue strings as inherently safe bare words.

Verdict: NO-GO. Amend C1/T009 and the composer scope, C4/T018’s state model and URL handling, and C5/T025’s observation language before the blocked tasks start. These corrections can stay within the existing architecture; none requires an architectural change.

008 — container isolation

The gate’s “What could go wrong” items:

- IPC root: the proposed AppState root is correct. REFUTED for arbitrary-root selection when isolation_probe and isolation_defaults_save accept no root. Input {root:"/another/project",…} must not select that project. Use project_key consistently.

- Probe agent name: CONFIRMED underspecification. Input: default profile “claude”, selected launch profile “codex”, image containing only Codex. A probe using the default profile cannot substantiate agent_in_image for the launch. Bind observations to the actual in-image executable as well as image and tier.

- Unhardened version container: CONFIRMED. An image whose agent --version writes /probe succeeds under version_args’ defaults but fails under wrap’s read-only launch (isolation.rs:352-368 versus :193-231). Opening Settings starts that container if mount calls the proposed probe. Specify the trigger; observe=false does not mean “starts no container”.

- Probe/observation leaks: CONFIRMED. An image entrypoint running sleep 120 outlives a killed Docker client. The version run has no name; observe cleans up only when plan.name exists (isolation.rs:465-469), while for_worktree sets None (:176).

- ENTRYPOINT: CONFIRMED. Image ENTRYPOINT ["sh","-c","echo fake-version; sleep 120"] controls both the reported version and launch behaviour. Neither path overrides it (isolation.rs:352-368, :235). Specify and test the entrypoint contract for version, observation and launch.

- Stale observations: CONFIRMED. Observe image A under one daemon, then change Docker context or daemon configuration. A tier/image-only cache still presents the earlier evidence. It must be dated and attributed, not presented as a current guarantee.

- Probe secrets: REFUTED only for direct forwarding of profile environment: probe takes no such values. “None crosses” is too absolute for image-controlled version text. An image printing “credential=SENTINEL” sends that text into Probe and the proposed ledger detail.

- Store-level strengthen-only: CONFIRMED vacuity. Input: Settings saves Container, then Settings saves Worktree. The sole writer is exempt; repository files never call it. Enforce the repository precedence rule in launch preparation, not by an unexplained store caller exemption.

- File consent race: CONFIRMED. Display Dockerfile A and digest A; replace it with B; submit consentedDigest=A. The host must reread and compare, refusing the save. Storing A unchecked or silently storing B is wrong.

- File consent versus image: CONFIRMED. Consent to Dockerfile A, build/tag image A, then retag unrelated image B as tervin/project. The file digest still matches. Pinning the inspected image ID prevents a later tag change, but does not establish that this image was built from the consented file.

- Mount text: CONFIRMED for colon-delimited -v. Input host="/Users/owner/a:b" produces ambiguous volume syntax (isolation.rs:203-213). A comma is not a -v separator; after switching to --mount, however, host="/Users/owner/a,b" needs correct CSV encoding or refusal. Merely changing flags is insufficient.

- Docker socket/SSH mounts: CONFIRMED exposure, not an automatic reason to ban an owner’s explicit choice. Inputs extraMounts containing the Docker socket or /Users/owner/.ssh can defeat the expected isolation boundary. The preview and capability claim must account for that reach.

- Preview/argv agreement: CONFIRMED unresolved. The gate says attempt_launch composes the Plan and derives view.mounts (review-gate.md:238), after the person has already seen the preview. That cannot establish consent to the running Plan.

- Changed tier draft: REFUTED by work.rs:3511-3513. Changed probe/defaults/image/config with an unchanged draft remains CONFIRMED outside that comparison. Running the retained image ID itself is correctly protected by isolation.rs:235.

- Environment key "=": CONFIRMED in wrap’s generated argv: env key "A=SENTINEL", value "x" produces -e A=SENTINEL. But the actual adapters also apply that invalid key to the Docker client environment; the gate must not claim a demonstrated successful container assignment without testing that intervening spawn failure.

- Environment key beginning "-": REFUTED as Docker flag injection. "-e", "--privileged" supplies --privileged as the value of -e. Docker uses pflag’s required-value parsing, which consumes the next argument. Validate names anyway, but correct the stated exploit. [pflag parser](https://raw.githubusercontent.com/spf13/pflag/master/flag.go)

- ThreadPlacement persistence: REFUTED as a migration requirement. It is Serialize-only; old Threads lack placement. Remove T032’s invented serde-default migration. The destructuring-test compilation failures are CONFIRMED.

- Tier as approval: CONFIRMED if rendered that way. A Claude Container launch takes the no-hook branch (claude/mod.rs:498); Container must not imply approval or a functioning permission bridge.

- Schema batch without UPGRADES: REFUTED as a defect. Raising the version and adding CREATE TABLE IF NOT EXISTS to the batch is sufficient for a new, empty table. store.rs:677 requires the version increase; :694-712 runs upgrades then the batch. Do not add a redundant step just for symmetry.

- Older builds: CONFIRMED. A real schema-5 board opened by schema-6 becomes unreadable by every older build sharing board_db(), because store.rs:588-614 refuses the whole file. The number must be allocated at landing and never reused.

- Board versus configuration file: the board is a valid possible store, not a necessity. Its compatibility cost is real. Retain that choice only explicitly; moving to a configuration file is an architectural decision for the owner.

- Root spelling: CONFIRMED if any path bypasses project_key. Input /tmp/project and its canonical spelling otherwise create distinct rows.

- Schema secrets: REFUTED for direct environment-value columns. Host paths remain sensitive metadata; a mount path can itself contain a sentinel.

- finish_task_launch tier: CONFIRMED. Passing draft.isolation while wrapping another tier records a false Task. Pass the retained Plan’s actual tier (store.rs:1815-1816).

- Seal change: REFUTED. run.rs:359 seals intent as one existing field. New JSON keys change new rows’ contents, not the canonical format or old seals. Input agent output containing U+0000 becomes an escaped JSON sequence; a raw NUL in intent is separately refused by run.rs:508-535. Keep one nested isolation_detail value shared with the preview.

- Image/mount/version text in intent: CONFIRMED as image/user-controlled recorded data, not execution. It needs bounded handling and must not be advertised as incapable of containing a secret.

The numbered threats have the same dispositions: 1 needs environment validation; 2 needs launch-preparation enforcement and digest comparison; 3 needs observed-only wording; 4 is stale evidence; 5 needs a retained Plan and correct mount encoding; 6 needs container lifecycle ownership; 7 is the colon defect above; 8 remains unverified across UID mappings; 9 is the ENTRYPOINT defect. For threat 8, a host/worktree owned by UID 1000 with a daemon mapping that UID differently is the concrete case: retain Partial when the promised write ownership has not been observed.

Additional findings and required changes:

P1 — The reviewed Plan is not retained.
specs/008-isolation/review-gate.md:235-239; crates/tervin-app/src/work.rs:3500-3520

Input: preview image A and mount X; save defaults selecting image B and mount Y; submit the unchanged draft. Composing at attempt time can run B/Y under A/X’s ticket.

Put the complete launch Plan in PreparedLaunch before returning the preview. Derive the preview, argv, Task tier, placement and ledger detail from it. A fresh submit-time availability check may refuse it, never replace it.

P1 — Docker needs lifecycle ownership beyond the child process.
crates/agent-runtime/src/isolation.rs:176, :465-469; crates/agent-runtime/src/acp/mod.rs:304-305

Input: a named container running an agent that ignores stdin, followed by Stop, failed initialisation, cancellation or a client crash. Merely setting Plan.name does not make existing adapter shutdown kill that container.

Specify who owns the container identity, which paths remove it, how removal completion is observed, and what Stop reports if removal fails. Cover version and observation containers too, with bounded cleanup. This is an architectural lifecycle extension and stops 008 pending an owner-approved design.

P1 — Profile environment can change the daemon after the probe.
crates/agent-runtime/src/isolation.rs:187-239; crates/agent-runtime/src/runtime.rs:312-319

Input: probe the local daemon, then launch a profile with DOCKER_HOST=tcp://remote.example:2375, no overriding context, and an API key in its environment. apply_env applies both to the Docker client. It can contact a different daemon and send container environment there.

Bind probe, inspect, observe, launch and cleanup to the same explicit Docker destination/configuration; separate agent environment from Docker client controls. Include destination attribution in the retained Plan. Docker documents DOCKER_HOST and DOCKER_CONTEXT as client destination selectors. [Docker CLI documentation](https://docs.docker.com/reference/cli/docker/)

P1 — The protected-area inventory omits an approval-path change.
specs/008-isolation/tasks.md:110-112; crates/agent-runtime/src/claude/mod.rs:498

Input: otherwise identical Claude launches with Worktree and Container. One installs the permission hook; the other deliberately omits it.

“No rules-engine file” does not establish “no approvals change”. List and review this conditional removal of the native approval bridge, including the already-built supporting slice. It is not a shell-integration hook change.

P2 — The advertised time bound is wrong.
crates/tervin-core/src/binaries.rs:567-571; specs/008-isolation/review-gate.md:107

Input: a child exits near its limit after backgrounding a process that keeps stdout open. run_briefly_for_status may then wait another full limit. Cleanup’s Command::output at isolation.rs:468 is unbounded.

Replace the 75-second claim with a real end-to-end deadline, including lookup and cleanup, or document the actual bounds accurately.

P2 — The preview cannot carry the promised observation time.
specs/008-isolation/review-gate.md:223-232

Input: observe successfully at 10:00, preview at 12:00. CapabilityLevel::Supported contains no timestamp, and IsolationDetail has none. Add the evidence time/source needed by “observed on …”; do not stamp the preview time as the observation time.

Owner decisions remain open. I do not decide T002–T005 or T007. T002’s allowed-Claude default is unsafe to build on while the permission bridge and Stop behaviour are unverified. T003’s profile-named-directory default is also unsafe as a confinement claim: CLAUDE_CONFIG_DIR=/ or a shared account directory is still profile-named. T004’s no-git default is restrictive and honestly describable; T005’s probe-local evidence and T007’s unmet segment do not themselves require unsafe behaviour.

Verdict: NO-GO. Amend T019’s snapshot design, container lifecycle, entrypoint/probe execution and cleanup, client-environment separation, consent/image binding, mount validation and capability wording; correct T032 and the protected-area inventory. Resolve the storage compatibility decision explicitly. The lifecycle and Docker-destination ownership findings require architectural design, so 008 stops under its own review rule.

009 — Model providers

The gate’s “What could go wrong” items:

- Discovery source: CONFIRMED. Open the panel with a saved endpoint pointing at a recorder. Calling discover_snapshot to obtain the missing “snapshot’s discovery” sends requests and spawns probes (commands.rs:3422-3427). The host cannot both read a nonexistent retained result and spawn nothing. Choose the hook joining existing discovery with status, explicit display-only inputs, or a defined host cache.

- Login shell during status: CONFIRMED before the first PATH resolution, but the gate’s automatic-retry explanation is REFUTED. locate always calls login_search_path (binaries.rs:232-238); an empty cache starts the shell. A cached failure is returned unchanged (:338-340). Only an explicit retry_login_search_path forgets it (:390-405). A prior Thread launch can create that empty-cache condition.

- Status endpoint secrets: userinfo leakage is REFUTED when using Discovery.path; query/path-key leakage is CONFIRMED by the 007 URL input and scrubber limitation.

- Wire spelling: CONFIRMED. providerId="openai" does not name the proposed OpenAi snake_case variant, “open_ai”. Set and test one spelling across Rust and TypeScript.

- provider_test exposure: CONFIRMED, within the fixed table. Repeated invoke("provider_test",{providerId:"anthropic"}) calls can repeatedly execute login files and send the key to Anthropic. No supplied argument selects another host, path, header or variable. Invalid IDs fail; extra fields must never be consulted. The public test helper accepting a URL is not itself an IPC argument.

- Honesty: the proposed status handling REFUTES “401 means no key”. Input HTTP 401 must be Undecided with status; a shell timeout must be could_not_check. These are explicit required semantics, not existing implementation evidence.

- Consent: “no request at mount” is not established until the discovery-source conflict is resolved. A page script can invoke the command without a physical button press; describe the boundary honestly, without inventing a new approval mechanism.

- Discovery.endpoint secrets: userinfo scrubbing is REFUTED as a leak; query-key exposure remains CONFIRMED. A refused outcome correctly has no address (local/mod.rs:680-685).

- Duplicate outcome: CONFIRMED. {"data":[]} maps to both presence=Observed and endpoint.outcome=answered. Remove endpoint.outcome.

- Fixed shell marker: CONFIRMED. A .zlogout printing the known marker followed by “forged-key” comes after the probe and wins a last-line parser. Zsh documents logout-file execution on login-shell exit. [Zsh startup/logout behaviour](https://zsh.sourceforge.io/Intro/intro.html)

- Random marker as a complete hostile-rc defence: REFUTED. The rc file executes in the same shell and can inspect the command or replace printf. Random framing protects against accidental chatter, not a hostile shell controlling its own environment and output.

- Unset versus empty: CONFIRMED ambiguity. unset OPENAI_API_KEY and export OPENAI_API_KEY='' produce the same value-only output. Encode presence explicitly; decide separately whether an empty credential is usable.

- Nushell unset: CONFIRMED for the proposed direct $env.NAME spelling. An absent variable must take a safe optional-lookup branch that still emits an explicit unset answer.

- Identifier validation: REFUTED if implemented exactly as proposed. Names A;B, $(x), a newline and "" must fail before spawning. Production names come only from the provider table, not agents.toml.

- Secret memory: CONFIRMED documentation error. A sentinel key exists in shell/pipe/String/header/request buffers, without zeroisation guarantees. Replace “held nowhere” and “three places and no fourth” with the actual no-persistence/no-IPC/no-log promise.

- Shell side effects: CONFIRMED. An rc file containing touch ~/probe-ran executes on a press. The test must use real supported shells; /bin/sh alone cannot establish Zsh logout or Nushell behaviour.

- OUTBOUND count: CONFIRMED. Nine declared sites become ten. nothing_leaves_this_machine.rs:689-692 indexes an array ending at Nine; adding a tenth panics. Update the array, count wording and all three host descriptions together.

- Redirect: REFUTED for the proposed Policy::none(). Input 302 Location: https://other.example/models must return Undecided without contacting the target. The gate correctly identifies the danger of default following: reqwest strips Authorization across hosts but does not list these custom API-key headers among the removed headers. [reqwest redirect implementation](https://raw.githubusercontent.com/seanmonstar/reqwest/v0.12.24/src/redirect.rs)

- Proxy: CONFIRMED as an unspecified choice. Input HTTPS_PROXY=http://127.0.0.1:port redirects the connection through that proxy. For HTTPS without interception it sees CONNECT metadata, not the plaintext key. State whether the client honours proxies; do not claim an arbitrary HTTP proxy automatically reads TLS headers. Leave unsupported SOCKS behaviour unverified until checked.

- 200 non-list: CONFIRMED. {}, {"error":"bad"}, and {"data":[{}]} cannot honestly become “Connected, zero models” merely through local/mod.rs:574-592. Validate the provider-specific list shape and entries; valid empty lists remain successful.

- Google shape: CONFIRMED parser mismatch. {"models":[{"name":"models/gemini-example"}]} has no data array and currently parses as zero models. Add route-specific decoding.

- Counting: CONFIRMED limitation. A reply with a page of models plus a continuation token is a count in that reply, not a complete catalogue. Do not auto-paginate while promising one request per press.

- Newline key/error reasons: CONFIRMED test obligation, not a demonstrated reqwest leak. Input key="abc\nDEF" must fail header construction without sending or quoting it. HTTP 401 with body {"error":"bad key SENTINEL"} must not forward that body. without_credentials does not remove arbitrary header secrets.

- CLI verdict: CONFIRMED unverified. A stand-in CLI printing an unfamiliar JSON shape and exiting 0 must produce could_not_check, not Signed in. T012 must record real binary behaviour before defining recognised verdicts.

- CLI honesty and stray output: the proposed restricted result REFUTES automatic forwarding. A CLI printing an account address or key must have its output parsed and dropped. binaries.rs:535 discards stderr, but stdout remains available to the caller.

The Google host, GET /v1beta/models and x-goog-api-key are correct according to Google’s public documentation; GEMINI_API_KEY is the owner’s application-side variable choice. The wrong part is the shared parser, not that route. Google also paginates this endpoint. No authenticated live behaviour was verified here. [Models list reference](https://aistudio.google.com/api-reference/models/list-models), [Gemini authentication reference](https://ai.google.dev/api?authuser=6&hl=en).

Additional findings and required changes:

P2 — The promised CLI fallback cannot be selected.
specs/009-providers/plan.md:247-252; review-gate.md:168-203

Input: press Anthropic Test with its variable unset; the UI then offers “claude auth status”. Press again: provider_test receives the same provider ID, and the stateless host chooses the request route again.

Either remove that fallback from the plan or add a closed action selector validated against the provider row. Never accept arbitrary command text, URLs or variables.

P2 — A line protocol can truncate a key into a different valid key.
specs/009-providers/review-gate.md:290-301

Input: the login shell exports OPENAI_API_KEY containing abc, newline, DEF. Reading only the marker’s line can return abc and send it, bypassing the intended invalid-header rejection.

Specify framing that preserves the complete value and presence before validation. Add newline, carriage-return and multiline-value tests.

P2 — Output limits are missing.
crates/tervin-core/src/binaries.rs:544-547; specs/009-providers/review-gate.md:331

Input: rc code emitting unbounded stdout, or a fast HTTP 200 body containing millions of model entries. A timeout does not bound the accumulating Vec.

Set byte limits for shell, CLI and HTTP output and return could_not_check/Undecided when exceeded. Bound the complete operation, including body reading and pipe draining.

P2 — Status’s “spawns nothing” test does not prove its claim.
specs/009-providers/tasks.md:T007

Input: empty login-PATH cache and a shell rc file writing a sentinel, with the endpoint recorder receiving nothing. The currently described recorder assertion passes while a shell spawned.

Test the actual production status path with a real shell and observable side effect, not only a supplied locate closure or HTTP recorder.

Verdict: NO-GO. Before T006–T014 start, resolve discovery ownership and the nonspawning status path; define complete shell framing and empty/unset handling; fix provider-specific response validation, fallback selection, bounds, proxy policy and secret wording; update count ten and remove duplicate outcome. These can be resolved within the existing architecture; no architectural change is inherently required.

Cross-gate: keep Discovery.presence and remove endpoint.outcome, deriving endpoint failure meaning from presence; either 007/008 landing order preserves draft equality if rebased correctly, but neither protects against recomposed launch state; 008 additionally touches the protected approval bridge despite its “No” inventory, while 007 and 009’s listed implementation tasks add no other protected-area change.
```
