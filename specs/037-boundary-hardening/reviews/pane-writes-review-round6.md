# Spec 037 review: pane writes, round 6

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-037-review-brief-pane-writes-round6.txt` (codex-cli 0.169.0; 155,185 tokens) against 6bcc8c4c on wave-3-boundary-build. The final answer is recorded below unedited.



**The coordinating session's answer.** Every finding in this round is P3 wording, with no behaviour change asked for. Under the owner's three-round cap on a surface (2026-11-17), the listed corrections are applied exactly as written and checked by the wording regression and the four gates. There is no round 7.

```

Reviewed HEAD `6bcc8c4c`, read-only. No files changed. **Finding 2 remains OPEN.** The round 5 examples were corrected, but equivalent assertions remain elsewhere.

**P3 — Remaining outcome promises on the fill path.** These are not the retained quotations. Sending printable text without Return does not establish these outcomes under the person’s own bindings.

| File:line | Words exceeding the byte contract |
|---|---|
| [CommandHistory.tsx:14](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandHistory.tsx:14) | “It types rather than runs” |
| [DirectoryJump.tsx:16](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/DirectoryJump.tsx:16) | “It types rather than executes” |
| [CompletionMenu.tsx:17](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:17) | “It types rather than executes” |
| [PasteHistory.tsx:12](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/PasteHistory.tsx:12) | “It types rather than runs” |
| [ThreadPanel.tsx:584](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/ThreadPanel.tsx:584) | “fill the focused pane’s prompt, run nothing” |
| [useComposer.ts:663](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/terminal/useComposer.ts:663), [:666](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/terminal/useComposer.ts:666) | “run nothing”; running is “the one thing this route promises not to do” |
| [pastehistory.dom.test.tsx:9](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/pastehistory.dom.test.tsx:9) | “Enter types the entry rather than running it” |
| [palette.ranking.dom.test.tsx:27](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/palette.ranking.dom.test.tsx:27), [:38](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/palette.ranking.dom.test.tsx:38) | “running it is the one thing a picker may not do”; a newline is “the only thing that could have started” a Block |
| [app.completion.dom.test.tsx:507](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/app.completion.dom.test.tsx:507) | “not a way to run a command somebody has not finished reading” |
| [strings.ts:2527](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/lib/strings.ts:2527) | “command is typed rather than run” |
| [external_control.rs:766](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/tests/external_control.rs:766) | “where you read it before anything runs it” |
| [cli.rs:204](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/cli.rs:204) | “a fill never runs” |
| [cli.rs:245](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/cli.rs:245) | “where it fills and does not run” — live text used by the CLI usage, manual and completion descriptions |
| [ARCHITECTURE.md:2329](/Users/quintinbotes/Projects/tervin-boundary-build/docs/ARCHITECTURE.md:2329) | “`send-text` filling a prompt without ever running it” |
| [EXTENSIBILITY.md:35](/Users/quintinbotes/Projects/tervin-boundary-build/docs/EXTENSIBILITY.md:35) | “A fill never runs” |
| [UNIVERSAL-INPUT.md:88](/Users/quintinbotes/Projects/tervin-boundary-build/docs/UNIVERSAL-INPUT.md:88) | Running is “the exact thing this route promises not to do” |
| [saved.rs:304](/Users/quintinbotes/Projects/tervin-boundary-build/crates/block-engine/src/saved.rs:304) | “The user sees the line before it runs” |

**P3 — Other receiving-line and outcome claims remain.**

- [app.completion.dom.test.tsx:505](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/app.completion.dom.test.tsx:505): sending the whole flag “would leave `git commit ---amend` on the line.” The test observes outgoing bytes, not the receiving editor’s resulting line.
- [saved.rs:79](/Users/quintinbotes/Projects/tervin-boundary-build/crates/block-engine/src/saved.rs:79): a visible placeholder “is a command that fails loudly instead.” Preserving placeholder bytes does not guarantee failure.
- [pane-oneline.dom.test.tsx:637](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/pane-oneline.dom.test.tsx:637): the test-group name says “a completion erases the word it completes and nothing else.” Both tests now assert refusal with no bytes sent. Rename the group to describe those refusals; this is stale wording, not a reopening of D.

**P3 — Two replacement statements need qualification to match the code.**

- [SavedCommands.tsx:367](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:367) says an unfilled hole stays visible; the drawn sentence at [:370](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:370) says “They stay in the command as written.” For template `echo {{env:staging}}`, clear the prefilled field and submit: the renderer discards the empty value and substitutes the default at [saved.rs:94](/Users/quintinbotes/Projects/tervin-boundary-build/crates/block-engine/src/saved.rs:94). The PTY receives `echo staging`, without Return—not the placeholder. The wording must distinguish default substitution from retaining a placeholder.
- [ctl.rs:60](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:60) now says unqualified `send-text` “sends no Return of its own.” That must explicitly mean the fill form. An allowed `submit: true` sends `0x15`, the text, then `0x0D` at [:924](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/ctl.rs:924). The later paragraph describes this exception, but the opening sentence contradicts it.

Required before merge: replace the remaining outcome assertions with statements about bytes, rename the stale completion group, and correct the two replacement statements above. No behavior change or #223 fix is required by this review.

Source review only; I did not rerun the recorded gates. D remains closed, and finding 1/#223 remains outside this verdict.

**Finding 2: OPEN**  
**Merge wave-3-boundary-build: NO-GO — complete the wording corrections listed above.**
```
