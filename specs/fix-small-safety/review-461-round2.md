**P2 · PRE-EXISTING — An exact allow still matches a command that takes a different branch in Bash.** The rule has two spaces after `export`. The action has one.

```text
Rule    export  BASH_EXECUTION_STRING; printenv BASH_EXECUTION_STRING | cut -c8 | grep -qx B && echo ok
Action  export BASH_EXECUTION_STRING; printenv BASH_EXECUTION_STRING | cut -c8 | grep -qx B && echo ok
```

Both lines pass `plain` and normalize identically. Under `bash -c`, `BASH_EXECUTION_STRING` contains the original command text. Its eighth character is a space in the rule and `B` in the action. The rule skips `echo ok`. The action runs it. This needs no alias, shell customization, or `$` expansion. Byte equality for exact command allows would close the gap. [Matcher](/Users/quintinbotes/projects/tervin-fix-small-safety/crates/rules-engine/src/policy.rs:970) · [Bash reference manual](https://www.gnu.org/software/bash/manual/bash.pdf#page=95)

**P3 · INTRODUCED — The plan’s “What stops matching” list omits plain non-command actions.** For a `FileWrite`, exact rule `Write /tmp/a b` previously matched action `Write /tmp/a  b`. Every character is plain, but the new non-command branch requires byte equality. Step 2 and the test cover this case. The compatibility list should include it. Its statement that a missed match “is then asked about” also overstates the effect. Evaluation continues, and the classifier can allow the request without a prompt. [Plan](/Users/quintinbotes/projects/tervin-fix-small-safety/specs/fix-small-safety/plan.md:68) · [Non-command match](/Users/quintinbotes/projects/tervin-fix-small-safety/crates/rules-engine/src/policy.rs:664) · [Classifier decision](/Users/quintinbotes/projects/tervin-fix-small-safety/crates/rules-engine/src/policy.rs:683)

**No new allows for a fixed policy and grant state.** An exact command allow still has to pass the old matcher. For other action kinds, byte equality implies the old normalized equality. Deny and ask retain the same matcher and precedence, so they hold back exactly the same requests. The pre-existing arbiter path-shortening issue is separate from this verdict. This was a static review. [Exact-match guard](/Users/quintinbotes/projects/tervin-fix-small-safety/crates/rules-engine/src/policy.rs:146) · [Decision order](/Users/quintinbotes/projects/tervin-fix-small-safety/crates/rules-engine/src/policy.rs:624)

NO-GO