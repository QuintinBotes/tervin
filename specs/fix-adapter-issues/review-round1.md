# Review round 1

Codex (codex-cli 0.169.0), `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, of
`specs/fix-adapter-issues/plan.md` as first written, before any code, from the brief
`docs/superpowers/plans/2026-11-19-adapter-issues-brief.txt`. A first run of the same review with
an earlier wording of the brief was stopped by the provider's content filter and returned no
verdict; the brief was reworded and run again. The verdict below is that second run's `-o` file,
verbatim.

---

#200 — NOT CONFIRMED

P2 — Adding an assignment can lower the rating. Send `{"command":"/bin/echo","args":["delete from demo"],"env":[{"name":"NOTE","value":" where "}]}`. Both the current and legacy classifiers rate the bare command Critical because they find `delete from` and see no ` where `. With the prefix, both find ` where ` in the environment value and rate the line Low. With default rules, Tervin runs the command without the approval it would have required for the bare line. The legacy floor compares two readings of the same prefixed line.

P1 — The prefix can also remove a hold the owner explicitly required. With an Exact RequireApproval rule for `/bin/echo ok`, send `{"command":"/bin/echo","args":["ok"],"env":[{"name":"X","value":"1"}]}`. The rule misses `X=1 /bin/echo ok`, the classifier rates it Low, and Tervin runs it without asking the person.

P2 — The raw line preserves empty values, quotes, spaces, newlines, `=`, `~` and `$`. `classify.rs` recovers those values by removing quotes and splitting at the first `=`. Git's separate syntax check rejects the backslash in the spelling `GIT_AUTHOR_NAME='O'\''Reilly' git status`, so that request gets a High rating even though the parsed author name is correct and Git treats that variable as inert. For duplicates, `GIT_PAGER=less GIT_PAGER=cat git status` describes an effective value of `cat` because the last setting wins, but Git's reader checks both entries and rates the command High because it also sees `less`.

P2 — Rejecting malformed shapes is right. An entry like `{"name":"X","value":7}` should fail before consent instead of silently dropping the requested setting. The shell-identifier restriction also rejects usable Unix names. For `{"command":"/usr/bin/printenv","args":["A-B"],"env":[{"name":"A-B","value":"ok"}]}`, today's spawn can print `ok`. The plan returns `ERR_INVALID_PARAMS` before asking the arbiter.

#214 — NOT CONFIRMED

P1 — A directory descriptor survives a move outside the project. Approve a write to `/work/project/src/note.md`. After the walk opens `src`, move it to `/work/parked-src` on the same filesystem and put a fresh directory at `/work/project/src`. The final `openat` uses the held descriptor and saves `/work/parked-src/note.md`. Every no-follow check can succeed. There is also a separate race at the base. If `/work/project` is renamed while approval waits and replaced with a symlink to `/work/other`, the proposed base open follows it and can write `/work/other/src/note.md`.

P2 — A pre-existing dangling link can survive resolution. Let `/work/project/draft.md` point to the absent `/work/project/new.md` and request a write to `draft.md`. `resolve_in_project` canonicalizes the project directory and appends `draft.md`. Today's write follows the link and creates `new.md`. The proposed write refuses and says the path changed during approval, although nothing moved.

A link to an existing in-project directory is resolved to its target, even when the requested file is new. On macOS, an existing project under `/var` and the deepest existing ancestor of a request under it both canonicalize under `/private/var`. A regular file substituted for a directory fails the directory open. A real replacement directory is accepted if it is already there when opened, even if it contains a different file at the approved pathname. A concurrent `mkdirat` that returns `EEXIST` can proceed through the same no-follow directory open, as the existing create branch does.

The two existing `open_below` callers retain their filesystem behavior as specified. `CheckedDir::open` creates nothing, and `write_private_within` keeps the `0700` creation and `fchmod` behavior. The shared link error text changes. In-place truncation preserves the inode and ordinary permission bits. The OS can still clear set-ID bits on a write, as it can today.

#201 — CONFIRMED

Both reasons for deferral hold. R14 compared recorder launches on Claude Code 2.1.325. It supplies evidence about the flag while leaving the exact Tervin launch comparison unverified. A scripted peer cannot establish that CLI behavior.

P1 if the flag were added as-is. R14 recorded a `can_use_tool` request for Bash input `{"command":"touch probe-b.txt"}`. If the owner's Tervin Rules allow that command, `handle_inbound_control` uses `Answering::Policy` and replies `behavior: "allow"` without a human hold. Tervin's `PermissionRequest` hook observes the request and supplies no veto. Leaving the flag out avoids introducing that path on this branch.

NO-GO. The concrete findings in #200 and #214 block the plan as written. This was a read-only review using the current source and recorded Claude runs.