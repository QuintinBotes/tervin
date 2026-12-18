# Spec 037 review: pane writes and file writes, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-037-review-brief-pane-and-file-writes-round3.txt` (codex-cli 0.169.0; 93,482 tokens) against 2f601e05 on wave-3-boundary-build. The final answer is recorded below unedited.

```

Reviewed HEAD `2f601e05`, read-only. No files changed. **Two P2 findings prevent sign-off.**

1. **P2 — An extending completion can still erase preceding text or submit the line through printable-key bindings.**

   [CompletionMenu.tsx:82](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:82) produces the suffix, and [:164](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:164) sends it as raw input. The shared guard excludes control characters but does not establish what printable input does in the receiving editor.

   Concrete input: Completion Menu receives prompt line `echo abc` (**U+0065 U+0063 U+0068 U+006F U+0020 U+0061 U+0062 U+0063**). The pane is connected, with zsh actively editing that line in its **emacs keymap**, outside vi command mode.

   - With `bindkey k backward-kill-word`, candidate `abckkX` (**U+0061 U+0062 U+0063 U+006B U+006B U+0058**) extends `abc`. The PTY receives **U+006B U+006B U+0058**. The first `k` removes `abc`; the second removes `echo`; `X` is inserted. The buffer becomes `X`.
   - With `bindkey k accept-line`, candidate `abck` (**U+0061 U+0062 U+0063 U+006B**) produces **U+006B** at the PTY. That byte executes `echo abc`, printing `abc`, without a Return from the person.

   I reproduced both receiving-editor outcomes in real zsh PTYs and evaluated the head’s extracted `insertionFor` against these inputs. Completion reports `written` and closes at [:171](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CompletionMenu.tsx:171).

   Removing generated DELs correctly fixes the previous concrete examples. This remaining dependency already existed for extending completions, but it defeats the broader “completion never erases” decision and answers question 4 **yes**. It is the same unseen-binding problem, now exercised by payload characters.

   **Required for sign-off:** use an established literal-insertion mechanism that bypasses receiving key bindings, or refuse the fill when those semantics cannot be established. Apply the guarantee at the shared picker boundary; another character blacklist cannot establish it. Add real-editor regressions for these cases.

2. **P2 — The second directory check can approve pathname identity belonging to a different directory from the writer’s held descriptor.**

   [commands.rs:10341](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:10341) calls `symlink_metadata(dir)`. That identifies the object currently reached by the sampled name, rather than the directory used by `openat` and `renameat`. `symlink_metadata` refuses a final symlink but follows ancestor symlinks.

   Concrete layout, all on one filesystem:

   ```text
   /project/.tervin/specs/       H, holding demo.md = "Original"
   /project/.tervin/spare/       F, holding a valid demo.md = "Decoy"
   /outside/x/                  empty
   /outside/y                   absent
   ```

   Save valid edited text into `demo.md`, with this interference schedule:

   1. The writer opens **H**. Its first predicate passes. It writes the temporary file and completes `renameat`, placing the edited `demo.md` in **H**.
   2. Before [commands.rs:7353](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7353), rename `/project/.tervin/specs` to `/outside/x/specs`, then rename `/project/.tervin/spare` to `/project/.tervin/specs`. The writer still holds **H**; the fixed project location now contains **F**.
   3. The second `held_directory_path` returns `/outside/x/specs`, correctly locating **H** outside.
   4. Before the predicate consumes that path at [:7354](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7354), rename `/outside/x` to `/outside/y`, then create `/outside/x -> /project/.tervin`.
   5. The anchored walk opens **F**, refusing links at `.tervin` and `specs`. But `symlink_metadata("/outside/x/specs")` follows the ancestor link `x` and also identifies **F**. The comparison at [:10343](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:10343) succeeds.

   The writer returns success without cleanup. The edited text remains in **H**, at `/outside/y/specs/demo.md`. The subsequent project read-back sees **F**’s valid decoy document.

   The old name comparison rejected the sampled `/outside/x/specs`. This is therefore an additional acceptance introduced by this change. It requires same-user interference; it is not a stationary repository-link escape. It also differs from the documented out-and-back sampling limitation: **H never returns inside, and its second kernel location sample is outside**.

   Comparing directory identity is the right decision. Taking the purported held identity from a reusable pathname does not implement that decision.

   **Required for T034:** supply the writer’s actual descriptor identity to the predicate and compare its `fstat` identity with the anchored directory’s descriptor identity, retaining the link refusals and location sampling. Add a regression with interference after the second location lookup. This closes the object-substitution gap without promising atomic confinement against arbitrary renames.

The other requested conclusions are:

- **Paste History finding 2 is fixed.** [TerminalPane.tsx:1920](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1920) returns `noShell` using `writableBackendId`. [PasteHistory.tsx:101](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/PasteHistory.tsx:101) posts the refusal and returns before switching or closing. The recorded `pwd` supervisor-loss case now follows the required path.
- **Ordinary directory cases retain the intended checks.** Persistent links at `.tervin` or `specs` fail `O_NOFOLLOW`; unrelated links elsewhere in the project do not enter this fixed walk. A stable project-root symlink is deliberately resolved. Different devices cannot match merely because inode numbers coincide. Ordinary directory replacements fail identity comparison. Finding 2 above is the additional rename-and-alias acceptance that the second check misses.
- **Caller result handling has no new inversion beyond the findings above.** The round-2 `writeToPane` callers retain their refusal returns and write-before-switch ordering, including the palette, explorer and search outer handlers. Paste History now does likewise for `noShell`.
- **Two acknowledged paste qualifications remain.** The pane context-menu Paste still discards the answer at [TerminalPane.tsx:7014](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:7014), while its outer handler closes the menu at [:7108](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:7108). That is an **inherited P3**, unchanged here. Also, `asked` intentionally reveals Terminal before a later confirmation calls `sendPaste`; this is the existing pending-confirmation flow, not a reported delivery success.
- The separate read-back issue **#216** and the two inherited file-write P3s remain outside these blockers. The former `cannotErase` wording issue disappears with that answer.

Validation was source tracing, execution of the extracted head completion function, and real zsh PTYs. I did **not** execute the filesystem interference schedule or rerun the full suites. The commit records Rust, lint and typecheck passing; Vitest records **5516 passed, 1 failed**, with the failure reported as pre-existing and intermittent.

| Item | Verdict |
|---|---|
| Pane writes D | **OPEN** — DEL generation is gone, but the concrete printable-binding cases still erase preceding text or submit |
| Pane writes round 2 finding 2 | **CLOSED** — reachability refusal precedes delivery, switch and close |
| File writes item 2 | **OPEN** — case spelling is corrected, but the replacement comparison does not reliably identify the held directory |

**Pane writes sign-off: NO-GO.** Establish literal-insertion semantics or refuse when unavailable, and cover the printable-binding cases.

**T034 merge: NO-GO.** Compare the actual held descriptor’s identity and add the second-sample substitution regression.
```
