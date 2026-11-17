# Spec 037 review: pane writes and file writes, round 4

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-037-review-brief-pane-and-file-writes-round4.txt` (codex-cli 0.169.0; 176,854 tokens) against bd866e59 on wave-3-boundary-build. The final answer is recorded below unedited.

```

Reviewed `bd866e59`, read-only. No files changed. **One P2 keeps pane writes D open. T034 item 2 is closed.**

1. **P2 — A departed program can leave bracketed paste enabled for an editor that cannot receive it.**

   [TerminalPane.tsx:1542](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1542) adds the frame solely from xterm’s mode bit, read at [:1722](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1722). That bit can describe the previous receiver.

   Concrete input through **Saved Commands**, whose rendered text reaches `writeToPane` at [SavedCommands.tsx:91](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:91):

   - Start interactive bash 3.2 with its standard Readline bindings and `set -o vi`.
   - Run nested `zsh -f -i`. At its prompt, zsh emits `CSI ? 2004 h`.
   - Kill that nested zsh with `SIGKILL` from another pane. Bash resumes its prompt without emitting `CSI ? 2004 l`. Xterm still reports bracketed paste **on**, but the receiving editor is now bash 3.2’s Readline, which has no bracketed-paste handler.
   - Type `echo abc`: **U+0065 U+0063 U+0068 U+006F U+0020 U+0061 U+0062 U+0063**, leaving the cursor at the end in vi insertion mode.
   - Accept a parameterless Saved Command whose template renders `dd`: **U+0064 U+0064**. In that insertion mode, both `d` characters ordinarily insert themselves.

   The PTY instead receives:

   ```text
   U+001B U+005B U+0032 U+0030 U+0030 U+007E
   U+0064 U+0064
   U+001B U+005B U+0032 U+0030 U+0031 U+007E
   ```

   The generated ESC changes Readline’s vi mode; `dd` deletes the existing line. No custom printable binding is needed.

   I reproduced this with real bash **3.2.57** and zsh **5.9** PTYs. After the framed fill, a subsequent user Return submitted an empty line. Under the identical schedule, bare `dd` preserved the line as `echo abcdd`, and that subsequent Return printed `abcdd`. A separate check with the installed xterm confirmed that the enable sequence followed by bash’s returned prompt leaves its mode bit true.

   The code implements the recorded xterm-based decision, and fixes round 3’s two inputs while zsh remains the receiver. **The decision is insufficient to close D**, because it equates terminal mode state with the current editor’s paste handling.

   This is also the reachable disagreement requested in question 3. `writeToPane` generates no CR/LF, and its only added control code points are the frame’s two ESCs. Here those ESCs reach an incompatible editor and act as keys.

   **Required:** in this returned-to-bash state, send exactly the validated plain text under the decided fallback, or refuse without sending bytes. A departed receiver’s mode bit alone must not authorize framing. Add a shared-boundary regression and a real-PTY regression for this transition.

2. **P3 — Unconditional “nothing runs” promises exceed the explicitly permitted typed fallback.**

   Examples remain at [SavedCommands.tsx:244](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/SavedCommands.tsx:244), [CommandHistory.tsx:229](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/CommandHistory.tsx:229), and especially [useComposer.ts:1147](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/surfaces/terminal/useComposer.ts:1147): “Nothing runs until you press Return there.” The shared function still opens with “never run it” at [TerminalPane.tsx:1506](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/components/TerminalPane.tsx:1506).

   I reproduced the permitted fallback in real zsh using:

   ```sh
   unset zle_bracketed_paste
   bindkey -e
   bindkey k accept-line
   ```

   With `echo abc` at the prompt, a bare picker fill `k` runs that line without Return. That is expressly allowed as the person’s configuration by the new decision; the unconditional outcome promise is therefore false.

   The completion footer’s no-Return statement is narrower and accurate. Its paste-versus-typed description, and the corresponding claims in [ARCHITECTURE.md:2886](/Users/quintinbotes/Projects/tervin-boundary-build/docs/ARCHITECTURE.md:2886), [plan.md:413](/Users/quintinbotes/Projects/tervin-boundary-build/specs/037-boundary-hardening/plan.md:413), and [tasks.md:255](/Users/quintinbotes/Projects/tervin-boundary-build/specs/037-boundary-hardening/tasks.md:255), also need the receiver-state qualification exposed by finding 1.

   **Required:** align the footers and comments with the limited contract, and update [wording.test.ts:98](/Users/quintinbotes/Projects/tervin-boundary-build/ui/src/design/wording.test.ts:98), which currently requires the broader promise.

**File writes T034 item 2 is correctly fixed.** [commands.rs:7293](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7293) obtains metadata from a duplicate of the held descriptor. Both checks receive it, including the second at [:7365](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7365). The decisive comparison at [:10357](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:10357) compares that held identity against the anchored walk’s descriptor identity.

Consequently, round 3’s reused sampled pathname cannot make F match itself: held H differs from anchored F. The writer refuses and attempts descriptor-relative cleanup in H; F’s decoy remains untouched. Both location lookups and the anchored walk’s link refusals remain. The regression at [:15366](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:15366) exercises the relevant substitution interval. Moving H earlier in that test does not invalidate it, since the intervening writes use H’s descriptor.

The other three predicates retain their acceptance rules: plan at [:4488](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:4488), project file at [:7180](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:7180), notebook at [:9896](/Users/quintinbotes/Projects/tervin-boundary-build/crates/tervin-app/src/commands.rs:9896). They ignore the metadata. The new shared clone/metadata operation can additionally refuse a save on failure before creation; it adds no accepted location.

Validation comprised source tracing, real-shell PTY reproductions, and an installed-xterm mode check. I did not execute filesystem interference or rerun the suites. The commit records Rust, lint and typecheck passing; the main Vitest run exited 1 on worker-start failures, with those two files passing separately. Issue #216 and the named inherited P3s remain outside these fixes.

| Item | Verdict |
|---|---|
| Pane writes D | **OPEN** |
| File writes T034 item 2 | **CLOSED** |
| Pane-writes sign-off through `4043f8e6` | **NO-GO** — fix stale-receiver framing, add the transition regressions, and reconcile the promises |
| T034 merge | **GO** |
```
