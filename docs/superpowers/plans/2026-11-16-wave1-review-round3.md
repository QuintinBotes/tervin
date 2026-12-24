# Wave 1 review, round 3: specs 007, 008 and 009

Run on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-review-brief-round3.txt` (codex-cli 0.169.0; 266,273 tokens) against the round 3 amendments on wave-1-review-gates. Two copies ran (one started by the owner, one by the coordinating session, which stopped its own when this finished). The final answer is recorded below unedited.

```

Read-only review: no files changed. I checked the cited source at HEAD, the provider table in 4e91de2, and the relevant architecture sections. This is a source and design review; I did not run the implementation tests, installed CLIs, fish, or Docker scenarios.

For each gate below, G means review-gate.md, T means tasks.md, and D means architecture-decision.md in that spec’s directory.

For 007:

007-9 OPEN — normalise_base_url accepts blob:https://s3cr3t.invalid/v1 unchanged. The proposed display_origin prints https://s3cr3t.invalid, exposing text from the configured URL’s path.
007-14 OPEN — the same blob URL puts that path-derived address into Discovery.path and the “Could not establish what is at …” note.
007-16 CLOSED — G:123 specifies the exact exception and retained authorisation; G:114 passes prepared.profile.model; T:71 tests both configured-model cases.
007-20 CLOSED — G:479 changes model-row notes, and G:498 covers the unidentified row’s authority. The original HTTP backslash input no longer leaks through either.
007-N1 OPEN — accepting every tuple origin misses blob URLs, whose tuple origin is recursively obtained from their path; the input above defeats G:488.
007-N2 CLOSED — G:128 states membership-or-profile-authorisation, with current effort validation; T:71 distinguishes withdrawal from the configured-model exception.
007-N3 CLOSED — G:240 and T:77 require correcting the comment from the upstream parser as read, without claiming an installed-CLI observation.
007-N4 CLOSED — G:182 and T:76 explicitly make refusal of an unlisted, unconfigured composer model intentional.
007-N5 CLOSED — G:728 specifies both checks, their order, and independent plus combined refusals.

Additional finding, P2 — A blob origin can disclose the configured path.
specs/007-launch-choices/review-gate.md:488

Input: blob:https://s3cr3t.invalid/v1.

In locked url 2.5.8, origin.rs:20 parses a blob URL’s path as another URL and returns that URL’s origin. Thus the proposed helper prints https://s3cr3t.invalid even though the original URL has no host: that text belongs to its path. Reqwest rejects blob requests at async_impl/client.rs:2581, but Discovery’s undecided branch still carries the displayed address.

Require an HTTP or HTTPS scheme before printing a tuple origin. Use the generic fallback for other schemes, consistently across display_origin and the related helpers. Add this input to the production discovery-string tests.

For HTTP and HTTPS inputs, I found no remaining syntactic path, query, fragment or userinfo escape through authority_of, the unidentified display_name, or Display after without_url(). Reqwest’s Display does not print its source chain after removing the URL.

A hostname can itself carry a credential, for example a token-bearing subdomain. A parser cannot determine that semantic meaning. The promise should remain removal of URL components, rather than universal credential detection. Initial HTTP(S) request origins agree with the parsed display; existing redirect following can still send a later request elsewhere.

The specified choice_refusal implements the amended withdrawal rule. I found no submission outside that rule that it accepts. Retaining prepared.profile.model is correct because the launch also retains that profile’s executable, environment and permission mode. The upstream Codex parser confirms TOML-first parsing and string fallback; its quoted strings lose their delimiters. [Codex override parser](https://github.com/openai/codex/blob/main/codex-rs/utils/cli/src/config_override.rs)

007 verdict: NO-GO. Before its [REVIEW] tasks start, amend C4, the plan and T018 to handle unsupported schemes without deriving a displayed address from a blob path. No architectural change is needed.


For 009:

009-3 OPEN — a cached Discovery for blob:https://s3cr3t.invalid/v1 still displays https://s3cr3t.invalid after the currently specified 007 dependency lands.
009-8 OPEN — the same input reaches EndpointRow.address through cached Discovery.path.
009-20 CLOSED — G:580 requires a nonempty model identifier, and G:585 expressly refuses models/.
009-21 CLOSED — G:580 accepts a continuation-only empty page; G:587 refuses other absent-models shapes and non-string tokens.
009-29 OPEN — with a resolved login cache and an inherited PATH beginning with a stalled filesystem, locate_cached enters blocking metadata lookup after acquiring the guard and can exceed 1500 ms.
009-N1 OPEN — the same filesystem input escapes the new lookup deadline, although the old shell-probe escape is removed.
009-N2 CLOSED — G:464 specifies fish syntax and complete quoted expansion; G:522 requires real-fish tests with explicit absence handling.
009-N3 CLOSED — G:580 and G:585 cover both decoder edges, with the cases specified at G:659.

Additional finding, P2 — The deadline bounds lock acquisition, but not the lookup under the lock.
specs/009-providers/review-gate.md:203

Concrete input: LOGIN_PATH already contains a successful answer; inherited PATH starts with /Volumes/paused/bin; that filesystem withholds metadata replies for five seconds.

locate_cached acquires LOGIN_PATH and calls locate_with. The unchanged path is locate_with → resolve_in → is_executable_file → std::fs::metadata, at binaries.rs:251, :169 and :219. None receives a deadline. Consequently:

The CLI action exceeds its shared 1500 ms deadline before reaching run_briefly_bounded.
A second status lookup times out behind that cached lookup and says PATH discovery is in flight, although no discovery is running.
The same helper can exceed 008’s probe deadline.

Make the caller’s deadline cover filesystem resolution too, with late results unable to start a CLI. Preserve the coherent cache snapshot, and use a contention reason that does not assert discovery unless that is known. This needs an implementation-contract correction, not a new architecture.

The amended provider path contains no specified route into spawn_name, which, locate, search_path_from or either old runner. The request action’s login-shell read uses the new bounded runner directly. The output-cap contract closes the earlier unbounded reader problem.

The own-binary test proves its stated no-spawn case: status and the CLI action execute before the positive control, while the cache remains unread. It does not prove the lookup deadline once a cache exists.

I found no ordering with retry_login_search_path or login_path_is_resolved that changes the cache beneath an acquired guard. The remaining problem is blocking filesystem work and the resulting inaccurate contention explanation.

Fish’s quoted list expansion agrees with its exported representation, including path-variable colon joining. Empty lists become an empty, unusable value rather than unset; the framing preserves multiline values. Ordinary greetings cannot replace the marker record. Pwsh and tcsh cannot execute this POSIX probe normally, so could_not_check is the appropriate result. Arbitrary startup code controlling stdout remains the expressly documented limitation. [Fish expansion rules](https://fishshell.com/docs/current/language.html#quoting-variables), [fish set semantics](https://fishshell.com/docs/current/cmds/set.html)

Google’s resource pattern is models/{model}, and its GetModel binding is models/*, supporting the single-segment condition. ListModelsResponse has models and nextPageToken; ProtoJSON omission of an empty repeated field supports the continuation-only form. That remains a schema-based inference, not a live observation. [Google model schema](https://github.com/googleapis/googleapis/blob/master/google/ai/generativelanguage/v1beta/model.proto), [Google service schema](https://github.com/googleapis/googleapis/blob/master/google/ai/generativelanguage/v1beta/model_service.proto), [ProtoJSON omission rules](https://protobuf.dev/programming-guides/json/#presence-and-default-values)

The origin dependency is explicit at T:165 and T:453, including the required amended version. Its ordering is sufficient; its prerequisite still needs the 007 correction above.

009 verdict: NO-GO. Before its [REVIEW] tasks start, correct locate_cached’s whole-operation deadline and contention wording, and require 007’s further corrected display helper. Fish and Google need no further design change. No architectural change is needed.


For 008:

008-13 CLOSED — G:494 canonicalises the future checkout location; G:504 retains workdir; G:508 compares the realised mapping.
008-14 CLOSED — G:508 refuses a changed mapping independently of uid:gid.
008-28 CLOSED — D:226 introduces the distinct failed-launch outcome; D:254 keeps the checkout, branch, claim and allocation.
008-29 CLOSED — G:504 and G:507 derive -w from retained Plan.workdir.
008-30 CLOSED — D:231 covers failed ACP initialisation, and D:254 prevents ordinary failed-launch cleanup for ContainerUnconfirmed.
008-31 CLOSED — D:431 adopts the owner’s narrower socket contract. A forwarding Unix socket no longer contradicts that contract.
008-33 OPEN — a cached lookup performing metadata on the stalled /Volumes/paused/bin filesystem can exceed Read’s deadline after acquiring LOGIN_PATH.
008-35 OPEN — runtime_id="claude-code", binary="/opt/agents/claude-work" misses the stated hold; an extra mount of ~/.claude also bypasses the claimed no-config-directory rule.
008-36 OPEN — restart onto another default socket leaves an old container undiscovered and the memory-only refusal map empty; a verdict can then retire its checkout.
008-N1 OPEN — dropping app-server open after spawn can run removal before the client creates its container; restart recovery also depends on successful enumeration of the current socket.
008-N2 OPEN — D:384 still says Option 1 keeps every forwarded credential on this machine; unix:///tmp/docker-forward.sock remains its concrete counterexample.
008-N3 CLOSED — G:494, G:504 and G:508 define the retained guest path and refusal of changed or linked project mappings.
008-N4 CLOSED — D:508 serialises read/change/write; D:514 gives independent temporary files; D:528 distinguishes absent, read and unusable defaults.
008-N5 OPEN — the stalled-filesystem lookup above still escapes the probe’s deadline; polling only the mutex does not bound locate_with.
008-N6 OPEN — the native Claude profile with runtime_id="claude-code" and a differently named binary is still offered Container under D:549.
008-N7 CLOSED — T:249 requires T045–T051 first and T019/T020/T032 together; T:121 repeats that enabling constraint.
008-N8 CLOSED — G:581 and T:121 retain both submit checks and require the combined test when 008 lands second.

Additional finding, P1 — The Claude hold checks the wrong native runtime ID.
specs/008-isolation/architecture-decision.md:549

Concrete agents.toml profile: id="work", name="Work", runtime_id="claude-code", binary="/opt/agents/claude-work". The host binary and the image’s claude-work executable both run Claude Code.

The native adapter’s actual RUNTIME_ID is "claude-code" at claude/mod.rs:60; the bootstrap profile uses it at profile.rs:153. Neither the stated runtime test nor the filename test matches this profile. It reaches the native adapter’s container branch without the required observation.

Use "claude-code" in the hold predicate and test a native profile whose binary has another name. This corrects the implementation of the owner’s decision; it does not require an architectural change.

Additional finding, P1 — The cancellation guard does not own client termination.
specs/008-isolation/architecture-decision.md:276

Concrete ordering: app-server open spawns docker, installs its child reaper, and waits for initialise. The launch future is dropped before docker has created the container. The guard’s removal runs first; rm and inspect observe no container. The still-running docker client subsequently creates it.

The specified guard owns an identity and starts remove; it does not stop and reap the client first. In the existing app-server code, the child belongs to a spawned task and the stop sender remains in Shared. Dropping open does not itself stop that child.

The guard must transfer ownership of client shutdown/reaping as well as container cleanup to a surviving owner. Successful cleanup must not be recorded while that client can still create the container. Complete A1’s cancellation architecture accordingly.

Additional finding, P1 — Restart recovery loses unconfirmed ownership when enumeration cannot find the old container.
specs/008-isolation/architecture-decision.md:293

Concrete input: a containerised Task reaches Review and its container remains running. Tervin crashes. Before restart, the default context changes from socket A to socket B. The startup sweep successfully lists B, finds no old container, and creates no reaper entry. Approve then sees neither a registered session nor an unconfirmed entry and can retire the checkout still mounted by the container on A.

The same missing-entry problem occurs when listing the original daemon fails. Labels cannot reconstruct ownership until that daemon answers, and the proposed map is memory only. work.rs:1372 treats absent registration as no session to stop; the new refusal depends on an entry existing.

Define durable recovery of the pinned destination and cleanup identity, and establish recovery/quarantine before release or retirement paths become available. Failed enumeration must preserve uncertainty. This requires architectural completion of A1’s restart design, while retaining the owner’s session-ownership choice.

Additional finding, P2 — Extra mounts bypass the stated T003 refusal.
specs/008-isolation/review-gate.md:520

Concrete input: a non-Claude profile with saved extra_mounts binding /Users/owner/.claude to /home/agent/.claude.

G:500 canonicalises this source. G:364 permits extra mounts, and its widening checks do not refuse ~/.claude. Removing automatic config-directory composition therefore does not establish that no Plan mounts a config directory.

Apply the decided hard refusals to the complete mount set, including recognised config directories supplied through extra mounts and symlinks. Add that input to the no-config-directory test. No architectural change is needed.

Additional finding, P2 — Default resolution differs from Docker when both selector variables exist.
specs/008-isolation/architecture-decision.md:402

Concrete environment: DOCKER_CONTEXT=orbstack and DOCKER_HOST=unix:///tmp/other.sock, with the orbstack context pointing elsewhere.

Docker gives DOCKER_CONTEXT precedence. The amended algorithm selects DOCKER_HOST instead, contrary to its claim to resolve the socket Docker would use. [Docker selector precedence](https://docs.docker.com/reference/cli/docker/#environment-variables)

The rest of the design follows the environment/context reading, rather than an unconditional compiled-in /var/run/docker.sock. Keep that reading and correct its precedence, including tests with both variables present. Subsequent host pinning and profile DOCKER_ refusals are otherwise specified consistently. This needs a resolution correction, not a different destination architecture.

Additional finding, P2 — The future T003 preview overstates its permission check.
specs/008-isolation/architecture-decision.md:589

Concrete filesystem layout: an owner-owned mode-0700 directory has an ACL granting another account read/search access.

The rule deliberately does not inspect ACLs, but the proposed preview says Tervin checked that the directory is closed to other accounts. State the actual mode-bit check and include the ACL limitation in that sentence. The directory’s acceptance under an expressly limited check does not establish the stronger displayed claim.

Additional finding, P3 — One locality claim remains uncorrected.
specs/008-isolation/architecture-decision.md:384

Input: the accepted Unix socket forwards to another machine. The recommendation still says it keeps forwarded credentials on this machine. Remove that sentence or mark it explicitly superseded by the decided contract.

A3’s changes resolve the reported concurrent-save and unreadable-default defects. The UUID temporary name also fixes the shared writer mechanism for agents.toml, terminals.toml and mcp.json; the amended paths.rs:529 test has the right new expectation.

The guest-directory design resolves the cited symlink cases. A repointed worktree ancestor is refused, and a project_subdir resolving through a checkout symlink fails the canonical equality check. The protocol cwd and -w consequently agree for accepted mappings.

The four discarded app-server results are explicitly covered at D:245; fallback is prohibited until cleanup succeeds. Codex exec’s per-turn removal and delayed successful reaped publication are specified correctly. Those corrections do not close the cancellation and restart gaps above.

008 verdict: NO-GO, including the decided and completed designs. Before its [REVIEW] tasks start, complete A1’s cancellation ownership and restart recovery; correct the native Claude runtime predicate; enforce T003 across the relevant mount set; fix its ACL wording; correct Docker selector precedence and the remaining locality sentence; and depend on the repaired lookup deadline. A1 needs architectural amendments. A2’s narrower contract, A3’s storage choice, and the owner’s T002/T003 decisions can stand.

Cross-gate: The combined test is sufficient to fail when either submit check is lost, and catalogue-first then Plan, before any claim, is right. The amended dependencies are explicit at 009 T:453 and 008 T:143/:253, and the enabling order at 008 T:249 prevents the identified landing-order gap; the functional blockers above remain even in that order. I found no additional unlisted CLAUDE.md protected category in the amended task file lists, including A1’s adapter reap changes and A3’s write_private change.
```
