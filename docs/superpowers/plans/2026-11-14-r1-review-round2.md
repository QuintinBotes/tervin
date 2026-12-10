# R1 adversarial review, round 2 (Codex v0.169.0, read-only, 2026-11-14)

Run by the owner with `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-14-r1-review-brief-round2.txt` against the working tree after the round 1 fixes. The reviewer's answer follows unedited.

```text
Read-only review. No files changed. Classification results below are derived from source inspection; I did not build or run the Rust tests. I verified the two awk examples with /usr/bin/awk and the NUL-quote behavior with /bin/bash, using harmless commands.

Round 1 dispositions

1. P1, lowered classification: OPEN.
crates/rules-engine/src/classify.rs:748
git commit -c core.editor=vim
HEAD rates this High; the diff rates it Low. The interpretation is more accurate, but the review’s explicit no-lowering requirement still makes this P1. Recording the exception does not close it.

2. P1, unbounded substitution recursion: CLOSED for the original stack-exhaustion input.
split_nested now bounds recursive descent. However, the unread fallback can disappear entirely, and the new awk scanner introduces quadratic work. See findings below.

3. P2, unread shell grammar: OPEN.
The three original examples are addressed, but destructive commands still reach Low through other grammar, including an exception introduced by the ANSI-C quoting fix.

4. P2, ordinary awk work asks: OPEN.
The original regex-alternation and filename examples are fixed. Other ordinary regex expressions still ask, while executable awk programs can escape detection.

5. P2, hidden private policy matcher: CLOSED by withdrawing option (b).
The serialized variant is an appropriate representation. Revision 2 still has a separate approval regression described below.

6. P1, parent-directory race: OPEN.
The original symlink-swap sequence is blocked on macOS/Linux. Moving the held directory after its location check still moves the write outside confinement.

7. P1, unconstrained plan_save: OPEN, substantially narrowed.
The original arbitrary outside path is refused, but another configured profile’s plans directory remains an accepted destination.

8. P2, textual home comparison: CLOSED for the reported case-alias problem.
Device/inode comparison also handles ordinary symlink aliases. A filesystem mirror with different identities remains outside this protection; see below.

New and remaining classifier findings

P1 — The awk scanner performs quadratic work.
crates/rules-engine/src/classify.rs:831
Input generator:
"awk 'BEGIN{" + " ".repeat(n) + "print 1}'"

code.trim_end() rescans the growing trailing whitespace on every character. This costs Θ(n²), despite having only one expanded command. Neither depth nor expansion budgets limit this work.

P2 — Assignment-only segments discard executable substitutions, including past the depth limit.
crates/rules-engine/src/classify.rs:298
crates/rules-engine/src/classify.rs:357

Simple input:
X="$(rm -rf ~)"

Past-bound input generator:
"$(".repeat(9) + "X=\"$(rm -rf ~)\"" + ")".repeat(9)

Both reach Low. parse_segment returns None for an assignment-only segment. In the bounded case, that happens before the segment can receive unparsed=true, so the supposedly retained unread remainder disappears. The shell still executes the quoted substitution.

P2 — The ANSI-C quoting exemption can construct git’s subcommand.
crates/rules-engine/src/classify.rs:996
Input:
git $'\0'push --force

Bash removes the NUL from this quoted word, producing push. shell_words does not decode it, and unread_syntax explicitly exempts this spelling. The classifier therefore returns Low for a force push. I verified that Bash constructs the word “push” with a harmless printf.

P2 — Leading redirections hide the executable.
crates/rules-engine/src/classify.rs:357
Input:
</dev/null rm -rf ~

The classifier treats the redirection word as the program and returns Low. The shell runs rm. This is separate from the six documented H24 cases.

P2 — Awk division can hide a program launch.
crates/rules-engine/src/classify.rs:845
Input:
awk 'BEGIN{x=1./2; system("id"); y=1/2}'

The first slash follows a decimal point, so after_value is false. The scanner skips through the second division slash, swallowing system("id"), and returns Low. I verified the same arithmetic and launch structure using system("printf scanner-probe-ok").

P2 — Ordinary awk regex expressions still ask.
crates/rules-engine/src/classify.rs:838
Input:
awk 'BEGIN { print /a|b/ }'

After print, the scanner considers the slash division. It consequently sees the regex alternation as a program pipe and returns High. The system awk accepts this ordinary expression and prints 0.

P2 — Attached git configuration bypasses the scan.
crates/rules-engine/src/classify.rs:754
Input:
git -calias.wipe='!rm -rf ~' wipe

Git accepts the attached -c argument and executes the shell alias. The scanner recognizes only the separate -c spelling, so this remains Low.

Another configuration route remains Low:
git -c include.path=/tmp/evil.gitconfig status

With /tmp/evil.gitconfig containing:
[core]
    fsmonitor = /tmp/evil-program

The include is active configuration, but include.path is absent from the executable-key heuristic. This bypass requires that configuration and executable to exist.

H24 disposition: its six documented bypasses should fail closed before this hardening is accepted as reading those commands safely. Full interpretation is unnecessary; an unread/High result is sufficient. Logging them as open does not restore the approval boundary.

Policy plan, Revision 2

The serialized Git variant is sound in principle. The plan is NO-GO as written because its clean predicate removes existing always-ask coverage.

P1 — The replacement “Git clean” rule loses d/x coverage.
docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md:62
crates/rules-engine/src/policy.rs:851
Input:
git clean -dx

Precondition: clean.requireForce=false is configured, making this a destructive executable command without -f.

The existing default regex matches d or x. Revision 2’s Force mark for clean matches only f or --force. With an existing matching workspace grant, the old RequireApproval rule wins before the grant; the proposed rule misses and the grant can allow deletion. Preserve the old coverage, including under grants.

The three numbered costs:

1. Stored rules file: there is currently no implemented policy-file loader or writer. AppState constructs defaults in memory at state.rs:1152; rules_add only adds to the in-memory engine at commands.rs:3287. Defaults are not automatically written to disk.

An older build does not read a hypothetical rules file at startup because that path is unimplemented. If its existing Pattern deserializer is explicitly given {"match":"git",...}, deserialization fails with an unknown variant. Deserializing a Vec<PolicyRule> fails for the collection; it does not silently retain the other rules. The future persistence implementation must specify its failure behavior.

2. IPC: rules_list serializes the variant faithfully. PolicyRule.pattern is currently Record<string, unknown> in ui/src/lib/api.ts:524, so the new variant does not itself break a TypeScript union.

Settings currently renders effect, name and reason, not the pattern, at ui/src/surfaces/settings/rules.tsx:164. The proposed explanatory sentence therefore needs an actual renderer and test; updating only an assumed pattern switch would accomplish nothing.

3. Editor: deferral is reasonable because it is unbuilt. The promised fields must be subcommand and mark, with valid combinations defined. Also remove the stale test expectation at plan line 83: Revision 2 preserves case-sensitive Program matching, while that test still expects R to match r.

Write-path findings

P1 — A held directory can leave the allowed tree before the write.
crates/tervin-app/src/commands.rs:7061
Concrete sequence:

1. Save /project/src/file.txt.
2. Let open, F_GETPATH and inside complete successfully.
3. Rename /project/src to /outside/src on the same filesystem.
4. Let openat and renameat continue.

The save writes /outside/src/file.txt and reports success. Holding a descriptor prevents redirection to a replacement directory; it does not preserve the held directory’s location. This limitation must be resolved, or the confinement contract explicitly changed, before calling the original race finding closed. Another pathname recheck merely moves the race.

P1 — Plan saves accept another profile’s plans directory.
crates/tervin-app/src/commands.rs:4211
crates/tervin-app/src/commands.rs:4298
Concrete setup:

Profile A: CLAUDE_CONFIG_DIR=/profiles/a
Profile B: CLAUDE_CONFIG_DIR=/profiles/b

A’s agent supplies a successful plan Write event naming:
/profiles/a/plans/../../b/plans/victim.md

normalize.rs:1540 accepts the textual A-plans prefix. save_plan_text canonicalizes the path into B’s plans directory, which is also allowlisted. The person’s subsequent edit lands in B’s file.

The allowlist is too wide for the documented “agent’s own plans directory” contract. Associate the permitted plan root with the Thread/session rather than granting every configured profile. The same ownership question applies to accepting every registered Thread worktree.

P2 — The plan read side remains an arbitrary-file read through the event path.
crates/tervin-app/src/commands.rs:4179
Input event path:
/profiles/a/plans/../../../private/secret.txt

Provided that resolves to an existing regular file, plan_file_text reads it without the save-side confinement check. Parent symlinks work too. This exposes the selected local file to the plan UI; I found no automatic network transmission in this route. Apply the same destination authorization to reading and saving.

P2 — Notebook directory creation can still mutate outside the project.
crates/tervin-app/src/commands.rs:9654
Concrete sequence:

1. Save notebooks/new/sub/plan.md with notebooks already present.
2. After the existing-directory containment check, replace notebooks with a symlink to /outside.
3. Let create_dir_all(parent) continue.

It creates /outside/new/sub before the later file-write check refuses. This must close if the guarantee is “nothing written outside”; directory creation is a filesystem mutation.

Unsafe-block assessment:

Descriptor ownership is correct on the inspected paths. Successful open/openat descriptors immediately acquire OwnedFd ownership; subsequent errors drop them. CString construction occurs before opening anything and rejects embedded NULs rather than truncating paths.

The F_GETPATH buffer is PATH_MAX bytes and conversion stays within it. I found no buffer overflow.

Raw open, fcntl, openat, renameat and unlinkat calls do not retry EINTR. Most interruptions cause refusal and descriptor cleanup. Interrupted cleanup can leave a temporary file. This is an availability/cleanup limitation, not an outside-write bypass.

The fallback is broader than “non-unix”: every platform except macOS/Linux uses the old path-based writer, including other Unix platforms. It must fail closed or receive equivalent protection before those platforms claim confinement. Given this repository’s macOS-only support statement, it need not block the macOS fix independently.

Home refusal:

No remaining spelling-only bypass was found for the original Unix identity check. A pre-existing bindfs mirror of home mounted at /project/home-view can expose home with a different device identity; navigation to that path passes the textual project containment check and fails the identity-based home test. This is a mount-dependent limitation, not a reproduced APFS case-alias defect; I did not create or test such a mount.

Verdicts

Classifier diff: NO-GO.
Policy plan, Revision 2: NO-GO.
Write-path diff: NO-GO.

[exited with code 0]
```
