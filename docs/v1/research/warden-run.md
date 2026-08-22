# Running Warden against Tervin

What happened when the owner's other project — [warden](https://github.com/QuintinBotes/warden),
an AI-native QA platform that gates merges — was pointed at this repository. Tervin is an
unusually good subject: its suites are green, and its recent defect history is written down,
so Warden's judgement can be scored against ground truth rather than against a feeling.

Two dates. **2026-08-21** is Warden 0.4.1 `2736c2b`, the release named *"Fail Closed"*.
**2026-08-22** is `edb7c90`, after [PR #79](https://github.com/QuintinBotes/warden/pull/79)
merged 26 fixes found by this exercise and [PR #80](https://github.com/QuintinBotes/warden/pull/80)
merged the one that running the merged CLI then surfaced. Every number below was measured by running the real
binary; nothing is inferred, and the two rows that could not be re-tested locally say so.

## The command, unchanged across every run

```sh
node packages/cli/dist/bin/warden.js analyze \
  --cwd /path/to/tervin --base 0061d52~1 --head 0061d52 --output out.txt
```

`0061d52` is a real Tervin commit: 17 files, 1088 insertions, across Rust crates, React
components and docs.

## Before, after, and configured

| | `test_tags` | `risk_score` | `run_full_suite` | told you it was unconfigured |
|---|---|---|---|---|
| **0.4.1, no config** | *(empty)* | 3 | false | **no — silent** |
| **merged, no config** | *(empty)* | 3 | false | **yes**, twice, plus `configured=false` |
| **merged, configured** | `@crates/file-index @crates/tervin-app @ui/src` | 6 | true | `configured=true` |

The middle row is the fix. The numbers did not change and should not have: with no config,
Warden's defaults genuinely produce that answer for this diff. What changed is that the
answer now **declares what produced it** — two warnings naming the missing config and the
unmatched module paths, and a machine-readable `configured=false` a downstream gate can
refuse on. The 0.4.1 row is the defect: an unconfigured repository was byte-identical to
one that had been analysed and found safe.

## Scored against Tervin's own history

With `warden.config.ts` present, five real commits, chosen before their scores were known:

| commit | risk | what it actually was |
|---|---|---|
| `33d0dd4` | **10** | the security sweep — rules-engine, block-engine, shell-integration |
| `2dd096a` | **10** | the security review — agent-runtime, session-manager |
| `0061d52` | 6 | file explorer and notification rows |
| `f9f560a` | 6 | documentation corrections after a lost review |
| `09ee92f` | **5** | fixing load-sensitive tests |

The ranking is right. The two commits that touched the permission gate and the agent
runtime score highest; the one that only repaired flaky tests scores lowest. That is the
order a reviewer would put them in, and Warden arrived at it from the diff alone.

## The control, which matters as much as the improvement

An unresolvable ref **failed closed before the fixes and still does**: exit 1, no output
file written. That behaviour was already correct in 0.4.1 and a regression there would
have been worse than the bug being fixed, so it is checked on every run rather than
assumed.

```
--base deadbeefdeadbeef --head cafebabecafebabe   ->  exit 1, no output file
```

## Exit codes, re-tested directly

`warden report aggregate` over an artifacts directory holding one passing and one failing
test now **exits 1**. In 0.4.1 it exited 0 on a BLOCK verdict, which is the single fact
that made the gate unable to gate.

## What this run found that #79 did not fix

`warden analyze` on an unresolvable ref printed **27 lines**: Warden's own diagnosed
sentence, then the same event again as an uncaught Node rejection with a full stack. In a
CI log the sentence is the part that scrolls away. Fixed in
[PR #80](https://github.com/QuintinBotes/warden/pull/80), merged 2026-08-22 — 27 lines to
8 on merged `main` (`edb7c90`), exit code unchanged, `WARDEN_DEBUG=1` still keeps the
stack, and an error Warden did *not* diagnose still keeps its own.

## Stated rather than implied

- **The GitHub Action half is not verified here.** Several of #79's fixes are Action-side —
  the check-run posting, the PR comment, the CLI contract — and no local CLI run can
  exercise them. They need a real pull request on a real runner.
- **Tervin does not run Warden in CI**, and this file does not propose that it should.
  `warden.config.ts` describes the change surface only; the a11y, performance and visual
  tiers need a base URL a desktop application does not have.
- **The risk table is five commits, not a study.** They were picked as recognisable
  landmarks in this repository's history, before anyone knew what they would score.
