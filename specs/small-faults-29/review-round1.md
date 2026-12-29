# Review, round 1

## Findings

### P1

1. **An empty Unstage request can discard the entire staging area.** Introduced in [`crates/git-service/src/lib.rs:2094`](../../crates/git-service/src/lib.rs#L2094).

   In an unborn repository, stage `a.txt` containing `original`, overwrite it with `edited`, then call `unstage(root, &[])`. The resulting `git reset -q --` resets the whole index. The staged version of `a.txt` is lost from the index despite no file being requested. Previously, `restore --staged` failed.

### P2

2. **The conflict check and staging operation can address different paths.** Introduced in [`crates/git-service/src/lib.rs:2042`](../../crates/git-service/src/lib.rs#L2042) and [`2071`](../../crates/git-service/src/lib.rs#L2071).

   Supply `["sub/"]` from an earlier status listing of an embedded repository. Before staging, replace that directory with an unmerged regular file named `sub`. The check asks about `sub/`, but staging strips the slash and adds `sub`. The conflict can consequently be marked resolved.

3. **Listing changed paths can now fail in a partial clone.** Introduced in [`crates/git-service/src/lib.rs:1078`](../../crates/git-service/src/lib.rs#L1078).

   Take a blobless partial clone where `HEAD` contains a committed modification to `a.txt` relative to the supplied base, and the base version's blob is absent locally. `--name-only` could identify the change from object IDs. `--numstat` needs the missing contents to calculate line counts, and `contained` prohibits fetching them. The caller loses the entire changed-path list.

4. **An older stored-output search can cancel the current search.** Introduced in [`ui/src/components/TerminalPane.tsx:1568`](../../ui/src/components/TerminalPane.tsx#L1568) and [`ui/src/terminal/patternfind.ts:125`](../../ui/src/terminal/patternfind.ts#L125).

   Search for `red` in regex mode with a long command whose stored pages are still loading. Change the query to `blue`. If the earlier page read finishes while the `blue` workers are running, it starts another `red` search and terminates the `blue` workers. The query check comes after the worker has installed its results and decorations. The overlay's generation counter protects its status text alone.

5. **Enter can select text that no longer matches.** Introduced in [`ui/src/components/TerminalPane.tsx:1609`](../../ui/src/components/TerminalPane.tsx#L1609) and [`1595`](../../ui/src/components/TerminalPane.tsx#L1595).

   Print `err1` and `err2` on separate rows, search for `err\d`, then have the running program overwrite `err2` with `okay`. Press Enter. Navigation selects the cached location before refreshing the matches. The refresh retains the existing grid stop, leaving `okay` selected even though only `err1` matches.

6. **A simple regex can still freeze the window after the workers finish.** Introduced in [`ui/src/terminal/patternfind.ts:158 to 166`](../../ui/src/terminal/patternfind.ts#L158).

   Print 100,000 `a` characters as one wrapped logical line and search for `a`. For each of the newest 1,000 matches, the window thread reconstructs the entire line and walks its cells twice from the beginning. That is roughly 200 million cell visits, plus repeated string construction. The two-second worker deadline cannot interrupt this work.

7. **An absent host key can compare equal to an empty recorded key.** Pre-existing in [`crates/tervin-app/src/remote.rs:886 to 888`](../../crates/tervin-app/src/remote.rs#L886).

   A persisted kept-shell row with `hostKey: ""` and a host for which `host_key` returns `Ok(None)` produces two lists containing the empty string. The comparison succeeds, allowing the connection attempt. The new timeout error propagates correctly, but an ordinary missing answer can still pass this check.

### P3

8. **A refused completion can remove an unrelated command from the handoff.** Introduced by the removal at [`crates/agent-runtime/src/handoff.rs:899`](../../crates/agent-runtime/src/handoff.rs#L899), using an existing pairing fallback at [`863`](../../crates/agent-runtime/src/handoff.rs#L863).

   Supply an unkeyed `CommandStarted("git status")`, followed by `CommandCompleted("git push", call_id="b", refused=true)` with no corresponding start on the page. The fallback associates the completion with the open `git status` record. The new filtering removes that record and incorrectly names `git status` as refused.

9. **Regex search drops significant trailing whitespace.** Introduced in [`ui/src/terminal/patternfind.ts:71`](../../ui/src/terminal/patternfind.ts#L71).

   Print `abc` followed by a nonbreaking space (`U+00A0`). Searching for `abc$` reports a match, while searching for `abc\u00a0$` misses it. `trimEnd()` removes characters the program actually printed along with terminal padding.

10. **Switching off regex mode can leave the status stuck at `…`.** Pre-existing in [`ui/src/components/SearchOverlay.tsx:90 to 105`](../../ui/src/components/SearchOverlay.tsx#L90).

    Enter `[` in regex mode, then disable regex mode with a literal `[` present in the terminal. The literal search runs, but `regexError` remains true and takes precedence over its result.

## Verification

Read-only review of `git diff remote-board-931...HEAD`, including the changed tests and surrounding code. No files changed and no tests executed. The inputs above are code-derived reproduction cases.

I found no additional definite regression in the temporary-folder copy, dependency removal, or worker termination and marker disposal paths.

Verdict: NO-GO.

## What was done

All ten were fixed with a test that failed before: 1, 2 and 3 in `git-service`, 4, 5, 6, 9 and 10 in
the find bar, 7 in `remote.rs`, 8 in `handoff.rs`. The brief asked for one review, so the
corrections had none of their own.
