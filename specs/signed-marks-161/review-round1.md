**NO-GO**

I found a file-overwrite regression, several ways genuine shell marks stop working, and a reproducible disagreement between the host and the window. This verdict covers functional correctness. I did not assess forgery, signing bypasses or secret disclosure.

## Findings

### P1 — Opening a Nushell pane can overwrite a user-owned file

`crates/shell-integration/src/lib.rs:276–283,302`  
`crates/tervin-app/src/commands.rs:430–438`

- **Reproduction** — Have an existing `~/Library/Application Support/nushell/vendor/autoload/tervin.nu` containing personal configuration. Open a Nushell pane.
- **Actual** — `status()` treats the file's existence as proof of installation. The new `refresh_installed()` replaces its entire contents without checking ownership, preserving edits or making a backup. This path also runs when automatic injection is disabled.
- **Expected** — Refresh only identifiable, unmodified Tervin installations. Preserve an unfamiliar or edited file and explain why it was left alone.

This contradicts `SECURITY.md:476–478` and the new changelog's promise that personal shell files are untouched.

### P2 — Reattaching between two pieces of a genuine mark loses it in the window

`ui/src/components/TerminalPane.tsx:4600–4636,5928`  
`crates/terminal-core/src/pty.rs:627–634`

- **Reproduction** — Split a genuine zsh command-start sequence after its `133;C;` prefix. Deliver the first piece as the final replay chunk, then the replay boundary, then the remaining bytes with the host's accepted-mark list.
- **Actual** — The reattach banner is written into xterm between the pieces. The daemon's scanner retains the original sequence across that boundary. The window loses the command start, leaving its accepted payload unconsumed and the Block pairing counts liable to diverge.
- **Expected** — Preserve terminal parser continuity across the replay boundary. Display the banner outside the byte stream or defer it until a complete sequence boundary.

**Reproduced with the installed xterm parser**, the branch's banner and mark-list functions, and genuine zsh hook output.

| Delivery | Host list | Window consumed | Unconsumed |
|---|---|---|---:|
| Ordinary split | A, C, D, A | A, C, D, A | 0 |
| Split at reattach | A, C, D, A | A, D, A | 1 |

The banner insertion predates this branch. The unconsumed signed-mark entry and the failure to achieve the new agreement guarantee are relevant to this change.

### P2 — Bash can record a successful result against the wrong command

`crates/shell-integration/assets/tervin.bash:197–204`  
`crates/session-manager/src/lib.rs:267–270`

Run these three lines, preserving the leading space on the last one.

```bash
HISTCONTROL=ignorespace
false
 true
```

- **Actual** — Bash omits the last line from history. The hook reads the preceding entry and reports `false` with exit status 0. I reproduced this on Bash 3.2.57 through a real PTY.
- **Expected** — Associate the result with the current submission or report that its command text is unavailable. An older history entry must never acquire the current result.

This is **also present on the base branch**. Signing preserves the incorrect association. The plan's “What is still possible” acknowledges that the shell's report has no independent confirmation, but does not identify this history-selection error.

### P2 — Bash function tracing produces command starts inside the prompt

`crates/shell-integration/assets/tervin.bash:183–204,275–288`

```bash
set -T
true
false
```

- **Actual** — In the real PTY, `set -T` produced a second command start before its prompt finished. The next submission's completion was paired with that earlier start. The hook emitted command start number 13 before drawing prompt end number 11, and repeated this ordering on subsequent commands. The prompt ends are consequently refused.
- **Expected** — Prompt processing must finish without recording its own commands, including when Bash inherits the DEBUG trap into functions.

The extra command starts reproduce on the base branch. The loss of genuine prompt ends follows from the new counter ordering.

### P2 — `nounset` leaves the prompt displaying an obsolete mark

`crates/shell-integration/assets/tervin.zsh:127,148–175`  
`crates/shell-integration/assets/tervin.bash:131,185,282–286`

```sh
set -u
echo hello
```

- **Actual** — Both shells report an unset `TERVIN_REPORT_GIT`. Bash also reports an unset `COMP_LINE` and loses the subsequent command boundaries. In zsh the next prompt reuses its previous `B`, although newer marks have already been emitted. Subsequent prompt ends therefore stop counting.
- **Expected** — Optional variables should use unset-safe expansions. A skipped optional Git report must leave prompt generation intact.

Reproduced in both real PTYs. The unset-variable errors existed before this change. The stale signed prompt is an additional consequence.

### P2 — Bash's new arithmetic temporaries collide with readonly user variables

`crates/shell-integration/assets/tervin.bash:59–79`

```bash
readonly r=100
echo hello
```

- **Actual** — Bash 3.2 prints `local: r: readonly variable` and repeated assignment errors throughout the hook. The signing calculation cannot complete correctly. This did not happen with the base hook.
- **Expected** — Use namespaced temporary variables and handle calculation failure without flooding the user's terminal or silently losing recording.

Reproduced on a real PTY.

### P2 — Nushell replaces dynamic prompt indicators with static strings

`crates/shell-integration/assets/tervin.nu:100–109`

For example, configure a status-dependent indicator.

```nu
$env.PROMPT_INDICATOR = {||
    if $env.LAST_EXIT_CODE == 0 { "> " } else { "! " }
}
```

Then alternate successful and failing commands.

- **Actual** — The first `pre_prompt` evaluates the closure and overwrites it with its rendered string plus the mark. Future prompts read that string. The original closure is gone. The same applies to the two vi indicators.
- **Expected** — Preserve the original indicator and its dynamic evaluation on every prompt.

There is an additional compatibility problem on Nushell 0.118. The hook defaults missing legacy indicator variables to empty strings and then creates them. Those variables take precedence over the newer `$env.config.prompt` settings, potentially hiding the configured indicators. See the [Nushell prompt configuration documentation](https://www.nushell.sh/book/configuration.html).

This finding is from source inspection. Nushell was unavailable locally.

### P2 — A reloaded window can claim recording has resumed when it cannot

`crates/tervin-app/src/commands.rs:599–603,779–816,858–861`  
`ui/src/components/TerminalPane.tsx:2407–2414,2603–2608,4650–4682,7036–7043`

- **Reproduction** — With the daemon running, reach the existing `SecretPrinted` state in a Bash pane. Reload the window and reattach while the shell is idle.
- **Actual** — The daemon retains its signing state. The new Block builder starts in `Reporting`, replayed signals are skipped, and the attach response carries only the pane ID and whether it is alive. The window can show “shell integration on” and “Blocks resume from here” despite the permanent loss of recording. A later unsigned prompt may produce a different warning.
- **Expected** — Restore the daemon's current recording availability and reason during attach, independently of replay retention.

The plan explicitly describes `SecretPrinted` under “What a person sees”. Its loss across reattachment is undocumented.

### P2 — The first Block after reattachment can have the wrong directory

`crates/tervin-app/src/commands.rs:601–603,771–784`  
`crates/block-engine/src/builder.rs:927–952`

- **Reproduction** — Start in directory A. Run `sleep 5; cd /tmp` in a daemon-backed pane. Disconnect the window during the sleep and reattach after the shell has drawn its next prompt. Run `pwd`.
- **Actual** — The new builder receives directory A from the saved session. The genuine directory report for `/tmp` is in replay, which the builder skips. The first live command opens a Block using A even though it runs in `/tmp`.
- **Expected** — Restore the last accepted directory independently of replayed Block creation, or represent it as unknown until refreshed.

This is an inherited reattachment problem that the new signed-directory path leaves unresolved.

### P2 — Older fish versions cannot execute the new hook

`crates/shell-integration/assets/tervin.fish:16–17,51–82`

- **Reproduction** — Open a pane using fish 3.1.2 with automatic integration.
- **Actual** — The hook claims a minimum of fish 3.0 but now repeatedly calls `math` with `bitxor`. That function arrived in fish 3.2.0, according to the [fish release notes](https://fishshell.com/docs/current/relnotes.html). Older versions cannot perform these calculations.
- **Expected** — Check the required arithmetic capabilities before installing the hooks and report an unsupported version cleanly. Correct the minimum-version documentation.

Verified against the published release notes, without a local fish executable.

### P3 — Counter exhaustion silently ends recording

`crates/terminal-core/src/marks.rs:213–220`  
`crates/block-engine/src/builder.rs:750–765`

The first unrepresentable count is **16,777,216**, roughly 2.8 million ordinary six-mark commands.

The Rust implementation explicitly refuses every subsequent mark. Its comment says the pane reports this, but the builder's `Unsigned` transition requires either a recognized handoff or zero previously accepted prompts. An established local shell satisfies neither condition.

The pane should report exhaustion explicitly, and the design should document the limit. The plan's “What is still possible” does not mention it.

### P3 — The pane header contradicts its new integration states

`ui/src/components/TerminalPane.tsx:5602–5611,7036–7039`

Both `Unsigned` and `SecretPrinted` populate `noBlocksReason`. The header consequently displays **“no prompt marks”**, including when the explanation explicitly says marks are arriving.

Use a label such as “recording off” or distinguish unsigned marks from absent marks.

## What I checked

Reviewed `origin/v3-p4-models...HEAD`, from `fb3258e7` to `33b87758`, including the plan, `CLAUDE.md`, the relevant architecture and security sections, all five hook implementations, injection and refresh, the PTY and daemon paths, Block integration transitions, app IPC, window handling and associated tests.

I ran isolated real-PTY checks with Bash 3.2.57 and zsh 5.9 using synthetic test values. I compared several failures against the base hooks. Ordinary resize, Ctrl-C during editing, basic vi mode, multiline quoted input, changed `IFS`, `noclobber` and zsh `ksh_arrays` behaved correctly in the cases exercised. I also ran the split-mark experiment against the installed xterm parser.

I did not run the full Rust or UI suites, launch Tervin or its daemon, or execute fish, Nushell or PowerShell. I did not conduct adversarial forgery testing, cryptanalysis or secret-disclosure investigation, so questions 1 and 4 remain unassessed.

**No repository files were changed.**