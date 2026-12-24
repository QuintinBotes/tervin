# R1 adversarial review, round 1 (Codex v0.169.0, read-only, 2026-11-14)

Run by the owner with `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-14-r1-review-brief.txt` against the working tree on `v3-p4-models` at `c1a352a` plus uncommitted changes. The reviewer's answer follows unedited. It built nothing and ran nothing.

Verdicts: classifier diff NO-GO, plan NO-GO, write-path diff NO-GO.

```text
Read-only review completed. No files changed. Findings below are from source inspection; I did not build, run tests, or execute destructive inputs.

P1 — Classifier lowers an existing assessment.
crates/rules-engine/src/classify.rs:695
Input: git commit -c HEAD
Before: High, because the old configuration scan interpreted “-c HEAD” as a program-running configuration key (HEAD lowercases to “head”, ending in “editor”?).
Correction: that input does not demonstrate a lowering. The concrete lowering is:
git commit -c core.editor=vim
The old scan marks it High because core.editor ends in “editor”; the new scan stops at “commit”, leaving it Low. This may fix a false positive, but it violates the review’s explicit requirement that any lowered level is P1.

P1 — Command-substitution parsing has recursion without a depth limit.
crates/rules-engine/src/classify.rs:290
Input generator: "$(" repeated 100,000 times, followed by "true", followed by ")" repeated 100,000 times.
Each nested substitution calls split_segments again before expand_one’s depth/budget protection applies. This creates linear call depth and quadratic scanning/allocation, permitting stack exhaustion or resource exhaustion. Unclosed nested substitutions also recurse through the retained inner text. “Strictly shorter” guarantees eventual termination, not bounded stack use.

P1 — Parent-directory races still permit writes outside the project.
crates/tervin-app/src/commands.rs:6939
Concrete sequence:
1. Save /project/src/file.txt with its expected contents.
2. After confinement/content checks, rename /project/src to /project/src.old.
3. Replace /project/src with a symlink to /outside.
4. Let replace_beside create its temporary file and rename it.

Both operations resolve the swapped parent and write /outside/file.txt. create_new protects the final temporary entry, not its ancestors. The same issue affects plan_save and notebook_save; notebook_directory_inside also has check/create/write gaps at commands.rs:9405 and :9322. Directory-relative operations using securely held directory handles are needed to close this.

P1 — plan_save has no project-containment check.
crates/tervin-app/src/commands.rs:4230
Concrete PlanProposed file link: /project/../outside/plan.md, where the file already exists.
symlink_metadata accepts that regular file, and replace_beside replaces it outside the project. A committed parent symlink, such as /project/plans -> /outside, also works with /project/plans/plan.md. Checking the last entry with symlink_metadata does not reject symlinks in parent components. This exposure predates the diff and remains unfixed.

P2 — Valid shell syntax can still hide destructive commands at Low.
crates/rules-engine/src/classify.rs:263, :315, :545
Concrete inputs:
case x in x) rm -rf ~;; esac
{rm,} -rf ~
git $'push' --force

The case arm’s “x)” is treated as the program, brace expansion is not expanded, and shell_words does not implement ANSI-C quoting. Consequently, the actual rm/git invocation is not classified. Prefixing these forms with an otherwise recognized wrapper does not supply the missing shell grammar.

P2 — Ordinary awk work is escalated by literal-text heuristics.
crates/rules-engine/src/classify.rs:554
Concrete input: awk '/a|b/ {print $1}' file
The regex alternation is interpreted as evidence of starting another program and produces an unread/High assessment. Moreover, all non-option operands are scanned as code: awk '{print $1}' system.log triggers the “system” substring test. This is likely to cause repeated unnecessary approval requests.

P2 — Option (b) hides executable policy semantics from Settings.
docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md:35
Concrete input: git -C repo push -uf origin main
The proposed default matcher asks, while the displayed Regex does not match. PolicyRule and Pattern are serialized, and rules_list returns those rules (policy.rs:158; commands.rs:2435). A private matcher omitted from serialization cannot faithfully describe the effective rule, and its editing/round-trip behavior is unspecified. Option (b) is not sound as written.

P2 — The APFS home refusal depends on textual spelling.
crates/tervin-app/src/commands.rs:7974
Concrete case: home /Users/alice, current project /Users, URL naming /Users/ALICE on a case-insensitive volume.
If canonicalize retains the alternate spelling, containment under /Users passes and home.starts_with(resolved) fails despite both paths identifying home. The comparison does not establish filesystem identity. Symlinks to home and trailing slashes are handled by canonicalization; case-only aliases need an identity-based check or verified platform-specific normalization. I could not verify APFS canonicalize behavior in this review.

Answers to the plan’s five questions:

1. Other matches can change. Non-Exact Allow rules additionally match every expanded segment’s raw text (policy.rs:130–153). For example, Regex “^cat <” previously covers “cat <(true)”; process substitution now changes the host raw text to “cat /dev/fd/63” and adds “true”, so coverage fails. Program case preservation avoids the stated R regression. explain.rs:283 still compares the typed program exactly. blast.rs uses the changed splitter and therefore inherits changed operands, including the synthetic descriptor path. The app’s ParsedCommand.program readers perform shell-function lookup and global-alias caveats (commands.rs:2782, :2865); CompletionMenu.tsx:583 displays it. They retain typed case.

2. Stored grant keys do not change. find_grant uses normalise(action), which only collapses whitespace (policy.rs:745, :810). It does not use lifted segments. Policy precedence and changed classifications can alter the resulting decision without changing the key.

3. Yes, force-with-lease should ask. Also, the plan’s premise is incorrect: today’s regex contains “--force\b”, which already matches “--force-with-lease” because the following hyphen creates a word boundary. Omitting lease from the replacement would remove an existing always-ask protection.

4. Yes: the git configuration-scan narrowing described in the first finding lowers assessments.

5. No. Settings cannot explain a private matcher using a displayed Regex with different behavior. Represent and expose the actual built-in semantics, including persistence/editing behavior.

Write-path conclusions:
The new create_new temporary file fixes the committed temporary-name symlink attack. Atomic replacement also avoids modifying an outside inode through an existing destination hard link. fs_write_text canonicalizes “..” and static symlink destinations before confinement; notebook_save rejects “..” components and static outward symlinks. Those protections do not close ancestor races. plan_save remains unconstrained.

Classifier diff: NO-GO.
Plan: NO-GO; option (b) is unsound as specified.
Write-path diff: NO-GO.

```
