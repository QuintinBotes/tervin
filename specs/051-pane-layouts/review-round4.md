# Spec 051 review, round 4 (T041 only)

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-051-review-brief-round4.txt` (codex-cli 0.169.0; 161,142 tokens) against 6b896a6 on spec-051-pane-layouts. The final answer is recorded below unedited.

```

NO-GO for T041 on two remaining P2 presentation gaps. The project-binding and admission-bound amendments are sound. No files changed. These verdicts assess the design against the existing code, not an implementation of T041.

1. Round 3 findings and answers

Row 1 — CLOSED. The revised rounding qualification and committed-width scope match panes.ts:606. The renamed running test also checks [2,3] proportionally.

Row 2 — CLOSED. review-gate.md:95, :122 and plan.md:127 now identify Open’s host revalidation and distinguish a resolved directory from a root fallback.

Row 3 — CLOSED. review-gate.md:255 removes projectRoot, requires absolute directories, subscribes to project changes and requires the final synchronous check.

Row 4 — OPEN for the stated invisible-character policy, although its original examples are fixed. U+2800 BRAILLE PATTERN BLANK is outside the escape set. A pane with cwd "build\u2800", answered resolved as "/repos/shop/build\u2800", displays an unannotated blank in its destination. Paths have no command-style code-point inspection view. See P2 finding A below.

Row 5 — CLOSED. The directional-order claim is correctly narrowed to printable ASCII; other commands receive a logical code-point view. Whitespace preservation is a separate remaining problem.

Row 6 — CLOSED for admission. Pane definitions, duplicate IDs, node occurrences, global counting and depth origin now determine which files pass. A diagnostic tie remains P3.

Row 7 — CLOSED for the reported assertions. Whole fallback sentences, individually attributed notes, depth edges and an openable node boundary address the original counterexamples. One new exhaustive-test assertion remains weaker than its name; see P3 finding C.

Row 8 — CLOSED. layouts.test.ts imports DirectoryAnswer from api.ts, including too_long.

Row 9 — CLOSED. layouts.test.ts:446 explicitly states the limits concerning host requests, iteration, actual shell directories and rendering.

Row 10 — CLOSED as a test plan. tasks.md:149 includes the stronger rendering, fallback, route-failure and pending-project cases. Two additional presentation cases are required below.

Row 11 — CLOSED. review-gate.md:279 defines structural equality and explicitly distinguishes it from detecting every filesystem change.

Row 12 — CLOSED. plan.md:112 and :127 consistently distinguish whole-file refusal, unanswered directories, refused commands and accepted fallbacks.

Row 13 — CLOSED. The allowlist, ownership amendment and scoped submission invariant remain sound.

Row 14 — CLOSED as a record and dependency statement. T041 remains unbuilt and dependent on #190. This does not itself establish GO.

2. Claims (b)1–8 and (e)

(b)1 — HOLDS.

review-gate.md:114 and plan.md:114 require raw-field classification, the exhaustive keyof SavedPane table and construction from kept fields only. This fits store.ts:4569: absent program, env, profileId and remote cannot select those launch properties. backendId is also dropped.

(b)2 — HOLDS for the accepted checkpoint contract.

review-gate.md:122 requires disclosed root fallbacks and host answers before opening. commands.rs:10435–10468 provides the expected refusal/resolution behavior. The later pathname race remains explicitly outside this guarantee.

(b)3 — DOES NOT HOLD in full.

The refusal classes and narrowed bidirectional-order claim hold. The broader presentation claim still lacks whitespace preservation.

Concrete layout bytes:

{"version":1,"id":"layout:x","name":"x","panes":[{"id":"p","title":"Shell","cwd":"","command":"printf '%s' 'a  b'"}],"tabs":[{"title":"x","tree":"{\"type\":\"leaf\",\"paneId\":\"p\"}","activePaneId":"p"}],"activeTabIndex":0}

visibleRuns returns the command unchanged, codePoints returns null, and ordinary HTML rendering collapses its quoted double space. The review can therefore display 'a b' while typing 'a  b'. See finding B.

(b)4 — HOLDS for admission and the safety ceilings.

review-gate.md:155–174 specifies the validation stages, array-length pane count, duplicate refusal, traversal nodes, depth zero and global node count. The walk matches the calls rebuild makes at panes.ts:661–677. Every tab contributes a root, including an unusable root, so at most 128 tabs reach reconstruction.

The simultaneous-limit diagnostic needs a tie-break only if identical refusal reasons are required.

(b)5 — HOLDS as the specified shared-path amendment.

review-gate.md:180 requires first-tab ownership and pruning later references. The necessary change belongs at session.ts:453–459, whose current rejection is limited to repeats within one tab.

(b)6 — HOLDS for the stated bounded result.

panes.ts:591 passes retained split shares through rebalance; :606–613 validates the computed output and repairs unrepresentable results. Reconstruction drops empty splits at :686. The raw-input repair note has a separate accuracy issue, finding D.

(b)7 — HOLDS for its expressly enumerated escape-set, isolation and directional-order guarantees.

review-gate.md:210–242 covers every listed source and sentence, separates interpolated parts and specifies React text inside isolates. The name-copy change is explicit.

This exact property-based guarantee is narrower than “all invisible characters are escaped”: U+2800 is outside it. It also does not preserve repeated ASCII spaces by itself. Those are substantive omissions from the overall presentation design, even though the enumerated escape predicate and bidirectional-isolation claims hold.

(b)8 — HOLDS as a revalidation contract.

review-gate.md:255–293 supplies the missing integration rules. layouts.ts:186 returns cwd unchanged without config.projectRoot; planRestore copies cwd; store.ts:4562 cannot select fallbackCwd when cwd is a nonempty absolute path.

Subscribing before requests catches A→B→A. The final check and synchronous openLayout call prevent another event-loop task from changing the root between them. Structural comparison preserves the reviewed configuration and permits unchanged fallbacks.

(e) — HOLDS for its explicitly stated invariant, conditional on #190.

review-gate.md:341–348 requires no added CR/LF and no delivered Cc characters from stored or committed commands. The existing delivery path at TerminalPane.tsx:5170–5178 uses writeToPane. This is neither a universal shell-keybinding guarantee nor a presentation guarantee.

3. Specific questions

a. Presentation

The set covers Unicode control characters, hard line separators, format characters, non-ASCII space separators, surrogates, unassigned points and default ignorables. I found no missing Unicode hard-line-ending class.

It is not a complete set of characters drawn without a visible glyph. U+2800 is a concrete omission: Unicode describes it as a fixed-width blank in many fonts, while it does not act as a space. [Unicode Braille chart](https://www.unicode.org/charts/PDF/U2800.pdf)

There is no required removal from the proposed set. Escaping joiners and variation selectors changes their normal shaping presentation, but the chosen review policy explicitly annotates them and preserves the original typed characters. Do not broaden refusal to those characters.

ReviewText plus the rendering rule is sufficient for bidirectional isolation of interpolated parts. The type alone cannot enforce correct construction: strings can still contain concatenated untrusted data, so construction and sink tests matter. Drawing a host sentence as one isolate is an honest limit; the host sentence’s internal path/word boundaries cannot be recovered reliably from the string. HTML promises isolation from surrounding bidirectional formatting. [HTML bdi definition](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-bdi-element)

b. Order

Yes, as a bidirectional-order statement: printable ASCII inside an ordinary bdi dir="ltr" has no RTL content that reverses its character sequence. European numbers and punctuation do not create a counterexample. [Unicode bidirectional algorithm](https://unicode.org/reports/tr9/)

That does not establish faithful whitespace display. bdi leaves white-space handling to CSS; normal collapses repeated spaces. [CSS whitespace rules](https://www.w3.org/TR/css-text-3/#white-space-property)

The proposed code-point list faithfully represents logical order for marked commands when implemented as code-point iteration. Astral characters must remain single entries, and no normalization may occur. For refused commands, it represents the original command’s logical order; nothing is actually typed.

c. Project binding

No: with projectRoot absent and every cwd nonempty and absolute, these three functions have no remaining mechanism that relocates a reviewed directory.

The subscription and final synchronous check bind opening to the reviewed window-project value. This remains a value-based project binding and a filesystem revalidation point, as designed.

d. Bounds

Yes for admission. The checks define what counts before pruning and prevent recursive reconstruction of an over-limit tree.

They do not completely order diagnostic selection when one node exceeds depth and count simultaneously. That affects the sentence, not admission or the safety ceiling.

Each tab contributes at least its root, so the global node bound also bounds tab count.

e. Tests

The following assessments are at the model/store level stated in the header:

layouts.test.ts:485 — Sound allowlist/configuration/plan coverage.
:517 — Sound malformed-field naming and omission.
:531 — Sound field-key coverage; the production satisfies declaration remains essential.
:555 — Sound lexical fallback and complete sentence checks.
:575 — Sound unresolved-state/open-blocking claim.
:584 — Sound consumption of an outside answer and quoted host sentence.
:602 — Sound missing-answer fallback and typed-command sentence.
:618 — Sound consumption of the resolved destination.
:627 — Sound line-break refusal and command omission.
:640 — Sound Cc coverage and ordinary-command preservation.
:690 — Sound coverage of all twelve bidi controls and their reasons.
:710 — Sound separator cases; lone-surrogate coverage currently exercises only a high surrogate.
:735 — Sound U+200B model and visibleRuns case.
:748 — Incomplete exact escape-output assertion; see finding C.
:787 — Sound logical-order and astral-character cases.
:800 — Useful quoted-part coverage, but it does not exercise an actual whole-file refusal or route error.
:843 — Sound shared ownership and individually attributed notes.
:884 — Sound duplicate-definition refusal.
:904 — Shows refusal with the depth reason and no escaping exception; it cannot establish iteration. The header honestly says this.
:923 — Sound independent 16/17 depth boundary.
:943 — Sound large pane/node refusals.
:964 — Sound global boundaries and opening at 128 nodes.
:1003 — Sound unused-definition and repeated-leaf accounting.
:1026 — Sound configuration/toTabs independence from the current root; DOM coverage supplies cancellation.
:1054 — Sound name in review/configuration.
:1061 — Sound name preservation through actual openLayout store creation.

The running share test at :1109 now makes an accurate, supported claim.

The planned DOM tests are appropriate. Add U+2800 and quoted repeated-space cases. Whitespace verification must check the preserving style or actual browser rendering: textContent alone contains both spaces even when the browser displays one. Also include a low lone surrogate, a valid surrogate pair, and a whole-file refusal containing an untrusted ID.

4. Remaining findings

A. P2 — The escape set leaves a blank character unannotated.

specs/051-pane-layouts/review-gate.md:222
specs/051-pane-layouts/plan.md:123
specs/051-pane-layouts/spec.md:272

Use the layout above with cwd changed to "build\u2800" and command changed to "pwd". Create that directory. Both directory replies are:

{"written":"build\u2800","resolved":"/repos/shop/build\u2800"}

U+2800 is category So and is not default-ignorable; the specified regex leaves it unchanged. The review therefore does not fulfill the chosen policy that other invisible characters receive visible escapes. The command’s optional logical view cannot repair an unannotated directory.

Include U+2800 in the presentation escapes and test it in paths and commands. No refusal-policy change is needed.

B. P2 — The review does not require preserving meaningful ASCII spaces.

specs/051-pane-layouts/plan.md:123
specs/051-pane-layouts/review-gate.md:149
ui/src/components/WorkspaceDirectory.tsx:182

The complete layout under (b)3 demonstrates it. Neither bdi nor the existing text-pretty command styling preserves consecutive spaces. The command is unmarked, so no alternate logical view is offered.

Require preserving whitespace for commands and directories, using pre-wrap or break-spaces while retaining the isolation rule. Test quoted internal spaces and leading/trailing directory spaces.

C. P3 — The exhaustive escape test checks classification rather than exact output.

ui/src/lib/layouts.test.ts:761

An implementation returning {escape:"U+0000"} for U+000F passes this exhaustive loop, because it tests only whether one object was returned. U+000F is absent from the exact named-output cases.

Compare each result with [{escape:hex(c)}] for members and [String.fromCodePoint(c)] for nonmembers.

D. P3 — A raw-invalid-share note can claim a repair reconstruction never makes.

specs/051-pane-layouts/plan.md:118
specs/051-pane-layouts/review-gate.md:201

Concrete tree: children naming missing, p, q; definitions only for p and q; sizes [-1,2,3]. Reconstruction drops missing and returns approximately [0.4,0.6], not equal shares. The proposed raw-written-share note nevertheless describes equal layout.

Describe invalid shares belonging to discarded children separately, or base the equal-layout sentence on the surviving split.

E. P3 — Simultaneous bound failures lack diagnostic priority.

specs/051-pane-layouts/review-gate.md:172

Use 111 tabs with tree "null", followed by one pane under 17 single-child splits. Its final leaf is both node 129 and depth 17. Checking depth first versus count first produces different refusal reasons.

Specify a tie-break if deterministic diagnostic text matters. Admission is already deterministic.

5. Verdict

NO-GO for T041 until findings A and B are addressed:

- Escape U+2800 visibly without refusing or changing the typed character, and add presentation coverage.
- Require whitespace-preserving command and directory rendering, with a regression that distinguishes displayed whitespace from textContent.

The P3 findings do not block GO under the supplied grading rule. #190 remains the existing merge prerequisite.

Verification comprised source inspection, Unicode/CSS standards checks and read-only in-memory probes of the existing restore path. I did not run the full suites, skipped T040 tests or unwritten DOM tests.

```
