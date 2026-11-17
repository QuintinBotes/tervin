# Wave 1 review, round 4: 007 GO, 009 GO, 008 NO-GO on two recovery points

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-review-brief-round4.txt` (codex-cli 0.169.0; 189,483 tokens) against 7428c9a on wave-1-review-gates. The final answer is recorded below unedited.

```

Read-only review; no files changed. I checked the cited code at HEAD, locked dependency sources, 4e91de2’s provider table, and the relevant architecture sections. I did not run implementation tests or Docker scenarios.

For each gate, G means its review-gate.md, P its plan.md, T its tasks.md; for 008, D means architecture-decision.md. CLOSED below closes the original finding; new defects are listed separately.

For 007:

007-9 CLOSED — G:527 requires a successful HTTP/HTTPS parse before printing an origin; other inputs receive the constant fallback.
007-14 CLOSED — G:504 applies that display to Discovery.path, reasons, notes and LaunchChoice notes.
007-N1 CLOSED — G:532 applies the same condition to origin_of, authority_of and port_of.
007-R3-1 CLOSED — G:614 specifies unsupported-scheme helper tests; G:620 adds production discovery coverage.
007-R3-2 CLOSED — G:542 accurately limits the promise to removing URL components, explicitly excluding credential detection in hostnames.
007-R3-3 CLOSED — G:548 accurately records redirect following and the configured-origin meaning of the existing note.

I found no remaining userinfo, path, query or fragment disclosure through the amended helpers and listed surfaces. Losing the scheme condition would fail the blob and ftp assertions. The recording-listener case also checks that blob:http:// causes no connection.

New finding, P3, non-blocking — specs/007-launch-choices/review-gate.md:537.

Concrete input: “http://127.0.0.1:1234/” followed by 65,536 ASCII “a” characters followed by “/v1”. normalise_base_url accepts it; Url parses it; display_origin prints http://127.0.0.1:1234. Reqwest subsequently rejects the request in try_uri: locked http 1.5.0 rejects URI strings longer than 65,534 bytes.

Thus “the condition is the one reqwest applies before it sends” accurately identifies reqwest’s scheme check at client.rs:2581. The following “exactly the ones reqwest will request” overstates its sufficiency. This is explanatory wording, not a redaction defect. Say it matches reqwest’s permitted schemes and identifies the intended initial origin; other validation or transport failures can prevent sending.

007 verdict: GO, with that non-blocking wording note.

For 009:

009-3 CLOSED — G:282 requires 007’s round 3 helper before displaying cached addresses.
009-8 CLOSED — T:177 adds the blob EndpointRow.address assertion and explicitly requires 007 T018’s round 3 form.
009-29 CLOSED — G:233 puts lock acquisition, snapshotting and filesystem resolution on the worker; the caller stops waiting at its deadline.
009-N1 CLOSED — G:257 bounds outstanding workers; G:789 prevents the runner from spawning after its shared deadline.
009-R3-1 CLOSED — G:243 preserves one coherent cache snapshot, G:252 removes the unsupported causal explanation, and G:336 specifies the deadline regressions.

The eight-worker bound and its stated resource rationale are sound. Eight permanently stalled workers can exhaust this lookup facility until process exit, but callers still receive an honest bounded failure. That stated limitation is acceptable.

I found no specified provider_test path that starts a CLI from a late lookup result outside the shared deadline. An answer at the last instant still passes through the runner’s pre-spawn deadline check.

The sleeping resolver is an acceptable deadline test: it exercises the production waiting mechanism, and G:341 plainly says that no real filesystem was stalled. This meets CLAUDE.md’s testing standard for the claim being tested.

The address dependency is stated both at T008, T:177, and under Dependencies, T:484.

New findings: none.

009 verdict: GO.

For 008:

008-33 CLOSED — G:222 requires 009’s whole-lookup deadline; T:152 names the amended dependency.
008-35 CLOSED — D:726 corrects both runtime identities; D:767 applies config-location refusals to every mount.
008-36 CLOSED — D:365 persists the pinned cleanup identity before spawning; D:386 establishes startup and per-release quarantine.
008-N1 CLOSED — D:327 transfers client shutdown ownership with the guard; D:365 supplies durable restart recovery.
008-N2 CLOSED — D:528 explicitly withdraws the remaining credential-locality claim.
008-N5 CLOSED — G:222 and T:152 apply the repaired lookup to the probe.
008-N6 CLOSED — D:726 holds claude-code regardless of the executable’s filename.
008-R3-1 CLOSED — D:734 requires container_hold to read the adapters’ constants; T:130 tests the renamed native binary.
008-R3-2 CLOSED — D:327 specifies exclusive guard ownership and D:344 requires client termination before removal and confirmation.
008-R3-3 CLOSED — D:365, D:386 and D:414 resolve the original missing-record/current-socket recovery input. The new recovery defects below remain.
008-R3-4 CLOSED — D:770 checks every source by written and canonical spelling, including ancestors and profile-named locations.
008-R3-5 CLOSED — D:584 refuses both selectors without running docker; D:589 otherwise asks the CLI for its resolved endpoint.
008-R3-6 CLOSED — D:802 states the owner/mode-bit checks and explicitly says ACLs were not read.
008-R3-7 CLOSED — D:528 marks the stronger locality clause superseded and explains why.

For cancellation, I found no remaining specified adapter exit that leaves an abandoned client without a shutdown owner. The late-create residue is correctly described: docker run obtains the create result before issuing start, so a create completing only after client termination cannot subsequently be started by that client. It runs no container process. This agrees with the [Docker CLI run implementation](https://raw.githubusercontent.com/docker/cli/master/cli/command/container/run.go).

The T002 predicate covers either Claude runtime with any binary name. The complete-mount comparison resolves the stated spelling, symlink and containment inputs. Refusing home-directory mounts follows the owner’s decision; excluding .codex and .gemini is consistent with the explicitly Claude-scoped closed list. The hard-link limitation is expressly disclosed.

The recorded Docker observation supports the disputed precedence answer for the observed installation. Refusing the conflicting selectors answers round 3’s input without choosing either precedence. Asking docker itself otherwise is consistent with the decided “docker’s own default” contract.

I found no remaining operative locality or ACL-check overclaim, and no additional unlisted protected category.

Two new blocking findings remain.

P1, blocking — specs/008-isolation/architecture-decision.md:428.

Restart recovery does not establish that the process it kills is the launch’s docker client.

Concrete input: a valid orphaned record names tervin-launch-thr_0123456789abcdef0123456789abcdef. The process table also contains an unrelated, owner-started process:

8123 /usr/bin/python3 /Users/owner/container-notes.py --name tervin-launch-thr_0123456789abcdef0123456789abcdef

The specified matcher selects PID 8123 and sends SIGKILL. The container name is available to diagnostic commands and is not exclusive evidence of process ownership. Even an exact argument-pair match would accept this input. The named restart-client test contains the intended docker client, without a decoy that would expose this defect.

Before GO, replace command-line text alone as killing authority with attributable client identity, checked again when signalling; leave ambiguity quarantined. Amend A1 part 7, its gate answer, P’s recovery amendment and T050, including a negative process-attribution test. This requires architectural completion of A1’s restart attribution; the owner’s session-ownership decision can stand.

P2, blocking — specs/008-isolation/architecture-decision.md:387, combined with D:277 and D:318.

Successful launches’ recovery records inherit failed-launch retirement.

Concrete ordering: a successfully launched Task reaches Review with committed changes and a clean checkout; Tervin crashes; restart reads its record; the reaper stops the surviving client and confirms container removal. D:387 gives every record to the reaper, while D:318 expressly retains part 3’s rule: after confirmed removal, retire the checkout, delete the branch and release the claim and port.

Non-force worktree removal succeeds for that clean checkout. Git can preserve its unmerged branch, but the Task still names a checkout that recovery deleted. Approve then fails at work.rs:1564 when it canonicalises that path. Confirmed container cleanup did not establish a failed launch or authorise retiring completed work.

T050 tests failed-launch retirement and refusal while recovery is outstanding; it does not test successful recovery preserving a Review Task’s checkout.

Before GO, distinguish container cleanup obligations from failed-launch disposition. Recovered successful or uncertain launches must retain their checkout and board ownership for the existing verdict/reconciliation paths; automatic failed-launch retirement needs evidence that this was a failed launch. Amend A1 parts 3/7, P and T050, with a successful-recovery case and a crash-before-outcome-recording case. This completes A1’s recovery architecture without changing the owner’s decisions.

008 verdict: NO-GO, including the decided and completed designs, for exactly those two recovery defects. The original round 3 inputs are otherwise resolved.

Cross-gate: The required landing order is explicit in 009 T:177/:484 and 008 T:130/:152/:267; T051’s helper prerequisites appear in Dependencies rather than being repeated in its own paragraph. No permitted dependency order introduces another compiling-tree claim gap. The combined submit test and catalogue-first, Plan-second order before any claim remain unchanged at 007 G:788 and 008 T:130; they remain sufficient.
```
