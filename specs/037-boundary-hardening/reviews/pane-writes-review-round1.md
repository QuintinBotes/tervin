# Spec 037 design review: pane-writes, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-pane-writes.txt` (codex-cli 0.169.0; 129,848 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed HEAD `4e1e97d`, read-only. No files changed. Four findings prevent pane-boundary sign-off.

1. **P1 — Paste History bypasses the picker guard and can submit.**  
   [PasteHistory.tsx:86](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/PasteHistory.tsx:86) calls `pasteIntoPane`, which reaches `deliverPaste → term.paste → onData → api.ptyWrite` without `writeToPane`.

   Concrete input: recall `printf 'RAN%s' -FROM-HISTORY-\r`, with literal ASCII followed by **U+000D**, into a pane with bracketed paste off. Only trailing U+000A is stripped. [links.ts:359](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/links.ts:359) counts one line and requires no confirmation. The exact text, including U+000D, reaches the PTY; the picker closes without a notice. A real zsh PTY executed it and printed `RAN-FROM-HISTORY-`.

   This route predates both reviewed commits. It nevertheless disproves the proposed inventory of protected routes. Picker recall must pass the shared text guard, report refusal, and remain open. The ordinary clipboard-paste path can retain its separate behavior.

2. **P2 — Outer activation handlers close three pickers despite refusal.**

   - **Palette:** select a recorded Block containing `x\u000F` (**U+0078 U+000F**). Nothing reaches the PTY and the control-character notice is correct, but [CommandPalette.tsx:1207](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/CommandPalette.tsx:1207) closes the palette unconditionally. This affects both regular fill callers, at :419 and :1172.
   - **Explorer:** choose Insert path for `/x\r` (**U+002F U+0078 U+000D**). Nothing reaches the PTY and the line-break notice is correct, but [FileExplorer.tsx:1097](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/FileExplorer.tsx:1097) closes the context menu unconditionally.
   - **Universal Search:** select a Block containing `x\u000F`. Nothing reaches the PTY and the notice is correct, but [UniversalSearch.tsx:655](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/UniversalSearch.tsx:655) switches to Terminal **before** checking the write, and [:792](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/UniversalSearch.tsx:792) closes the search regardless.

   These refusals receive the same dismissal as success. Return an outcome through the activation layers; close and switch only after `written`. Explorer’s existing newline test checks the notice and bytes, but does not assert that its menu survives.

3. **P2 — Completion can erase outside the word being completed.**  
   [CompletionMenu.tsx:80](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/CompletionMenu.tsx:80) counts UTF-16 units; [TerminalPane.tsx:1532](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/TerminalPane.tsx:1532) converts that count directly to DELs.

   Concrete input: command line `echo 😀` (**U+0065 U+0063 U+0068 U+006F U+0020 U+1F600**), candidate `X` (**U+0058**), as an arbitrary bash completion may return. `insertionFor` produces `{erase: 2, text: "X"}`. The PTY receives **U+007F U+007F U+0058**. Real zsh deletes the emoji and the preceding space, leaving `echoX`.

   Thus **yes**, a caller can choose an erase count that removes the person’s text beyond the completed word. Replacement must use deletion behavior established for the receiving editor, or refuse replacement where that cannot be established. Add a real-PTY regression for this input; an ASCII erase-count test cannot hold this claim.

4. **P2 — Three global pickers successfully fill a pane that remains hidden.**  
   Command History, Saved Commands and Directory Jump open globally ([keymap.ts:210](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/keymap.ts:210)). Their success handlers close the picker without revealing Terminal:

   - [CommandHistory.tsx:88](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/CommandHistory.tsx:88)
   - [SavedCommands.tsx:96](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/SavedCommands.tsx:96)
   - [DirectoryJump.tsx:109](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/DirectoryJump.tsx:109)

   Concrete inputs from Board: History command or rendered Saved Command `pwd` (**U+0070 U+0077 U+0064**), or Directory Jump path `/tmp` (**U+002F U+0074 U+006D U+0070**). The PTY receives `pwd` or `cd /tmp`, without Return; the picker disappears and Board remains visible. Reveal the target pane after a successful write, preserving the current surface on refusal.

All listed callers now select the correct refusal sentence. I found no branch that reports `written` using a refusal notice. The complete caller assessment is:

| Caller | Refusal behavior | Successful write / surface behavior |
|---|---|---|
| BlocksPanel:922 | Correct notice; stays | Writes, then Terminal |
| CommandHistory:76 | Correct notice; stays | Hidden-pane issue above |
| CommandPalette:419, :1172 | Correct notice; outer handler closes | Writes, then Terminal |
| CommandPalette:1247 | Correct notice; stays | Writes, then switches and closes |
| CompletionMenu:157 | Correct notice; stays | Closes after write; erase defect above |
| DirectoryJump:104 | Correct notice; stays | Hidden-pane issue above |
| FileExplorer:1056 | Correct notice; outer handler closes | Writes before switching from Agents |
| SavedCommands:91 | Correct notice; stays | Hidden-pane issue above |
| TerminalPane:3240 | Correct dropped-pane notice | No picker/surface transition |
| TerminalPane:5059 | Correct restored-command notice | No transition; pending command is consumed before the attempt |
| ThreadPanel:604 | Correct notice; retains prompt | Writes, clears prompt, then Terminal |
| UniversalSearch:656 | Correct notice; switches and closes | Switches before write |
| useLedger:222 | Correct notice; stays | Writes, then Terminal |
| useComposer:674 | Correct notice; retains prompt | Writes, then clears prompt; already on Terminal |

For question 2, **Paste History is an additional application-text route**. Also, `onData` carries xterm’s protocol replies as well as human input, as [TerminalPane.tsx:4524](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/TerminalPane.tsx:4524) acknowledges. Those replies are terminal protocol traffic, rather than another picker exception.

For T101, **sharing the predicate is right**. Ledger deliberately renders an unsuitable row as ordinary table data: no `onSelect`, no keyboard stop, and no “fill” promise ([useLedger.ts:312](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/ledger/useLedger.ts:312), [Table.tsx:108](/Users/quintinbotes/Projects/tervin-boundary/ui/src/design/glow/Table.tsx:108)). The existing [ledger.dom.test.tsx:742](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/ledger/ledger.dom.test.tsx:742) explicitly establishes that distinction. This is an **absent action on a data row**, not a displayed, silently disabled control. Always offering fill would promise an operation already known to be refused.

Keep the blank-intent exclusion, preserve newline-first refusal precedence, and leave live `noPane`/`noShell` handling in the write handler. The proposed carriage-return/U+000F DOM test is appropriate.

Validation used source tracing, in-memory execution of extracted repository functions, and a real zsh PTY. I did not run the application or full suites.

**Landed commits baa2418 and 359965c: NO-GO for sign-off on the reviewed head.** Required changes: propagate refusal through all three outer activation handlers, switch Universal Search only after success, correct completion erasure, reveal successful global-picker fills, and close the pre-existing Paste History bypass.

**Starting code on T101: GO.**
```
