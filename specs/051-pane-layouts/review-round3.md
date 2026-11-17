# Spec 051 review, round 3 (T041 only)

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-051-review-brief-round3.txt` (codex-cli 0.169.0; 148,343 tokens) against 910bab9 on spec-051-pane-layouts. The final answer is recorded below unedited.

```

NO-GO for T041 as presently specified. The arithmetic fix is sound for committed layouts, and the narrowed directory guarantee is an acceptable preflight guarantee. Remaining changes concern review presentation, precise admission rules, and the interaction between revalidation and openLayout’s project rebasing.

No files changed. HOLDS below assesses the design against the existing code; it does not mean T041 exists.

1. Round 2 findings and answers

Row 1 — CLOSED.
panes.ts:606–613 validates the output after division, and normalise calls rebalance after flattening at panes.ts:591. Overflow, division underflow and flattened products becoming zero now reach an equal-shares fallback.

Row 2 — CLOSED as a narrowed contract.
review-gate.md:92–103 explicitly retains the pathname race and silent home fallback. SECURITY.md:493–500 explains both. This closes the contractual finding, not the race.

Row 3 — CLOSED as a revalidation contract.
review-gate.md:188–189 explicitly says this is a revalidation point, not a transaction through spawning. Subsequent filesystem changes remain outside that guarantee.

Row 4 — CLOSED for the four-outcome distinction.
review-gate.md:174–187 permits an unchanged refused directory answer to open at the reviewed root. A missing directory no longer prevents its fallback from opening indefinitely. There is a separate integration gap involving project rebasing, below.

Row 5 — OPEN for the full review-presentation claim.
The selected bidi controls are correctly identified, but the rendering rule excludes refused commands and does not clearly cover host sentences containing repository-controlled destinations.

Concrete input: a committed command containing "echo \u202Eabc". It is correctly refused, but plan.md:119 excludes a refused command from the visible-escape and isolation rule. Rendering that original command as ordinary React text can still reverse its display or affect adjacent refusal text.

A second example needs no bidi character in the layout JSON: cwd is "outside", and outside links to a directory named /tmp/\u202Eabc. commands.rs:10454 embeds that destination directly into the refusal sentence. Escaping only “directory as written” leaves the destination’s control character active.

Row 6 — CLOSED for the original file-wide-counter request.
review-gate.md:138–140 now explicitly says file-wide nodes and panes. layouts.test.ts:717–735 adds cross-tab boundary cases. Depth conventions and the meaning of “panes” still need the precision described in 3e.

Row 10 — OPEN in part.
The malformed-field omission, all-65-Cc coverage and tab-name assertions have improved. Several names still exceed their assertions.

Concrete layout: one pane p, with its tree wrapped in 17 single-child splits. This is below the pane and node bounds. An implementation omitting the depth check entirely can pass the existing 3,000-level refusal test by rejecting on node count instead.

Concrete inadequate answer accepted by the missing-directory test:
“deleted: command not typed.”
That contains both “deleted” and “typed”, satisfying layouts.test.ts:547–549, without saying that the command is typed at the root.

Row 11 — CLOSED.
committed_layout.rs:31–38 correctly places the dangerous FIFO replacement before open and explains why replacement after fstat cannot change the held file.

2. Claims (b)1–8 and (e)

(b)1 — HOLDS.
review-gate.md:108–115 and plan.md:114 require raw classification, an exhaustive table over keyof SavedPane, and construction from kept fields only.

That fits paneFromSaved at store.ts:4554: without program, args, env, profileId and remote, it does not select those spawn properties from the committed file. backendId is also removed. The pending command remains a separate, reviewed delivery operation.

(b)2 — HOLDS for the narrowed preflight contract.
review-gate.md:116–124 requires lexical refusals, host answers for relative directories, disclosed root fallback, and no promise through spawn. commands.rs:10435–10468 supplies the expected answer variants.

“Where it opens” must remain visibly qualified by the preflight limitation. It cannot become an unconditional statement about the eventual shell directory.

(b)3 — DOES NOT HOLD in full.
The Cc and Bidi_Control refusal predicates hold as designed, conditional on #190 for delivery. The final visual-order claim is broader than those predicates establish.

Concrete inputs:
- "echo \u202Eabc", refused but potentially displayed raw.
- "printf '%s' '\u05D0\u05D1'": ordinary Hebrew letters reorder visually without any refused formatting character.
- "printf '%s' 'a\u2028b'": accepted by the specified predicate, although its display may contain a line break.

Refusing formatting controls does not establish a universal logical-order rendering guarantee.

(b)4 — HOLDS for the safety ceiling, with admission details still underspecified.
review-gate.md:136–142 requires iterative inspection before recursive reconstruction, with file-wide node and pane accounting. Either conventional depth origin gives a small, bounded recursion depth; neither admits thousands of levels.

However, a reproducible acceptance boundary needs the conventions in 3e. The existing wording does not determine one admission algorithm uniquely.

(b)5 — HOLDS.
review-gate.md:143–146 and plan.md:118 explicitly change the shared planRestore ownership rule. The change belongs at session.ts:453–459, where the current implementation only rejects a repeat within the current tab.

(b)6 — HOLDS for committed inputs, with “sum to one” understood to the stated floating-point tolerance.
panes.ts:591 and :606–613 enforce the output invariant after flattening and division. See 3a for the limits of a literal universal claim.

(b)7 — DOES NOT HOLD as a complete review-presentation guarantee.
The name-copy amendment and the enumerated escaped labels are sound. React text also prevents markup interpretation.

The refused-command and host-destination examples under row 5 remain uncovered. Isolation must apply at every untrusted text sink, including strings interpolated into notes and sentences. A list of selected model fields is insufficient.

(b)8 — DOES NOT HOLD against openLayout without an additional project-binding rule.
The four outcomes and response comparison are sound. Passing the reviewed configuration to the existing openLayout is not necessarily a passthrough.

store.ts:7492–7500 passes the current project root into toTabs. layouts.ts:263–265 then rebases directories using config.projectRoot.

Concrete sequence:
- Review a configuration rooted at /repos/shop, with cwd /repos/shop and projectRoot /repos/shop.
- Open’s two requests capture /repos/shop.
- While those requests are pending, the window adopts /repos/other.
- Both replies still equal the reviewed replies.
- openLayout uses the current /repos/other and rebases the pane there.

An unchanged missing-directory fallback is particularly clear: the reviewed fallback is /repos/shop, but the existing shared opening path can turn it into /repos/other.

The design does not specify whether fromCommitted omits projectRoot or sets it, nor require a final synchronous check against the window’s current project. Specify that binding; do not rely on passing the same config object.

(e) — HOLDS for its explicitly scoped invariant, conditional on #190.
review-gate.md:235–241 promises no added CR/LF and no delivered Cc characters from these commands. It expressly excludes arbitrary owner-defined line-editor bindings.

This does not imply faithful presentation of every accepted Unicode command.

3. Specific questions

a. Normaliser

For a committed layout within the proposed bounds: yes. I found no zero, non-finite result or sum error exceeding 1e-9, including the unscaled path and same-direction flattening.

The construction matters more than sampling:
- Non-finite or non-positive largest values select equal shares.
- Scaling large shares prevents an overflowing positive total.
- With positive shares at most 1, the bounded total cannot overflow.
- Division and flattening can underflow, but final non-positive/non-finite results select equal shares.
- fromShape does not pass an empty surviving split onward.
- Every retained split passes through rebalance.

In-memory execution of the actual modules covered the reported regressions, minimum subnormals, 30,000 varied flat splits and 5,000 nested trees. The largest observed sum errors were approximately 6.7e-16 and 2.4e-15 respectively.

Equal shares are a defensible repair when the original proportions are invalid or cannot be represented. They preserve every pane and avoid inventing a minimum drag fraction. The review should disclose that repair, as its structural-note contract already anticipates.

Two qualifications:
- “Ordinary fractions keep their exact values” is too broad. The path avoids unnecessary scaling, but floating-point summation and division can still change a value.
- Do not turn the bounded result into an unlimited-size theorem about local snapshots. Floating-point accumulation error grows with width, and local snapshots retain their existing recursive reliability limits. Neither requires widening this task.

b. Directory promise

“Resolved and contained at the last check before the shell starts” honestly describes preflight validation. It should identify that check as Open’s directory revalidation, rather than imply a check performed by the spawning process.

SECURITY.md:493–500 is candid about the residual.

Some text still reads more strongly in isolation:
- spec.md:110: “Directories are relative to the repository and contained in it.”
- spec.md:238: an unconditional statement that the pane opens at the root.
- spec.md:241: an unconditional “a directory changes” condition.
- review-gate.md:190–191: “after” consent or directory changes, without repeating the checkpoint qualification.

Apply the accepted checkpoint qualification consistently. No directory-handle work is required here.

Also distinguish the supplied directory from its fallback: a missing supplied directory was not resolved and contained; the root was selected instead. The blanket “each directory was resolved” wording in plan.md:119 needs that distinction.

c. Unicode and isolation

The twelve selected code points are exactly Unicode’s Bidi_Control property. The list is correct for that purpose. [Unicode property definitions](https://www.unicode.org/Public/UCD/latest/ucd/PropList.txt)

For this review, I recommend:
- Refuse U+2028 and U+2029 in committed commands, naming the code point and the presentation reason. Escape them in labels and diagnostics.
- Escape Cc characters in labels and in displayed refused commands as well.
- Make invisible/default-ignorable characters visible in command review, including U+200B, U+200C, U+200D, U+FEFF and U+00AD. Do not silently remove or replace the bytes that would be delivered.
- Do not automatically classify every Cf character as an execution control. Joiners can be meaningful orthographic characters; visible annotation is sufficient unless a broader refusal policy is explicitly chosen.

For example, “rm -rf -- backup\u200B” can look like it names backup while naming a different directory. That is a review-integrity problem even though U+200B does not submit the command. Unicode distinguishes these invisible-character issues from terminal control behavior. [Unicode source-code presentation guidance](https://www.unicode.org/reports/tr55/#Invisible_Characters)

A bdi with escaped bidi controls is sufficient for the intended bidirectional isolation of an individual label, assuming its normal browser styling is preserved. It does not expose invisibles, prevent line breaks, or force its contents into logical character order. The HTML definition explicitly isolates surrounding bidirectional formatting; it does not promise those other properties. [HTML bdi definition](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-bdi-element)

Apply presentation handling to refused commands, IDs used in notes, resolved paths, refusal sentences and notices too. Ordinary RTL command text needs either an explicit logical/code-point inspection view or a narrower visual-order claim.

d. “Unchanged” and the four outcomes

Define comparison as structural value comparison:

- Resolved: written and resolved must both match.
- Refused: written, refused and sentence must all match.
- The variant must match.
- Both responses’ roots must match the reviewed root and each other.
- The requested directory association must match; missing or extra answers are not unchanged.

Refusals have no resolved field. In particular, not_a_directory does not report the canonical destination.

Consequences:
- outside becoming missing stops Open.
- outside leading to a different reported destination stops Open because the sentence changes.
- missing becoming resolved stops Open.
- Identical missing, not_a_directory, not_relative or too_long answers permit the reviewed root fallback.
- A changed missing-error sentence stops Open even if the fallback remains the same root. That follows the chosen “sentence and all” rule.

A dangling link changing from one nonexistent target to another may produce the same missing answer. Likewise, a link changing between two files may produce the same not_a_directory answer. Accepting those answers is consistent with response-based revalidation: the effective reviewed destination remains the root. Do not describe this as detecting every underlying filesystem change.

The project-rebasing sequence under (b)8 is an actual opening-path problem. It is separate from the accepted filesystem race.

e. Bounds

No, “depth per tree, nodes and panes summed over every tab” does not fully determine one implementation.

Specify:
- Root depth 0; each child edge adds 1. A lone leaf therefore has depth 0. Accept 16 and refuse 17.
- Count every visited raw tree-node occurrence before pruning or flattening. Repeated references still consume nodes.
- Count pane identities globally, not leaf occurrences and not a fresh unique-ID set per tab.
- State whether unused pane definitions consume the pane allowance. Counting them does bound the review and directory-request work.
- Reject duplicate pane definitions with the same ID, or explicitly canonicalise them before both review and opening.

The existing node-bound test at layouts.test.ts:724–735 already implies that repeated leaves do not each consume a pane: it expects 126 leaves naming p to pass.

Duplicate definitions are a separate issue. session.ts:441 constructs a Map, so the last definition wins. For two entries with id p and commands “echo first” and “echo last”, only “echo last” reaches the opening plan. The review must not independently treat both entries as panes that will open.

f. T040 and the proposed DOM tests

The skipped tests are useful model tests, but not every name is literally established:

- :433, cannot choose what runs: sound configuration/plan coverage; actual spawn behavior remains DOM/T042 evidence.
- :465, malformed forbidden values: now checks both naming and omission. Sound.
- :479, every field classified: sound key coverage, with the production satisfies declaration still essential.
- :503, absolute/escaping directory: checks destinations and a fallback containing the written value; does not establish the complete explanatory sentence.
- :519, relative directory “asked of host”: checks unresolved state and blocked configuration, not an IPC request.
- :526, outside link: checks consumption of a supplied refusal, not filesystem resolution.
- :541, missing directory/command typed there: still underasserts its sentence, as described under row 10.
- :554, resolved directory: checks consumption of a supplied path, not a shell’s actual directory.
- :563, line breaks: sound model-level refusal and command omission.
- :576, every control character: now covers all 65 and preserves an ordinary command. Sound model coverage.
- :626, bidi controls: covers all twelve and checks command omission. Add explicit reason assertions; safe DOM presentation remains separate.
- :645, owning tab: meaningfully checks shared-path ownership. Joined-note substring checks do not establish one correctly attributed note per losing tab.
- :676, excessive depth: checks refusal without an escaping exception. It proves neither iteration nor the 16/17 threshold; node refusal can satisfy it.
- :690, excessive panes/nodes: useful large-input refusals, with overlapping reasons.
- :709, boundary accounting: establishes the requested cross-tab examples. Define repeated-reference semantics, then add explicit depth edges and require an openable result at the accepted node edge.
- :739, name in review/configuration: sound model assertion.
- :746, name survives opening: exercises real openLayout and checks the created pane. Sound store-level assertion.

The moved numeric test at :779 now asserts equal output. Its name remains too broad: positive shares [2,3] are outside [0,1], but appropriately normalise to [0.4,0.6]. Name invalid or unrepresentable proportions instead.

The test-local DirectoryAnswer at :339 also omits too_long, unlike api.ts:3194. Use the production type once T041 exists.

Round 2’s limitations about observing filesystem non-access, iteration strategy and real-shell directories remain limitations, not new failed safeguards. State them explicitly; do not claim the assertions prove them.

The four proposed DOM additions are appropriate, with stronger cases:
- Escaped/isolation test: include ordinary RTL labels, refused commands, and a host refusal containing a bidi-bearing resolved destination.
- Directory-promise test: distinguish resolved directories from root fallbacks and assert the post-check limitation.
- Unchanged-fallback test: cover every refusal variant, a refused command alongside it, and changed reason/sentence/destination answers.
- Route-failure test: exercise each route independently, including a rejected call.

These supplement the existing planned tests. They do not replace normaliser tests, whole-file-refusal coverage, or a pending-response project-change test.

4. Remaining findings

P2 — Review text is not covered by one complete presentation rule.
plan.md:115, :119; review-gate.md:125–135, :162–170; commands.rs:10454.
Examples: raw refused “echo \u202Eabc”; outside linking to /tmp/\u202Eabc; an accepted command containing U+2028 or an invisible path character.
Require safe presentation at all review sinks, preserving the distinction between displayed escapes and delivered characters.

P2 — The shared opening path can rebase a reviewed committed directory.
layouts.ts:263–265; store.ts:7492–7500; review-gate.md:185–189.
Example: unchanged replies for /repos/shop arrive after the window has adopted /repos/other; projectRoot-based rebasing opens the fallback under the latter.
Specify committed configuration metadata and synchronously bind opening to the reviewed project.

P2 — Pane identity and admission semantics remain incomplete.
review-gate.md:136–145; session.ts:441; layouts.test.ts:724.
Examples: repeated leaves count differently under plausible pane-counter readings; duplicate p definitions select the last command in the existing opening path.
Define depth, node occurrences, global pane identity and duplicate-definition handling before implementation.

P3 — Several assertions still overstate their evidence.
layouts.test.ts:541, :670, :676, :709.
Examples: “command not typed” satisfies the typed-sentence check; a node-only validator passes the deep-tree refusal.
Strengthen assertions or narrow names and comments.

P3 — Some contract wording remains unconditional or internally inconsistent.
spec.md:110, :238, :241; plan.md:112, :119.
Examples: the blanket resolved-directory sentence applied to a missing directory; “config null while anything is refused” read literally despite permitted command refusals and directory fallbacks.
Align these sentences with the accepted four outcomes and checkpoint promise.

No new P1 finding. #190 remains a required merge dependency.

5. Required changes for GO

- Define complete review rendering, including refused commands and host-produced diagnostics; add U+2028/U+2029 handling and visible treatment of hidden characters.
- Narrow the universal visual-order claim or provide a logical/code-point view for affected commands.
- Prevent committed configurations from being rebased after review, and reject a project transition while Open’s replies are pending.
- Specify exact bound-counting and pane-identity rules, including duplicate definitions.
- Add meaningful depth-boundary, sentence, rendering and pending-project-change assertions.
- Make the remaining wording consistently describe preflight validation and the four opening outcomes.

These changes do not require closing the spawn-location race, changing the daemon, or widening #190’s delivery predicate.

Verification here was source inspection and read-only, in-memory execution of the actual TypeScript modules. I did not run the artifact-producing full suites, skipped T040 block or unbuilt DOM tests.
```
