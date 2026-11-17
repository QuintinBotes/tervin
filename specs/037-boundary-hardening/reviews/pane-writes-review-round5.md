# Spec 037 review: pane writes, round 5

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-037-review-brief-pane-writes-round5.txt` (codex-cli 0.169.0; 123,272 tokens) against 4da44ced on wave-3-boundary-build. The final answer is recorded below unedited.



**The coordinating session's answer.** D is CLOSED. Finding 1 is in the step runner, which this branch does not change, and the reviewer says it is outside the changed path; it confirms #223 with a real-PTY reproduction and is tracked there. A fix needs the receiving editor's identity from the shell-integration hooks, a protected surface with its own plan and review, so it does not hold this branch, as #203 and #221 did not hold theirs. Finding 2's wording sweep is completed on this branch before merge.

```

Reviewed HEAD `4da44ced`, read-only, including the four implementation/prose commits through `23b34a99`. No files changed. **D is closed; the P3 remains open. A separate inherited P2 affects sequence submission.**

1. **P2 — Stale paste mode still changes the command submitted by the sequence runner.**

   This is outside the changed `writeToPane` path. [steprunner.ts:749](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/lib/steprunner.ts:749) accepts a multiline step using `paneFramesPaste`; [:915](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/lib/steprunner.ts:915) adds the frame and Return. Consent to the displayed sequence does not establish that the receiving editor will read those bytes as that sequence.

   Concrete reproduction in a real PTY:

   - Connected pane running bash **3.2.57**, with Tervin’s bash hook loaded, standard Readline vi bindings, initially in insertion mode.
   - Define `iecho() { printf 'EXPECTED-%s\n' "$*"; }`.
   - Run nested `zsh -f -i` (**5.9**), wait for bracketed paste to be enabled, then kill zsh externally with `SIGKILL`.
   - Bash returns to an **empty prompt**. Its hook emits the command-end and prompt marks; no bracketed-paste disable appears. Xterm’s reading remains on.
   - Submit an allowed, reviewed workflow/notebook step containing `iecho FIRST\niecho SECOND`.

   The displayed step’s code points are:

   ```text
   U+0069 U+0065 U+0063 U+0068 U+006F U+0020 U+0046 U+0049 U+0052 U+0053 U+0054
   U+000A
   U+0069 U+0065 U+0063 U+0068 U+006F U+0020 U+0053 U+0045 U+0043 U+004F U+004E U+0044
   ```

   The PTY receives:

   ```text
   U+001B U+005B U+0032 U+0030 U+0030 U+007E
   [the displayed step above]
   U+001B U+005B U+0032 U+0030 U+0031 U+007E U+000D
   ```

   Observed result: the opening frame leaves insertion mode, and Readline consumes the initial `i` as a vi command. Bash executes **`echo FIRST`**, whose code points are:

   ```text
   U+0065 U+0063 U+0068 U+006F U+0020 U+0046 U+0049 U+0052 U+0053 U+0054
   ```

   It prints `FIRST`, bypassing the displayed `iecho` function. The second command was also changed, to `iecho SECONd`, printing `EXPECTED-SECONd`. The hook reported both altered commands.

   No custom printable-key binding was involved. The added ESCs caused the change. [paneObservability:2279](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:2279) does not establish editor identity; a reporting bash can therefore reach this path.

   **Required:** stale xterm mode alone must not authorize multiline framing. Establish suitable receiving-editor semantics independently, or refuse the multiline submission before sending bytes. Add a regression covering the returned, hooked bash and the runner’s actual submission construction. This finding does **not** reopen picker D.

2. **P3 — Unconditional outcome promises remain, including a drawn picker footer.**

   The decisive omission is [SavedCommands.tsx:386](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:386), the parameter form’s footer:

   > It will be typed into the pane, not run.

   This form reaches the same render-and-write path at [:89](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:89). A template rendering `k`, with `echo abc` being edited by zsh under `bindkey k accept-line`, sends bare `k` and runs the existing line. That is permitted by the decision, but contradicts this footer.

   [wording.test.ts:144](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/design/wording.test.ts:144) omits **“not run”** from its forbidden patterns. I evaluated that expression against the existing footer: it accepts it.

   These additional nonquotation assertions remain:

   | Location | Remaining assertion |
   |---|---|
   | [SavedCommands.tsx:90](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:90), [CommandHistory.tsx:71](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandHistory.tsx:71), [DirectoryJump.tsx:102](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/DirectoryJump.tsx:102) | “Typed, not run.” |
   | [CommandPalette.tsx:926](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandPalette.tsx:926) | Other picker rows “wait[] for a person to press Return.” |
   | [CommandPalette.tsx:999](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandPalette.tsx:999) | The branch row “does not run it,” therefore “nothing here checks anything out.” |
   | [UniversalSearch.tsx:50](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/UniversalSearch.tsx:50), [:53](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/UniversalSearch.tsx:53) | “Nothing here runs anything”; the command is written “unrun.” |
   | [CompletionMenu.tsx:64](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:64) | Describes returned keystrokes as turning the receiving line into the completed line, which suffix selection alone cannot guarantee. |
   | [FileExplorer.tsx:1523](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/FileExplorer.tsx:1523) | “the line sits at the prompt to be read, edited or abandoned.” |
   | [composer.route.dom.test.tsx:15](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/terminal/composer.route.dom.test.tsx:15), [:175](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/terminal/composer.route.dom.test.tsx:175) | No newline means “nothing can execute until” Return; absence of CR/LF proves “nothing has executed.” |
   | [palette.git.dom.test.tsx:19](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/palette.git.dom.test.tsx:19), [:352](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/palette.git.dom.test.tsx:352), [:364](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/palette.git.dom.test.tsx:364) | Commands are “offered rather than performed”; the test name says `does_not_run_it`; its comment says “not performed.” |
   | [search.universal.dom.test.tsx:379](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/search.universal.dom.test.tsx:379), [:390](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/search.universal.dom.test.tsx:390) | The test name says `does_not_run_it`; its comment makes a trailing newline the distinction between offering and running. |

   Related inherited statements about the same rule also exceed the limited contract:

   - [docs/AGENTS.md:1047](/Users/quintinbotes/Projects/tervin-boundary-build/docs/AGENTS.md:1047): “`--submit` is the one way outside text runs.”
   - [strings.ts:1958](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/lib/strings.ts:1958), drawn in External control settings: “Text put at a prompt does not run.” [prose.test.ts:689](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/design/prose.test.ts:689) repeats that claim.
   - [ctl.rs:60](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:60), [:985](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:985), [:987](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:987), and [:1000](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:1000): “never runs,” “nothing run,” “a fill cannot execute,” and the audit message “nothing ran.”

   These are distinct from the expressly retained quotations of CLAUDE.md’s shorthand.

   **Required:** finish replacing the outcome assertions with byte-contract statements, including the parameter form; cover that form in the wording regression and include “not run.” Rename tests whose asserted evidence establishes only the bytes sent.

   The limited decision itself is sound for picker fills. However, the claims of complete wording coverage at [ARCHITECTURE.md:2960](/Users/quintinbotes/Projects/tervin-boundary-build/docs/ARCHITECTURE.md:2960), [plan.md:990](/Users/quintinbotes/Projects/tervin-boundary-build/specs/037-boundary-hardening/plan.md:990), and [tasks.md:321](/Users/quintinbotes/Projects/tervin-boundary-build/specs/037-boundary-hardening/tasks.md:321) are premature.

**D is correctly implemented.** The decisive line is [TerminalPane.tsx:1542](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1542): `submitToPane(paneId, text)`. The guard at [:1555](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1555) precedes it, and [:1599](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1599) UTF-8 encodes that text directly.

On no traced `writeToPane` path does Tervin add a frame, ESC, Return, DEL or another control character. There is no counterexample input. Completion selects a suffix at [CompletionMenu.tsx:83](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:83) and passes it through that boundary. The accepted interpretation of the person’s bindings remains consistent with this behavior.

Validation included source tracing, evaluating the extracted head functions against all **65 C0/DEL/C1 code points** and sampled valid Unicode fills, and real bash/zsh PTYs. Bare `dd` preserved the round-4 line; the sequence reproduction above demonstrated the separate defect. I did not rerun the full suites. The recorded gates include a Vitest run that was not fully green, with `app-restart.test.ts` not observed passing. Bash 5.1+ and fish were not driven. T034’s closed finding and merge GO remain untouched.

| Item | Verdict |
|---|---|
| Pane writes D | **CLOSED** |
| Unconditional-promises P3 | **OPEN** |
| Pane-writes sign-off through `23b34a99` | **NO-GO** — complete the limited-contract wording and its regression coverage |
| Branch merge | **NO-GO** — complete that wording work and prevent the demonstrated stale-mode corruption of consented multiline submissions |
```
