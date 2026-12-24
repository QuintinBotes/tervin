# Wave 1 code review, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-code-review-brief-round3.txt` (codex-cli 0.169.0; 144,686 tokens) against 12d2b326 on wave-1-build. The final answer is recorded below unedited.

```

**N1: CLOSED. N2: CLOSED**, by source-level replay of round 2’s inputs. No new P1 or P2 found.

I changed no files. Both focused Cargo runs were blocked by the read-only sandbox at `.cargo-build-lock`; no tests executed here. `git show --remerge-diff` also required a prohibited temporary directory, so I inspected the merge’s combined diff and parent-to-result comparisons instead.

1. **N1 — CLOSED.** The original `fs/write_text_file` request now reaches [the contained-session refusal](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:1708) before `handle_write`, Rules, or filesystem access. The arbiter therefore never swaps the file, and the outside file receives no write. Reads receive the same refusal and explanatory `CONTAINED_FILES` message.

   `contained` is calculated as `isolation != Worktree`, covering both Container and gVisor. Initialization advertises both file capabilities and terminals as false. Terminal creation remains actively refused; the remaining terminal methods require entries in this session’s empty terminal map. Permission requests decide an agent action without executing it. Unknown methods return an error. I found no remaining ACP client-method route to host-file contents or host command execution for these sessions.

   Worktree sessions retain the previous advertised capabilities and unchanged handlers.

2. **N2 — CLOSED.** With the original archived record behind the directory link:
   
   - Successful shutdown reaches `remove_record`, which refuses opening the linked directory. The archived file survives, Stop reports the link refusal, and registration remains.
   - Failed shutdown reaches `read_record`, which refuses the directory before reading its contents. Nothing is handed to the reaper, and Stop promises no retry.

   Record-content reads, listings, and removals now use checked descriptors. Pathname metadata probes remain: `forget`’s `exists()` and diagnostic `symlink_metadata` calls.

   [CheckedDir::names](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-core/src/paths.rs:397) correctly clears errno before every `readdir`, distinguishes EOF from an error, and returns an error instead of accepting an incomplete listing. Opening `"."` creates a separate open-file description, so listings share no offset.

   The writer extraction preserves its previous behavior: trusted base, `mkdirat(0700)`, directory `fchmod(0700)`, exclusive `0600` temporary files, link refusals, rename and sync ordering, and error texts.

   The two retained choices are acceptable:
   
   - If `exists()` finds no matching file through the link, Stop can succeed after confirmed shutdown without touching an archived record. Task ownership remains, and a releasing verdict subsequently refuses the linked-directory listing.
   - Returning false after a refused handoff read preserves the session’s actual shutdown error and promises no retry. Including the link reason immediately would improve diagnosis, but its omission does not falsely claim cleanup or release anything.

3. **Merge resolution — preserves both sides.** Both `models` and `muse` remain exported. [Claude’s reaper](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/claude/mod.rs:715) retains container cleanup through `reaped_and_said`, then uses `Shared::publish`, preserving the base’s locked raw-before-event publication.

   [Muse’s Discovery constructor](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/muse/mod.rs:121) derives presence from `Located`, timestamps after the version probe, and supplies no endpoint. A different program named `muse` produces `Observed`, `available: false`, and the explanatory note. That means a binary was found; it does not claim Muse readiness, authentication, provider connectivity, or Supported capability.

Two **P3 findings** remain:

- **Documentation overstates Stop’s reporting — [SECURITY.md:645](/Users/quintinbotes/Projects/tervin-wave1-build/SECURITY.md:645).** Input: link the records directory to an archive without `T.H.toml`, then successfully stop H. Stop can succeed rather than refuse and explain the link. Failed shutdown likewise need not name the link. Narrow the sentence to describe refused record operations and the subsequent release refusal.

- **CheckedDir’s public methods accept paths beyond one filename — [paths.rs:369](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-core/src/paths.rs:369), [paths.rs:387](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-core/src/paths.rs:387).** API input `open_file("../outside")` or `remove("../outside")` can escape the held directory; an absolute argument also overrides the descriptor. Current production callers supply `file_name()`, so this does not reopen N2. Validate a single normal filename component to make the helper enforce its documented boundary.

Apart from that documentation sentence, I found no new evidence overclaim. Scripted peers and Docker stand-ins are identified; none establishes container support. The 31 early-return Docker tests provide no new container observations.

The two answer commits change **no IPC command, SQLite schema, rules-engine file, shell-integration hook, manifest, or lockfile**. Scoped whitespace checks passed.

**NO-GO for merging yet, solely on the recorded test gates.** The [roadmap requires green checks](/Users/quintinbotes/Projects/tervin-wave1-build/docs/superpowers/plans/2026-11-14-road-to-standard.md:173). Before merge, obtain passing merged-tree workspace Rust and full Vitest runs, investigating any repeated failures. Isolated passes do not establish that these failures also occur at `ac8d128d`. No implementation change is required by N1, N2, or the merge-resolution review; the P3 findings are nonblocking.
```
