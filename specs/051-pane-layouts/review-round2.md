# Spec 051 review, round 2

Run on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-051-review-brief-round2.txt` (codex-cli 0.169.0; 157,523 tokens) against a32d5b4 on spec-051-pane-layouts. Two copies of this brief ran at once (one started by the owner, one by the coordinating session); this is the first to finish. The final answer is recorded below unedited.

```

Reviewed branch spec-051-pane-layouts at a32d5b4. No files changed. These are design verdicts; none implies the unbuilt routes exist. I treated #190 as the stated external dependency, not as a defect to fix here.

1. Round 1 findings and answers

1 — CLOSED. Matching against this request’s Member::Layout entries, without joining the supplied handle, closes it. review-gate.md:51.

2 — CLOSED. Discovery retains the text from its digest-producing read; committed_layout returns that buffer. plan.md:109-110.

3 — CLOSED for layouts. O_NOFOLLOW at each component below the held .tervin directory rejects the internal file-link example. Other members’ existing policy is explicitly unchanged.

4 — CLOSED for layouts. Component-by-component openat traversal prevents replacing a not-yet-opened ancestor with a followed link; already-open directories remain held. plan.md:109.

5 — CLOSED. take(MAX_MEMBER_BYTES + 1) bounds the actual read, including growth after fstat.

6 — CLOSED. O_NONBLOCK prevents waiting for a FIFO writer; fstat of the opened handle rejects nonregular objects before reading.

7 — CLOSED. The route no longer reads the layout again.

8 — CLOSED. The response remains text, root and digest; Rust interprets no pane.

9 — CLOSED. committed_layout checks Given against found.digest.

10 — CLOSED. The satisfies Record<keyof SavedPane, …> table makes adding an unclassified SavedPane field a compilation failure. Building panes from kept fields prevents unknown fields leaking through.

11 — CLOSED. Classification precedes parseSnapshot, preserving evidence of forbidden keys with malformed values.

12 — CLOSED. Copying name in paneFromSaved fixes the shared opening path, not merely the committed parser.

13 — CLOSED for the original, steady-state symlink escape. The host resolves the directory, checks containment and reports the fallback. The later spawn race remains a separate limitation, discussed below.

14 — CLOSED in the amended design, conditional on #190 landing before T041. Review refusal and delivery refusal address separate boundaries.

15 — CLOSED. React text rendering is preserved explicitly.

16 — CLOSED. Explicit addition checks the broadcast’s current tab tree.

17 — CLOSED. Both entry points call the exclusion-aware toggleBroadcast(); neither supplies optional exclusion information.

18 — CLOSED. “Never grows by itself” correctly permits explicit, scoped, deduplicated additions.

19 — CLOSED. Zero or one eligible member leaves broadcast off and produces an explanation.

20 — CLOSED. The brief now correctly describes one group confirmation and identifies the secure-input coverage.

21 — CLOSED. The existing Bridge lifecycle remains the only transport.

22 — CLOSED. The design and tests now use project-or-home containment.

23 — CLOSED. The send-text statement is corrected; split carries neither text nor submit.

24 — CLOSED. The audit remains best effort and records a request to the window.

25 — CLOSED under the amended Cc delivery invariant and #190 dependency. Checking only newly appended CR/LF is no longer the argument.

26 — CLOSED. Pruning later references is a sound third option. Forgiving restore supports retaining the first ownership, and cloning a saved pane could duplicate its reviewed command. That reasoning justifies this choice; it does not make round A’s alternatives inherently incorrect.

27 — CLOSED for the reported committed-input stack overflow. The explicit walk precedes recursive reconstruction. Bounds on local sessions and locally saved layouts remain outside the chosen scope.

28 — CLOSED for a directory already missing when checked. The host answers missing and the review discloses root fallback. Deletion after the final check is still possible.

29 — CLOSED for withdrawal or changes while the review is open and before Open’s revalidation. The second read prevents opening the previously cached snapshot under stale consent. This is a revalidation point, not a transaction extending through later PTY creation.

30 — OPEN. Rejecting nonfinite or nonpositive input weights does not ensure valid output fractions.

Concrete input: a two-leaf split with sizes:[1e308,1e308]. Both inputs are finite and positive. rebalance sums them to Infinity and returns [0,0]. Also, sizes:[5e-324,1e308] produces [0,1]. Same-direction flattening can underflow positive products too.

The disagreement with imposing MIN_FRACTION is sound: a drag minimum need not govern restored layouts. The conclusion that input validation alone closes malformed output fractions is not sound.

31 — CLOSED. The inert sentinel detects an environment leak that ZDOTDIR alone could conceal.

32 — CLOSED. T042 now requires both the control-character execution regression and actual pwd observations.

33 — CLOSED as a record of the disposition of round 1. The amendments and skipped scaffolding exist; this does not settle the round 2 verdicts.

2. Numbered claims

(a)1 — HOLDS. review-gate.md:51-55 specifies matching only against the request’s discovery. The existing workflow_in pattern at commands.rs:10207 demonstrates the compatible implementation boundary.

(a)2 — HOLDS. plan.md:109-110 connects retained text, digest and consent through the same Workspace. A rewrite after discovery cannot replace that retained buffer.

(a)3 — HOLDS for the specified runtime reader: anchored component opens, no-follow flags, nonblocking final open, handle-based type check and bounded read. plan.md:109. The source-scanning guard is weaker than a proof that future code cannot write; see 3b.

(a)4 — HOLDS. plan.md:110 returns text, canonical root and digest. Rust’s existing header parser at workspace_dir.rs:803 need not acquire pane semantics.

(a)5 — HOLDS. The core checks Given for found.digest before returning text.

(a′)1 — HOLDS as a bounded filesystem observation. The specified checks reject absolute/empty/NUL inputs, resolve relative paths, require a directory and compare canonical containment. The disclosure argument is supported by confined_to_project at commands.rs:10660: it already names an outside resolved destination. This answer is not a durable directory capability.

(a′)2 — HOLDS as an acknowledgement of the residual, not as containment protection. A resolved pathname is still interpreted again by pty_spawn.

(b)1 — HOLDS. plan.md:114 specifies raw classification and explicit construction. With those fields absent, paneFromSaved at store.ts:4487 supplies no file-selected program, arguments or environment; TerminalPane.tsx:4043 consequently takes the login-shell path.

(b)2 — DOES NOT HOLD as the unconditional spawn-location claim.

Concrete sequence: review cwd:"src"; both directory checks resolve it to /repos/shop/src. After the final answer, rename src and replace it with a link to /tmp/elsewhere. The later spawn follows that pathname and starts outside the repository. Alternatively, delete src after the answer; portable-pty can silently select $HOME, as plan.md:90 already records.

(b)3 — HOLDS for the stated Cc class, conditional on #190. plan.md:115 refuses the command individually, preserves the original for review, and omits it from delivery. Bidirectional format characters are a separate review-integrity problem.

(b)4 — HOLDS with the file-wide reading of the limits given in plan.md:113: depth is checked per tree; total nodes and panes are bounded across the file, before deserialise.

Make that counter scope explicit in implementation. Resetting the pane counter per tab would admit 33 one-pane tabs despite the claim that a file cannot open more than 32 panes. Existing T040 tests do not distinguish these interpretations.

(b)5 — HOLDS. plan.md:117 explicitly changes planRestore’s ownership rule across all tabs, including collapsing empty later tabs.

(b)6 — DOES NOT HOLD. The finite-positive input check still feeds unsafe arithmetic in panes.ts:579 and panes.ts:595. The sizes examples under row 30 reach PaneTree with zero shares.

(b)7 — HOLDS. The shared name-copy fix is explicit. Existing sinks use React text, including WorkspaceDirectory.tsx:210 and Toast.tsx:48. This establishes escaping, not faithful visual presentation of bidi characters.

(b)8 — DOES NOT HOLD in its unqualified “after a directory changed” form. Open’s reread-and-compare procedure holds as specified, but the directory can change after its last answer and before spawn, using the sequence under (b)2.

For stable missing/outside answers, “or a refusal” should mean a route-level failure, not an unchanged DirectoryAnswer refusal. Otherwise the documented, reviewed root fallback could never open.

(c)1 — HOLDS. Moving the exclusion decision into toggleBroadcast() closes the palette/chord discrepancy. plan.md:98.

(c)2 — DOES NOT HOLD if “fans out to nobody” is read literally. The intended membership policy does hold.

Concrete membership: A and B are eligible shells; focused C is an excluded agent. Broadcast [A,B] is switched on, but typing in C fans out to nobody, deliberately. Also, two eligible pane records can both be exited or have no reachable backend; broadcastTargets at TerminalPane.tsx:1833 skips them.

The claim should promise at least two eligible members, with delivery state disclosed separately.

(c)3 — HOLDS. plan.md:102 requires an active broadcast, current membership in its tab tree and deduplication.

(c)4 — HOLDS. The existing member snapshot policy, secure-input hold and per-target paste framing require no weakening. Relevant delivery code is at TerminalPane.tsx:1807, :1833 and :1913.

(d)1 — HOLDS. ctl.rs:494 and :519 control the listener; its socket mode is 0600 at :1096.

(d)2 — HOLDS as open-tab’s validation policy. ctl.rs:1023 canonicalizes; :1037 checks directory type; :1048 uses project-or-home containment. It has the same later pathname-race limitation as open-tab.

(d)3 — HOLDS. The split event contains direction/directory only, and T043 expressly requires rejection of text/submit fields. The corrected send-text description matches ctl.rs:925-928.

(d)4 — HOLDS. Reusing the audit pair and “asked the window” wording matches ctl.rs:1074-1084.

(e) — HOLDS for the concrete invariant stated at review-gate.md:173-176: no new CR/LF appender, and no stored/committed Cc characters delivered after #190. It should not be expanded into a guarantee about arbitrary owner-defined shell keybindings.

3. Specific questions

a. Yes, the split is sound for this feature’s scope.

Layouts newly expose retained raw text to the pane-opening route. The stricter traversal rule protects that new path. Workflows and notebooks already carry parsed commands out of discovery, and their existing planning routes consume the discovered documents: commands.rs:9241 and :9985.

Their existing link admission and ancestor race remain real limitations. The amendment accurately preserves them rather than claiming that all discovery has become race-resistant.

b. No, adding those needles is not enough to establish read-only behavior by construction.

The proposed reader can be read-only by using fixed RDONLY flags. A layout cannot choose its flags. But the guard matches source spelling, not capabilities. For example, future code could import OFlags as F and call openat with F::RDWR | F::TRUNC; none of the proposed OFlags::… needles matches, and opening an existing file truncates it without a separate write call.

Safe Rust means memory-safe here, not filesystem-read-only. Keep the guard as a regression tripwire. If stronger mechanical enforcement is required, restrict opener call sites to an audited read-only helper with fixed flags and check those call sites/flags positively. Do not describe the blacklist itself as a capability boundary.

c. No consent gate is needed for (a′).

It resolves bounded directory strings and discloses metadata the window can already request through fs_list_dir. It neither returns file contents nor opens panes nor types commands. Gating it would not repair the later spawn race.

d. It must be closed if the design retains the promise that the shell starts at the reviewed, contained destination.

The fix belongs where the child’s working directory is selected, including the daemon path. Another window-side check, or another canonicalize immediately before spawn, merely moves the race.

A robust design would retain a host-owned validated directory handle/capability and have the spawning process consume that identity, failing closed when it cannot do so. It must also prevent portable-pty’s silent home fallback for this operation. This needs a separately reviewed dependency or an explicit expansion of FR-013’s current “no PTY/daemon change” scope.

If the owner accepts the existing pathname race instead, narrow the claims to “resolved and contained at the last check.” That is an honest preflight guarantee, but it is weaker than current (b)2.

e. Show bidi formatting characters explicitly, or refuse commands containing them. Ordinary React text is insufficient.

For example, the JSON command "printf '%s' '\u202Eabc\u202C'" contains no Cc character but renders part of its logical text in reverse order. The review should display visible escapes such as U+202E and U+202C, isolate untrusted labels from surrounding UI text, and say that the original characters would be typed. Refusal is also a reasonable simpler policy.

Merely changing CSS direction does not expose the hidden characters. This belongs to review presentation; it need not widen #190’s terminal-control predicate.

f. The limits are reasonable engineering defaults, with file-wide node/pane accounting.

The depth explanation is illustrative rather than a general geometric proof: unequal shares and redundant splits do not obey its equal, alternating-halves example. Nevertheless, depth 16 bounds recursive work comfortably, and 128 nodes provides reasonable room around at most 32 opened panes.

Applying these limits only at the committed boundary is acceptable under the stated ownership model. It does not fix malformed local snapshots, but that is a separate reliability limitation. Shared ownership and numeric fixes should still apply everywhere, as planned.

g. Yes. Leaving broadcast off is a defensible default for Q5.

It avoids creating a marked mode that has only one eligible member. The product cost must be explicit: with one shell and one excluded agent, the “Add this pane” row is unavailable because there is no active broadcast. Including both would require a separate explicit start-with-these-panes action or a different owner-selected policy.

h. The scaffolding approach is sound and honestly documented. Once T039 replaces the bodies, the tests must call the production cores without preserving duplicated consent, matching or directory logic in the adapters. They then establish core behavior, not registration or Tauri-wrapper correctness.

The four reported passing tests are valid guards. Their passing was never evidence that the rejected design was generally safe.

For T038, using committed_layout.rs line numbers:

- :191, consent refusal: asserts refusal before enabling and successful text/root afterward. Sound core claim.
- :216, unlisted path/nothing read: asserts error codes and absence of returned marker text. It does not observe absence of filesystem reads.
- :250, oversized/nothing read: asserts an unusable response and a size sentence. It does not establish that no bytes were read.
- :268, rewrite makes consent stale: asserts the route refuses the rediscovered changed file. Sound route behavior; it does not directly assert the Consent::Stale variant.
- :286, file symlink not followed: asserts refusal without target text being returned. It cannot distinguish “never opened” from “opened, then refused.”
- :311, directory symlink not followed: the same limitation applies.
- :335, rewritten after discovery: asserts exact original text. Sound retained-buffer result.
- :356, grown after discovery: asserts exact original text and length. Sound retained-buffer result; it does not test the in-reader byte cap.
- :381, replaced by link after discovery: asserts exact original text. Sound retained-buffer result; it does not prove no redundant read occurred.
- :402, directory resolves inside: asserts the expected canonical path. Sound answer-level claim.
- :416, linked directory opens at destination: asserts the helper’s resolved answer, not a spawned shell’s directory.
- :429, outside link: asserts outside plus the destination in the sentence. Sound.
- :452, missing directory: asserts missing. Sound.
- :464, file as directory: asserts not_a_directory. Sound.
- :476, not relative/no lookup: asserts not_relative for /etc. It neither observes “no lookup” nor covers empty/NUL inputs.

The read response fixture omits digest, so these tests do not yet hold the response-digest contract. Bounds on directory count/string length also lack coverage here.

One header detail should change: replacing a pathname with a FIFO after fstat cannot change the already-open regular-file handle into a FIFO. The dangerous replacement is before open; direct FIFO coverage plus handle-based construction addresses it.

For T040, using layouts.test.ts line numbers:

- :430, cannot choose what runs: verifies forbidden properties are absent from config and toTabs output. Good model coverage; actual pty_spawn behavior remains T041 DOM/T042 evidence.
- :462, malformed forbidden values: verifies all dropped-key names. It does not independently assert those malformed fields are absent from config.
- :474, every field classified: the Required<SavedPane> fixture catches added fields, and key equality checks table coverage. The production satisfies declaration remains essential.
- :498, absolute/escaping cwd: verifies root destinations and fallback fields. It does not test rendered explanations.
- :514, host needed before opening: verifies unresolved plus null config. It does not verify an IPC request actually occurs.
- :521, outside link fallback: verifies consumption of a supplied host refusal. It does not test filesystem resolution.
- :536, missing directory/command typed there: verifies destination, command and a fallback mentioning “deleted.” It does not assert the claimed sentence saying the command will be typed at root.
- :547, resolved destination: verifies consumption of the supplied path. It proves neither host containment nor actual spawn location.
- :556, line-break refusal: verifies review refusal and command omission from config. It does not observe PTY writes.
- :569, any control character: covers eight representative characters and preservation of an ordinary command. It does not exhaust Cc or observe delivery.
- :599, one owning tab: meaningfully checks unique ownership and dropped empty tabs on the shared path. The committed-review assertion checks only the number of notes, not their content.
- :628, excessive depth without recursion: verifies refusal without an escaping exception for 3,000 levels. A recursive implementation that catches its overflow could pass; this does not prove the algorithm is iterative or the threshold is 16.
- :642, pane/node limits: verifies refusal for 1,000 panes and 5,001 nodes. It does not establish 32/33 or 128/129 boundaries, or file-wide accounting.
- :661, name in review/opened configuration: verifies review/config fields; actual pane creation is covered separately.
- :668, name survives opening: exercises real openLayout and checks created pane state. Sound for that claim, without asserting DOM or PTY behavior.
- :683, invalid share becomes equal: asserts only finite positive output for two examples. It does not assert the fallback value, sum-to-one, zero handling, overflow or underflow. Its name is stronger than its assertions.

These weaker assertions are useful, but they should not be presented as proving filesystem non-access, iteration strategy or real-shell behavior.

4. Remaining findings, ranked

P2 — Normalization can manufacture zero shares from valid inputs.
plan.md:117; ui/src/lib/panes.ts:579 and :595.
Example: sizes:[1e308,1e308] produces [0,0]; nested positive products can underflow. Validate the final normalized result, handle overflow safely, and define a representable fallback when division or flattening loses a positive share. MIN_FRACTION is unnecessary.

P2 — Reviewed directory containment does not extend through spawn.
review-gate.md:89 and :105; crates/tervin-app/src/commands.rs:340.
Example: replace the resolved src directory with an outside symlink after Open’s final directory answer. Deleting it instead can trigger silent $HOME fallback. Close this at the spawning boundary or narrow the promise explicitly.

P2 — Bidi characters can misrepresent reviewed command text.
plan.md:115 and :118.
Example: command:"echo \u202Eabc\u202C" passes Cc rejection while displaying reordered characters. Require visible representation or refusal, including protection against labels affecting adjacent review text.

P3 — The Open refusal wording conflicts with permitted fallback.
review-gate.md:107 and :131; plan.md:118.
Example: cwd:"deleted" remains missing throughout review and Open. Treating its unchanged DirectoryAnswer refusal as “a refusal” that aborts Open prevents the documented root fallback indefinitely. Distinguish route failure, whole-file refusal, refused command and accepted directory fallback.

P3 — The guard’s guarantee is overstated.
plan.md:109; workspace_dir.rs:1919.
Example: alias OFlags as F and use F::TRUNC with a writable open. The new needles miss it. Describe the scan as a tripwire or strengthen enforcement around fixed read-only opener calls.

P3 — Broadcast eligibility is described as reachability.
review-gate.md:145; store.ts:652; TerminalPane.tsx:1833.
Example: membership [A,B], with B exited, has two eligible IDs but no fan-out destination from A. Keep the eligibility policy; narrow the assertion and preserve the existing delivery-state disclosure.

No new P1 finding beyond the already acknowledged, externally fixed #190 dependency.

5. Task verdicts

T036 — GO. The centralized exclusion policy, minimum membership and explicit addition rules are coherent. Correct the broad “fans out to nobody” wording; it should not change the chosen membership policy.

T039 — GO. The retained-buffer reader and directory preflight are sound designs against the existing code. The guard remains a regression check, not proof against every future mutating API. This verdict does not certify later spawn containment.

T041 — NO-GO. Before implementation:
- Ensure normalization produces finite, strictly positive output fractions through division and flattening, including overflow/underflow cases.
- Specify visible bidi handling or refusal on the review screen.
- Resolve the spawn-location contract: add a reviewed spawning-boundary dependency that consumes validated directory identity and prevents silent fallback, or explicitly narrow the promise to preflight containment.
- Clarify that an unchanged, reviewed directory fallback is allowed through Open.
- Add meaningful boundary tests for the specified limits and numeric cases.

T042 — GO as validation after T041 and #190. The amended sentinel, execution markers, empty refused prompt and actual-directory assertions address the original test-design weaknesses. It does not independently establish race resistance.

T043 — GO for design only. The transport, containment, payload and audit contracts are now coherent. Implementation remains blocked until the owner answers Q7=yes.

Verification was source inspection and an in-memory execution of the actual pane normalizer with the proposed finite-positive input predicate substituted. That reproduced [0,0], [0,1] and a zero from nested multiplication. I did not run artifact-producing suites or unbuilt application routes.
```
