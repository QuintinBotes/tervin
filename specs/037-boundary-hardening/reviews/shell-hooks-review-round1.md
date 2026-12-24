# Spec 037 design review: shell-hooks, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-shell-hooks.txt` (codex-cli 0.169.0; 132,432 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `4e1e97d`. No files changed. I ran in-memory probes with bash 3.2.57 and zsh 5.9; fish, PowerShell and nushell behavior below is source-based. I did not run the PTY suite.

1. **P2 — The hostname remains an OSC injection field.**

   Both bash 3.2.57 and zsh 5.9 accepted this value for `HOSTNAME` and `HOST`, respectively:

   ```text
   localhost/anchor\x07\x1b]133;D;0\x07\x1b]133;A\x07
   ```

   Sourcing the current hooks wrote this prefix, followed by the actual working directory:

   ```text
   \x1b]7;file://localhost/anchor\x07
   \x1b]133;D;0\x07
   \x1b]133;A\x07
   ```

   Tervin parses `Cwd { host: None, path: "/anchor" }`, `CommandFinished { exit_code: Some(0) }` and `PromptStart`. Encoding only `PWD` leaves this unchanged.

   The writers are [tervin.bash:30](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.bash:30) and [tervin.zsh:24](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.zsh:24); interpretation is at [signals.rs:314](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:314) and [signals.rs:638](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:638).

   Specify hostname handling for all four hooks. A path encoder is insufficient because it preserves `/`, which changes the authority/path boundary. Validate the whole authority and replace invalid values using a documented fallback, or encode it with an authority-specific policy. If encoding hostnames, account for [remote_host’s comparison of the encoded text](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:342); it currently performs no percent-decoding.

2. **P2 — “Every path byte round-trips without a parser change” is false.**

   Concrete input: on a Unix filesystem accepting non-UTF-8 filenames, zsh 5.9 with `LC_ALL=C`, directory bytes `/tmp/x\xFF`. The proposed encoder writes:

   ```text
   \x1b]7;file://localhost/tmp/x%FF\x07
   ```

   Tervin records `/tmp/x\uFFFD`, whose final character is UTF-8 `EF BF BD`, rather than byte `FF`. The decoder accumulates bytes correctly, then loses invalid UTF-8 through [String::from_utf8_lossy at signals.rs:914](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:914). [ShellSignal::Cwd stores a String](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:47).

   `%07` and `%1B` survive exactly. `%C3%A9` also survives as UTF-8 `é`; an isolated `%E9` does not.

   Keep this change narrow by explicitly limiting exact round-trip claims to valid UTF-8 paths and documenting existing replacement behavior for other bytes. Preserving arbitrary Unix filename bytes would require a separate representation change.

   Decoded controls are not reinterpreted where the inspected UI draws paths: [TerminalPane.tsx:6241](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/TerminalPane.tsx:6241), [BlocksPanel.tsx:857](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/BlocksPanel.tsx:857) and [ContextInspector.tsx:374](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ContextInspector.tsx:374) use React text and attributes. BEL and ESC there do not become terminal instructions, although controls can be visually inconspicuous.

3. **P3 — The encoding design needs shell-specific implementation constraints.**

   For the encoder proposed at [plan.md:375](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:375):

   - **bash 3.2.57 and zsh 5.9:** a separate `local LC_ALL=C` assignment before length, slicing and ordinal operations worked in both. My probe recovered `C3 A9 F0 9F 98 80 FF 07 1B`, then observed the caller’s original locale restored.
   - **bash signed-byte trap:** `printf '%02X' "'$byte"` produced `FFFFFFFFFFFFFFC3` for byte `C3` on this bash. `%02X` supplies a minimum width, not truncation. Normalize the ordinal with `& 255` before formatting.
   - **fish:** use `string escape --style=url -- "$PWD"`. Its byte loop preserves exactly the proposed safe alphabet, including `/`, and percent-encodes everything else. A fish character-indexing loop is unnecessary. See the [fish 4.0.2 implementation](https://raw.githubusercontent.com/fish-shell/fish-shell/4.0.2/src/common.rs).
   - **PowerShell:** obtain `[Text.Encoding]::UTF8.GetBytes($p)` once, then iterate bytes, preserving the ASCII safe set and formatting others as `%XX`. Encode the complete string before iteration so surrogate pairs remain intact. The existing hook already uses this UTF-8 conversion for base64 at [tervin.ps1:24](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:24); [GetBytes documentation](https://learn.microsoft.com/en-us/dotnet/api/system.text.encoding.getbytes?view=net-10.0) describes the conversion.

   A distinguishing input is `é`: UTF-8 byte encoding gives `%C3%A9`; formatting its character value gives `%E9`, which Tervin decodes to a replacement character. `😀` additionally catches UTF-16 code-unit implementations.

4. **P3 — Require a cheap common path and no command substitution in the bash encoder.**

   At [tervin.bash:175](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.bash:175), encoding runs before every prompt. Use this shape:

   - Return an entirely safe path immediately.
   - Otherwise copy maximal safe runs and format only unsafe bytes.
   - Return through a dedicated result variable, or stream encoded pieces inside the OSC framing. `encoded=$(__tervin_encode ...)` creates a subshell even when the function contains only builtins.
   - Avoid repeatedly rebuilding the entire output for each safe byte. Caching the encoded path until `PWD` changes is an optional further saving.

   The installed bash 3.2.57 **does** support `printf -v` with `%02X`; `-v` was introduced in [bash 3.1](https://lists.gnu.org/archive/html/info-gnu/2005-12/msg00003.html). A compatibility fallback can stream builtin `printf` output without a subprocess.

   Also clarify whether “no subprocess per prompt” means encoding alone: [tervin.fish:23](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.fish:23) already runs `hostname` every prompt. Fish provides a [`$hostname` variable](https://fishshell.com/docs/current/language.html#special-variables).

5. **P3 — Base64 is safe framing, but PowerShell’s numeric-status premise needs qualification.**

   The hooks’ base64 outputs contain no BEL or ESC. Their `shell=` values and OSC 133 A/B/C strings are constants. Bash/zsh capture numeric `$?`; fish interpolates numeric `$status`. No additional encoding is needed for those values.

   PowerShell instead copies `$global:LASTEXITCODE` without numeric validation at [tervin.ps1:46](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:46), then interpolates it at [tervin.ps1:54](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:54). PowerShell automatic variables are generally writable, as [Microsoft documents](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_automatic_variables?view=powershell-7.5).

   A script assigning a control-bearing string to `LASTEXITCODE` therefore defeats the assumption that this field necessarily contains a number. I did not execute that case in pwsh. It belongs to the already acknowledged in-pane-program trust limit; it need not expand this directory-only fix, but the review should not certify the unconditional numeric claim.

6. **P3 — Nushell may remain responsible for OSC 7, with a more precise limitation statement.**

   “Tervin does not encode it” is honest about [tervin.nu:25](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.nu:25), but alone describes ownership, not behavior.

   In [nushell 0.114.1’s source](https://raw.githubusercontent.com/nushell/nushell/0.114.1/crates/nu-cli/src/repl.rs), OSC 7 encodes controls and non-ASCII bytes but leaves literal `%` unchanged. Consequently `/tmp/%41` is reported literally and Tervin records `/tmp/A`. Separately, with OSC 2 enabled, nushell writes the directory raw into its title sequence: the BEL-plus-marker directory can inject marks through that route despite its encoded OSC 7.

   T076 should record the installed version’s actual full stream, including title emissions and literal percent triplets. The known-limit wording at [tasks.md:211](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:211) permits leaving these upstream behaviors open. Disabling OSC 7 and writing Tervin’s own would address its encoding, but would not close the separate title route. That takeover is unnecessary for the explicitly scoped four-hook change.

7. **P3 — The tests must observe the complete resulting prompt, and describe Block impact accurately.**

   The existing helper stops after the first newly observed completion when its drain is zero: [real_shells.rs:353](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/tests/real_shells.rs:353). The directory report follows that completion. T072 must collect through the resulting prompt and trailing signals; otherwise results depend on PTY chunk boundaries.

   Send escaped shell expressions rather than raw control bytes through the PTY, and use a controlled prompt so the test measures the hook’s serialization. Include a literal percent triplet such as `%41`, both UTF-8 examples above, and hostname cases.

   Also, the supplied injection certainly forges **signals**, but an ordinary integrated `cd` emits its genuine completion before reporting cwd. [builder.rs:648](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/builder.rs:648) finishes only an existing command. Thus the injected `D;0` does not, by itself, prove that the completed `cd` Block’s status is overwritten. Keep the signal assertions; require a separate reproduction before claiming that particular Block-status consequence.

**NO-GO for starting T072–T076 as currently specified.** Amend the design to:

1. Specify hostname serialization and add hostname regression cases.
2. Limit exact round-trip claims to valid UTF-8, explicitly recording the existing non-UTF-8 limitation.
3. Require unsigned byte conversion, builtin-only result handling and collection through the complete post-command prompt.
4. Make T076’s observation and documentation cover nushell’s literal-percent behavior and other directory-bearing OSC emissions.

A nushell takeover or a general path-representation rewrite is not required for this scope.
```
