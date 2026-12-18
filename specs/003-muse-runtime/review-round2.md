# Spec 003 review, round 2: GO

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-003-review-brief-round2.txt` (codex-cli 0.169.0; 120,534 tokens), with the coordinating session's normative correction on `userInput/engaged` applied. The final answer is recorded below unedited.

```

**P2 1 CLOSED. P2 2 CLOSED. P2 3 CLOSED**, reviewing the design with the gate’s normative engagement correction applied. No new P1 or P2 found.

No files changed. I ran neither Muse nor tests. These verdicts concern the written design; they do not establish observed runtime behavior.

1. **P2 1 — rating non-shell subjects**

   **a.** No specified Muse route sends a non-shell subject to `classify`. Only exact `shell` with a string `command` retains that route. A commandless `shell` becomes `Opaque`; every other kind takes a typed subject route, including names that happen to resemble shell tools. This explicitly covers R8’s optional `command`. [plan.md:254](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:254), [research.md:451](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:451)

   **b.** Yes, as specified: `classify_subject` reads only `Subject` and `Ground`; lexical placement uses the existing `fold` and `place`. The arbiter constructs the subject and does no rating. This gives one subject rater alongside the existing command rater. Filesystem resolution, symlink following, environment reads and clocks are expressly excluded. [plan.md:237](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:237), [blast.rs:374](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/blast.rs:374), [blast.rs:412](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/blast.rs:412)

   **c.** No table entry falls below the decision’s floors. A `.env` read remains High through the credential override, regardless of placement or access. [plan.md:264](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:264)

   **Universal preservation of today’s rendered-text rating is not established—and is not true for every possible input.** For example, `network {"host":"secrets.example.com"}` currently triggers High because `credentials.access` searches the entire rendered segment for `secrets.`; the new Network row is Moderate. An unknown kind named `sudo` would similarly lose the Critical rating obtained by interpreting its name as a shell program. These are incidental shell readings removed by the coordinating decision, rather than evidence that those subjects actually access credentials or escalate privileges. [state.rs:2584](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/state.rs:2584), [classify.rs:2330](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/classify.rs:2330), [classify.rs:1955](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/classify.rs:1955)

   One genuine preservation detail remains unspecified: today’s credential search is ASCII case-insensitive. The amendment should explicitly retain that behavior for paths such as `.ENV`, and test it. The text alone does not settle the new matcher’s case handling. [classify.rs:112](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/classify.rs:112), [tasks.md:70](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:70)

   **d.** Yes, by the specified scope. `evaluate_with` retains its signature and command classifier; the new entry point shares its body and substitutes only step 5. Deny and ask rules retain the rendered `action`; other runtimes retain their current routing. Existing deny and ask matching happens before classification. Implementation equivalence remains to be tested. [plan.md:250](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:250), [policy.rs:536](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/policy.rs:536), [tasks.md:71](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:71)

   **e.** None of the three choices is wrong:
   
   - High for writes outside the project is defensible given the vocabulary’s concern with state Git cannot recover.
   - High for `unixSocket`, `process` and `tool` honestly reflects payloads this adapter does not inspect.
   - Checking credential markers against the file path retains a meaningful credential signal without treating JSON as executable shell text.

   Placement must retain its stated lexical limitation; it establishes names, not actual filesystem containment through symlinks. [plan.md:275](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:275), [risk.rs:9](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-core/src/risk.rs:9), [blast.rs:26](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/blast.rs:26)

   **f.** Yes. T017 expressly first asserts Low for the rendered defect input, then asserts Moderate, `FileWrite`, and a reason naming `fileAccess` for the held request. It therefore establishes the defect before asserting the fix. [tasks.md:71](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:71)

2. **P2 2 — questions that time out**

   **a.** No listed sequence is specified to become the person’s answer or consent. `question.answered` requires both `outcome: answered` and the command ID of Tervin’s own answer. Timeouts, foreign command IDs, other known outcomes and unknown outcomes become `question.closed`, with supplied answers retained in `raw`. A locally known settlement prevents sending an answer; a crossing press receives `-32056` and emits no answered event. This covers closed windows, delayed rendering, hidden windows and late presses. [spec.md:252](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:252), [tasks.md:103](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:103)

   **b.** Under the normative correction, **display sends nothing**. The window reports the person’s first interaction through `thread_question_engaged`; engagement is once per question, never independently generated by the backend, and suppressed after settlement. [review-gate.md:114](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:114)

   There is an unavoidable distributed timing limit: an interaction can cross a remote settlement whose notification Tervin has not received. The text cannot guarantee that no engagement packet is ever written after Muse’s remote settlement instant. It can require suppression once settlement is known; the settlement attribution rule still prevents a false answer.

   **c.** Yes. Both the spec and T035 plainly say a question can time out before being shown. The correction additionally requires saying that a visible, untouched question can time out. [spec.md:248](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:248), [tasks.md:111](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:111), [review-gate.md:118](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:118)

   **d.** Sending engagement merely on display would misstate the schema’s meaning to Muse. The correction removes that behavior. First interaction matches the recorded schema description and does not constitute an answer or consent. [research.md:468](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:468), [review-gate.md:116](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:116)

3. **P2 3 — reading Muse’s models**

   **a.** No ordinary discovery or catalogue-consumption path is specified to start `serve` automatically:
   
   - Muse discovery remains `--version` only.
   - `agents_discovery`, including launch-time `refreshAgents`, reaches that discovery.
   - `agents_overview` reads cached launch options.
   - Reading the catalogue for a Thread launch does not refresh it by spawning Muse.

   A Thread’s actual launch starts its host through the person’s launch action. [spec.md:301](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:301), [commands.rs:3397](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/commands.rs:3397), [commands.rs:3426](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/commands.rs:3426), [App.tsx:597](/Users/quintinbotes/Projects/tervin-muse/ui/src/App.tsx:597)

   **Tests are an explicit exception to requiring a UI press:** T010 and T022 start hosts automatically, but require R6’s network-denying wrapper and skip where `sandbox-exec` is absent. The suite is therefore specified never to start an unrestricted echo host. [tasks.md:54](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:54), [tasks.md:82](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:82)

   **b.** No operative paragraph still claims the unrestricted echo host has no outbound or startup effects. T004 retains its old claim as history and explicitly withdraws it; T023 marks its former discovery behavior superseded. R7 correctly leaves unrestricted connections and configuration-started processes unobserved. [tasks.md:41](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:41), [tasks.md:84](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:84), [research.md:441](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:441)

   **c.** FR-005’s adjacent sentence accurately describes the intended operation and the limits of observation. R1 supports disabling the launcher’s update check; R6 supports the sessionless catalogue exchange under network denial. Neither establishes unrestricted startup purity. The modal explicitly distinguishes unread from a successfully read empty catalogue. [spec.md:308](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:308), [research.md:31](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:31), [research.md:413](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:413), [spec.md:70](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:70)

   **d.** Yes. Item m names the new command and trait method; item i covers the spawn. Any extension to the existing `agents_overview` response or serialized `LaunchOptions` is also an IPC-surface change and should be expressly included in item m if that is how catalogue status and notes are transported. Today’s `LaunchOptions` has no catalogue-status or group-note field; the amendment does not settle that representation. [review-gate.md:28](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:28), [runtime.rs:698](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/runtime.rs:698), [tasks.md:84](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:84)

4. **The recorded P3 answers are adequate as planned work.**

   T012b qualifies the three capability notes and strengthens their test; it remains unfinished. T015 now names all four newer errors and prohibits treating them as an allow. US2.5 supplies accurate mode-specific sentences. US2.6 removes the observed-reissue promise. US4.2 states both trust limitations. Treating absent and null variants as no offered efforts invents no capability. [tasks.md:57](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:57), [tasks.md:67](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:67), [spec.md:163](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:163), [spec.md:169](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:169), [spec.md:231](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:231), [protocol.rs:76](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:76)

5. **Remaining P3 document details**

   - `File {kind, reads, path}` loses the original access value, yet the table promises to quote access verbatim. `write`, `control` and absent access collapse to the same input. Carry the original access in `Subject`, or change that reason requirement. [plan.md:247](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:247), [plan.md:268](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:268)
   - The late-press sentence always says “timed out,” although `-32056` can follow another settlement outcome. Use timeout-specific copy only for a known timeout; otherwise name the known outcome or say the question already settled. [spec.md:259](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:259), [research.md:464](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:464)
   - Synchronize the earlier display-based engagement paragraphs, task names and method names with the normative correction. Their explicit precedence prevents a competing design, but leaving them active-looking invites implementation mistakes. [review-gate.md:114](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:114)
   - Resolve catalogue-state transport and include any response-shape change under item m, as noted above. I found no other unlisted protected amendment.

| Area | Verdict |
|---|---|
| Approval design — a, b, c, j | **GO** |
| IPC and question design — g, h, m | **GO**, applying the normative interaction correction |
| Discovery spawn — i | **GO** |
| Mode and route decisions — d, k | **GO** |

The gating profile, live denial, resume behavior and unrestricted host effects remain unobserved where the documents say so; these design verdicts do not upgrade those claims.
```
