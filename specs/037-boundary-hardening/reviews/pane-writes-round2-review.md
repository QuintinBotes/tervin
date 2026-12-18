# Spec 037 review: pane-writes-round2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-pane-writes-round2.txt` (codex-cli 0.169.0; 118,739 tokens) against ced98f4b on wave-3-boundary-build. The final answer is recorded below unedited.

```

Reviewed HEAD `ced98f4b`, read-only. No files changed. **NO-GO for combined sign-off:** completion still assumes deletion behavior it has not established, and Paste History can dismiss a failed delivery as success.

1. **P2 — Printable ASCII does not establish what DEL does in the receiving editor.**

   [TerminalPane.tsx:1561](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1561) checks the replacement’s characters, then writes one DEL per character. It does not establish the receiving keymap or editing mode. [CompletionMenu.tsx:161](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:161) therefore still permits destructive replacements outside the completed word.

   Concrete input: Completion receives line `echo abc` (**U+0065 U+0063 U+0068 U+006F U+0020 U+0061 U+0062 U+0063**) and candidate `X` (**U+0058**). With zsh configured using `bindkey '^?' backward-kill-word`, `abc` passes both replacement tests. The PTY receives **U+007F U+007F U+007F U+0058**. A real zsh changed its buffer from `echo abc` to `X`: the DELs removed the preceding command too.

   There is also a counterexample without rebinding DEL individually. Under stock zsh vi command mode, type `echo abc`, then Escape. The cursor stands on `c`, so `currentLine` supplies `echo ab`—**U+0065 U+0063 U+0068 U+006F U+0020 U+0061 U+0062**. Accept candidate `X` (**U+0058**, permitted by programmable completion). The PTY receives **U+007F U+007F U+0058**. DEL is `vi-backward-char`; the following `X` removes the preceding space. A real zsh buffer became `echoabc`.

   Thus the exclusions address the measured drawing/count problems, but do not establish safe replacement across receiving editors. The universal claim at [ARCHITECTURE.md:2870](/Users/quintinbotes/Projects/tervin-boundary-build/docs/ARCHITECTURE.md:2870) is false.

   **Required:** establish the actual receiving editor’s deletion behavior and mode before replacing, or refuse nonempty replacement when that cannot be established. Another character exclusion cannot fix these examples.

2. **P2 — Paste History closes and switches when the supervisor is already lost.**

   [pasteIntoPane at TerminalPane.tsx:1945](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1945) tests the retained backend ID, rather than the reachability test in `writableBackendId` at :1669. Supervisor loss deliberately retains that ID.

   Concrete input: from Board, recall Paste History entry `pwd` (**U+0070 U+0077 U+0064**) into a pane whose supervisor connection has ended. The shared text test passes. `pasteIntoPane` returns `sent` at :1959, but `onData` obtains no writable target at :4591. **Nothing reaches the PTY.** Nevertheless, [PasteHistory.tsx:100](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/PasteHistory.tsx:100) switches to Terminal and closes the picker, with no delivery-refusal notice.

   I reproduced this using the extracted head functions and real xterm paste handling: the connected case wrote `[112,119,100]`; the lost-supervisor case wrote nothing. Both closed and switched.

   **Required:** have the paste helper return an unwritable-shell refusal using the same reachability check as `submitToPane`; have Paste History state that refusal and retain both picker and surface.

3. **P3 — The new replacement-refusal sentence misdescribes refused ASCII words.**

   [strings.ts:140](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/lib/strings.ts:140) says the word holds characters “beyond plain ASCII.” Completion of `HEAD^` (**U+0048 U+0045 U+0041 U+0044 U+005E**) to `X` (**U+0058**) writes nothing and gives that sentence, although every character is ASCII.

   Describe the uncertainty about erasing the screen-derived word, including possible character drawings. This is separate from whether refusal itself is correct.

Removing multi-line Paste History recall is the right implementation of round 1’s requirement to pass the **shared text guard**. That guard rejects line breaks, including when bracketed paste is enabled. The old framed branch could avoid submission where bracketed paste was functioning, but the framed-or-confirmed behavior as a whole did not satisfy the existing picker contract.

The old confirmation did display the complete text—the dialog renders `paste.text` at [TerminalPane.tsx:7236](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:7236). Therefore the objection is **not missing disclosure**. A confirmed, unbracketed multi-line recall would be a second submitting-picker exception, with consent given beforehand. CLAUDE.md requires an argument for permitting that exception; a confirmation alone does not establish the sequence rationale or authorize another submitter. Retaining that behavior would require an explicit policy/design change.

I re-read the complete caller table:

| Caller, head line | Refusal behavior | Successful-write ordering |
|---|---|---|
| BlocksPanel:922 | Notice; retains surface | Write, then Terminal |
| CommandHistory:76 | Notice; stays open | Write, then Terminal and close |
| CommandPalette:424, :1178 | Notice; `false` reaches outer handler | Write, then Terminal and close |
| CommandPalette:1255 | Notice; stays open | Write, then Terminal and close |
| CompletionMenu:161 | Stays open; ASCII refusal wording issue above | Closes after `written`; replacement defect above |
| DirectoryJump:104 | Notice; stays open | Write, then Terminal and close |
| FileExplorer:1057 | Notice; `false` retains menu | Write, then switch from Agents and close |
| SavedCommands:91 | Notice; stays open | Write, then Terminal and close |
| TerminalPane:3287, dropped paths | Correct notice | No surface transition |
| TerminalPane:5106, restored command | Correct notice | No transition; pending command remains consumed beforehand |
| ThreadPanel:604 | Notice; retains prompt and surface | Write, clear prompt, then Terminal |
| UniversalSearch:658 | Notice; retains search and surface | Write, then Terminal and close |
| useLedger:222 | Notice; retains surface | Write, then Terminal |
| useComposer:674 | Notice; retains prompt | Write, then clear prompt; already Terminal |
| PasteHistory:86, :94 | Text refusals stay open; unreachable-shell defect above | `sent` or `asked`, then Terminal and close |

I found no remaining `writeToPane` caller that discards a refusal, closes over it, or switches before attempting the write. I found no `written` outcome reported using a refusal branch. For Paste History, `asked` intentionally switches before the later confirmation writes a long single-line entry; that pending-confirmation flow is distinct from finding 2’s failed delivery.

For question 5, **the literal answer remains yes**, but the remaining unguarded routes are ordinary terminal operations:

- Clipboard paste, including the pane context-menu Paste, uses the separate paste gate: [TerminalPane.tsx:3660](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:3660) and [:7039](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:7039).
- xterm protocol replies and mouse reports reach the PTY through `onData`/`onBinary` at [:4585](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:4585) and :4601. **G still holds:** these are terminal traffic, not another picker exception.
- Completion’s generated DELs are constructed after testing the candidate text. Their behavior is finding 1.

I found no additional picker-payload route bypassing `paneTextRefusal`. Paste History now tests its payload before framing or broadcast delivery.

Validation used source tracing, in-memory execution of head functions, real xterm paste handling, and real zsh PTYs. I did not rerun the full suites; the gates recorded in commit `19bf3174` remain recorded evidence, not independently repeated results.

| Item | Verdict | Decisive head evidence |
|---|---|---|
| **A** | **CLOSED** | [PasteHistory.tsx:86](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/PasteHistory.tsx:86): guard precedes paste; refusal returns without closing |
| **B** | **CLOSED** | [CommandPalette.tsx:1215](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandPalette.tsx:1215), [FileExplorer.tsx:1098](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/FileExplorer.tsx:1098), [UniversalSearch.tsx:801](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/UniversalSearch.tsx:801): outer handlers preserve `false` |
| **C** | **CLOSED** | UniversalSearch:658–663: write and refusal return precede switch |
| **D** | **OPEN** | TerminalPane:1561–1562: ASCII `abc` still permits DELs that erase earlier text under the concrete binding above |
| **E** | **CLOSED** | CommandHistory:89, SavedCommands:97, DirectoryJump:110, PasteHistory:100 reveal after success/pending confirmation; finding 2 is a separate false-success case |
| **F** | **CLOSED** | [TerminalPane.tsx:1575](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1575) and [useLedger.ts:308](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/ledger/useLedger.ts:308): shared predicate, newline first, blank exclusion retained |
| **G** | **CLOSED** | TerminalPane:4585: protocol replies remain terminal traffic |

**NO-GO for signing off baa2418, 359965c and the listed follow-up commits together on this head.** Required changes are findings 1 and 2: establish safe receiving-editor replacement semantics or refuse replacement, and propagate Paste History’s unreachable-shell refusal without closing or switching. Add regressions for both and correct the universal deletion claim. Finding 3 is a nonblocking copy correction.
```
