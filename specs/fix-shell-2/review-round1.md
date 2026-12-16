# Review round 1 (the one review): Codex gpt-6.3-astra, of the built diff at 0d88c75f

## Findings

**P1 — The Nushell change breaks an existing Rust unit test.**  
`crates/shell-integration/assets/tervin.nu:24` — **Introduced**

- **Input:** `cargo test -p shell-integration no_hook_redraws_a_mark_its_shell_already_emits`
- **Expected:** Pass because the hook emits no duplicate command-start marker.
- **Actual:** The new comment contains `133;C`. The assertion at `crates/shell-integration/src/lib.rs:534` searches the entire embedded script, including comments. I reproduced the predicate against both revisions. The base has no matches, HEAD has `133;C`.

Reword the comment or make the test ignore comment lines. This failure is independent of whether Nushell is installed.

**P2 — Long Bash prompt entries introduce substantial latency on every prompt.**  
`crates/shell-integration/assets/tervin.bash:123` — **Introduced**

- **Input:** Set `PROMPT_COMMAND` to `true ` followed by 30,000 `x` characters before loading the hook, then submit three `echo xyz` commands.
- **Expected:** Prompt processing remains reasonably close to the previous implementation's cost.
- **Actual:** On interactive macOS Bash 3.2.57, the original hook took **130 ms** for the session and HEAD took **2,101 ms**. With 10,000 characters, the measurements were 82 ms and 321 ms respectively.

The substring shortcut helps ordinary typed commands, but every actual prompt entry necessarily passes it. The two wildcard removal expressions exhibit quadratic behavior on long entries. I measured approximately 495 ms for those two expansions alone at 30,000 characters.

**P2 — A finished program can leave its title on a Nushell tab indefinitely.**  
`crates/shell-integration/assets/tervin.nu:33` — **Introduced**

- **Input:** In an unpinned Nushell pane, run `print -n $"\u{1b}]2;building\u{7}"`, then `cd /tmp`.
- **Expected:** After returning to the prompt, the tab reflects the current directory.
- **Actual:** The program's `building` title remains. Disabling Nushell's title removes the subsequent title update that previously replaced it. `ui/src/lib/store.ts:689` gives `oscTitle` precedence over the directory, and `setPaneCwd` at line 7069 preserves that title.

A fixed, empty title at the appropriate prompt boundary would allow the existing directory fallback to work without putting raw directory bytes back into OSC 2.

**P3 — Startup silently treats socket-directory lookup errors as absence.**  
`crates/tervin-core/src/paths.rs:220` — **Introduced**

- **Input:** A deep home and an account-owned `$TMPDIR` with mode `0600`, containing an existing fallback directory.
- **Expected:** Startup reports that it cannot inspect the existing directory, preserving the previous error behavior.
- **Actual:** `symlink_metadata` returns `PermissionDenied`, `.is_ok()` returns false, and `temp_dir_is_private()` returns true. Startup succeeds without checking the existing directory. Binding subsequently fails.

Only `ErrorKind::NotFound` establishes absence. Propagate other lookup errors.

**P3 — The new socket-directory test derives its expected result from the implementation under test.**  
`crates/tervin-core/src/paths.rs:901–903` — **Introduced**

- **Input:** Change `temp_dir_is_private()` to always return `false`, then run `startup_makes_no_temp_socket_directory_that_nothing_binds_in` on macOS.
- **Expected:** The test detects that #407 has returned.
- **Actual:** Both production code and the assertion agree that the directory should exist. The test passes.

Use independently constructed private and shared directory fixtures with explicit expected outcomes.

**P3 — The Nushell regression test does not establish that OSC 9;9 is disabled.**  
`crates/shell-integration/tests/real_shells.rs:2261–2265` — **Introduced**

- **Input:** Remove the `osc9_9 = false` assignment while retaining the OSC 2 change, and run the test with Nushell's default OSC 9;9 setting.
- **Expected:** The regression test detects the missing half of #212.
- **Actual:** OSC 9;9 is already off by default. The fixture never enables it, and the assertions never check for its raw sequence.

Explicitly enable both settings in the fixture and assert their absence from the captured stream. Exercise the inherited `TERVIN_NU_LOADED=1` case too.

## Existing behavior and verification

- The `$(declare -p PROMPT_COMMAND ...)` subshell at `tervin.bash:108` **already existed**. The new splitting logic introduces no additional subprocesses, but the plan's statement that nothing forks overstates the behavior of the complete helper.
- The Claude hook's use of `runtime_dir()` at `crates/agent-runtime/src/claude/mod.rs:546` **already existed** and remains separate from the fallback-directory change.
- Bash 3.2 checks preserved caller positional parameters, globbing, and shell options in the cases exercised. The string branch also handled a readonly `entry` variable.
- I reviewed the socket creation and permission-setting paths for correctness. I did not perform adversarial cross-account testing.

The working tree was clean. I made no changes. Bash 5 and Nushell were unavailable as installed executables, and I did not rebuild the Rust workspace under the read-only constraint. The deterministic Rust test failure alone is sufficient to block this change.

VERDICT: NO-GO
## Dispositions
- P1 `no_hook_redraws_a_mark_its_shell_already_emits` failed: the new tervin.nu comment held `133;C`. Reworded. Fixed (#212 commit).
- P2 long bash entries slow: the cut used `${2#*;}` and `${2%%;*}`, both quadratic in an entry's length on bash 3.2 under UTF-8. Now `${2/;*/}` and a substring by length, both linear: the reviewer's 30,000-character entry, three lookups each of the entry and `echo xyz`: 0.067 s against 0.060 s for the old hook (was 0.37 s). Fixed (#399 commit). Left: 1,000 entries before the one asked for take 0.11 s against 0.013 s, since each cut copies the rest; no real PROMPT_COMMAND has that many.
- P2 a program's title stays on a nushell tab: the hook now writes an empty title at each prompt (pre_prompt hook), which the store reads as cleared, so the tab falls back to the directory. Asserted in the nushell test. Fixed (#212 commit).
- P3 lookup errors read as absence: only NotFound is absence now. Fixed (#407 commit).
- P3 test derived its expectation from the implementation: the startup assertion is now unconditional on macOS, and `a_directory_others_can_write_to_is_not_private` checks the privacy test on 0700 and 1777 fixtures. Fixed (#407 commit).
- P3 the nushell test did not prove OSC 9;9 off: the fixture turns both on in config.nu and the test asserts neither sequence is written; seen failing with the `osc9_9 = false` line removed. The nested `TERVIN_NU_LOADED=1` case is not exercised by a new test. Fixed (#212 commit).
